import { resolve } from 'node:path';
import { EnvAsCodeError } from './errors.js';
import { createReporter } from './logger.js';
import { type SecretReference, isSecretReference } from './secrets/reference.js';
import { createSecretResolver, reportSecretResolution } from './secrets/resolver.js';
import { compileDisclaimer, formatLegacyValue, formatValue, isSimpleValue } from './serializer.js';
import type { EnvOptions, QuoteStyle, ValueOptions } from './types.js';
import {
  isEnvironmentMap,
  isRecord,
  validateConfig,
  validateEnvironmentValue,
  validateValueOptions,
} from './validation.js';
import { isConfiguredValue } from './value.js';
import { inspectDestinations, writeOutput } from './writer.js';

type SecretLine = {
  name: string;
  reference: SecretReference<string>;
  style: QuoteStyle;
  format?: ValueOptions['format'];
};
type PreparedFile = { path: string; environment?: string; lines: readonly (string | SecretLine)[] };

export function createBuilder(
  config: EnvOptions & { variables: Record<string, unknown>; environments?: readonly string[] },
) {
  const environments = validateConfig(config);
  const { dialect = 'node', quotes = 'auto', logger } = config;
  const renderValue = dialect === 'legacy' ? formatLegacyValue : formatValue;
  const report = createReporter(logger);
  const compilations = new Map<string, PreparedFile>();
  let execution: Promise<void> | undefined;

  function prepareLine(name: string, file: Omit<PreparedFile, 'lines'>): string | SecretLine {
    const { environment, path } = file;
    const context = { variable: name, environment, path };
    if (
      typeof name !== 'string' ||
      !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
      !Object.hasOwn(config.variables, name)
    ) {
      throw new EnvAsCodeError('INVALID_VARIABLE', `unknown variable "${name}"`, context);
    }

    let value = config.variables[name];
    if (isEnvironmentMap(value)) {
      if (environment === undefined) {
        throw new EnvAsCodeError(
          'INVALID_ENVIRONMENT',
          `variable "${name}" requires an environment`,
          context,
        );
      }
      value = validateEnvironmentValue(value, name, environment, dialect);
    }

    let style = quotes;
    let format: ValueOptions['format'];
    if (isConfiguredValue(value)) {
      const { config: options } = value;
      validateValueOptions(options, dialect, context);
      style = options.quotes ?? style;
      format = options.format;
      value = value._value;
    }
    if (isSecretReference(value)) return { name, reference: value, style, format };
    if (!isSimpleValue(value)) {
      throw new EnvAsCodeError('INVALID_VALUE', `invalid value for variable "${name}"`, context);
    }
    return `${name}=${renderValue(value, style, context, format)}`;
  }

  async function renderFiles(files: readonly PreparedFile[]) {
    const resolveSecret = createSecretResolver(process.env, dialect === 'legacy');

    const references = files.flatMap(({ lines }) =>
      lines.filter((line) => typeof line !== 'string').map((line) => line.reference),
    );
    reportSecretResolution(references, report);

    const outputs = [];
    for (const { path, lines, environment } of files) {
      const contents = [compileDisclaimerLine];
      let containsSecrets = false;
      for (const line of lines) {
        if (typeof line === 'string') {
          contents.push(line);
          continue;
        }
        containsSecrets = true;
        const { name, reference, style, format } = line;
        const context = { variable: name, environment, path };
        const value = await resolveSecret(reference, context);
        const secretContext = {
          ...context,
          provider: reference.provider,
          reference: reference.key,
        };
        contents.push(`${name}=${renderValue(value, style, secretContext, format)}`);
      }
      outputs.push({ contents: contents.join('\n'), containsSecrets });
    }
    return outputs;
  }

  const compileDisclaimerLine = `# ${compileDisclaimer}`;

  const builder = {
    print() {
      console.log(JSON.stringify(config, undefined, 2));
    },
    compile(variables: readonly string[], paths: string | Record<string, string>) {
      if (!Array.isArray(variables) || variables.length === 0) {
        throw new EnvAsCodeError('INVALID_SELECTION', 'at least one variable must be selected');
      }
      const selected = new Set<string>();
      for (const variable of variables) {
        if (typeof variable !== 'string') {
          throw new EnvAsCodeError('INVALID_SELECTION', 'selected variable names must be strings');
        }
        if (selected.has(variable)) {
          throw new EnvAsCodeError(
            'INVALID_SELECTION',
            `duplicate selected variable "${variable}"`,
            { variable },
          );
        }
        selected.add(variable);
      }

      if (typeof paths !== 'string' && !isRecord(paths)) {
        throw new EnvAsCodeError('INVALID_OUTPUT', 'expected an output path or environment map');
      }
      const targets: [environment: string | undefined, path: string][] =
        typeof paths === 'string' ? [[undefined, paths]] : Object.entries(paths);
      if (targets.length === 0) {
        throw new EnvAsCodeError('INVALID_OUTPUT', 'at least one output path is required');
      }

      const pending = new Map<string, PreparedFile>();
      for (const [environment, path] of targets) {
        if (environment !== undefined && !environments.has(environment)) {
          throw new EnvAsCodeError(
            'INVALID_ENVIRONMENT',
            `unknown output environment "${environment}"`,
            { environment },
          );
        }
        if (typeof path !== 'string' || path.trim() === '' || path.includes('\0')) {
          throw new EnvAsCodeError('INVALID_OUTPUT', 'invalid dotenv output path', { environment });
        }
        const file = resolve(path);
        if (compilations.has(file) || pending.has(file)) {
          throw new EnvAsCodeError('DUPLICATE_OUTPUT', `duplicate dotenv output path "${file}"`, {
            path: file,
            environment,
          });
        }

        const output = { path: file, environment };
        const lines = [...selected].map((name) => prepareLine(name, output));
        pending.set(file, { ...output, lines });
      }

      for (const [file, prepared] of pending) {
        compilations.set(file, prepared);
      }
      const count = selected.size;
      const variableCount = `${count} ${count === 1 ? 'variable' : 'variables'}`;
      for (const { path, environment, lines } of pending.values()) {
        const target = environment === undefined ? '' : ` for environment "${environment}"`;
        const stage = lines.some((line) => typeof line !== 'string') ? 'Queued' : 'Compiled';
        report(`${stage} ${JSON.stringify(path)}${target} with ${variableCount}.`);
      }
      return builder;
    },
    preview() {
      const sections = [];
      let variables = 0;
      let secrets = 0;
      for (const { path, environment, lines } of compilations.values()) {
        const title = environment === undefined ? path : `${path} (${environment})`;
        const entries = lines.map((line) => {
          if (typeof line === 'string') return `  ${line.replaceAll('\n', '\n  ')}`;
          secrets++;
          return `  ${line.name}=[secret:${line.reference.provider}:${line.reference.key}]`;
        });
        variables += lines.length;
        sections.push([title, ...entries].join('\n'));
      }
      const size = compilations.size;
      const summary = `${size} ${size === 1 ? 'file' : 'files'} · ${variables} ${variables === 1 ? 'variable' : 'variables'} · ${secrets} ${secrets === 1 ? 'secret' : 'secrets'}`;
      console.log(['[env-as-code] Preview', ...sections, summary].join('\n\n'));
      return builder;
    },
    async execute() {
      while (execution) {
        await execution;
      }

      const files = [...compilations.values()];
      if (files.length === 0) return;

      execution = Promise.resolve()
        .then(async () => {
          const outputs = await renderFiles(files);
          const destinations = await inspectDestinations(files.map(({ path }) => path));
          report(`Writing ${files.length} ${files.length === 1 ? 'file' : 'files'}.`);
          const results = await Promise.allSettled(
            destinations.map(async (destination, index) => {
              const { path } = destination;
              const { contents, containsSecrets } = outputs[index];
              const label = JSON.stringify(path);
              try {
                await writeOutput(destination, contents, containsSecrets);
              } catch (error) {
                report(`Could not write ${label}. It remains queued for retry.`);
                throw error;
              }
              compilations.delete(path);
              report(`Wrote ${label}.`);
            }),
          );
          const failed = results.find((result) => result.status === 'rejected');
          if (failed) throw failed.reason;
        })
        .finally(() => {
          execution = undefined;
        });
      return execution;
    },
  };
  return builder;
}
