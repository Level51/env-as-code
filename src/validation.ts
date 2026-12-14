import { EnvAsCodeError, type EnvAsCodeErrorContext } from './errors.js';
import { isSecretReference } from './secrets/reference.js';
import { isQuoteStyle, isSimpleValue } from './serializer.js';
import type { DotenvDialect, EnvOptions, ValueOptions } from './types.js';
import { isConfiguredValue } from './value.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isValue(value: unknown) {
  return isSimpleValue(value) || isSecretReference(value);
}

export function validateValueOptions(
  options: ValueOptions,
  dialect: DotenvDialect,
  context: EnvAsCodeErrorContext,
) {
  if (
    !isRecord(options) ||
    (options.quotes !== undefined && !isQuoteStyle(options.quotes)) ||
    (options.format !== undefined &&
      (options.format !== 'pem' ||
        dialect !== 'legacy' ||
        (options.quotes !== undefined && options.quotes !== 'auto' && options.quotes !== 'double')))
  ) {
    throw new EnvAsCodeError(
      'INVALID_CONFIG',
      `invalid configuration for variable "${context.variable}"`,
      context,
    );
  }
}

function validateValue(value: unknown, dialect: DotenvDialect, context: EnvAsCodeErrorContext) {
  if (isConfiguredValue(value)) {
    validateValueOptions(value.config, dialect, context);
    if (isValue(value._value)) return;
  }
  if (isValue(value)) return;

  throw new EnvAsCodeError(
    'INVALID_VALUE',
    `invalid value for variable "${context.variable}"`,
    context,
  );
}

export function isEnvironmentMap(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !isConfiguredValue(value) && !isSecretReference(value);
}

export function validateConfig(
  config: EnvOptions & { variables: Record<string, unknown>; environments?: readonly string[] },
) {
  if (!isRecord(config) || !isRecord(config.variables)) {
    throw new EnvAsCodeError('INVALID_CONFIG', 'variables must be a record');
  }
  const { dialect = 'node' } = config;
  if (dialect !== 'node' && dialect !== 'legacy') {
    throw new EnvAsCodeError('INVALID_CONFIG', 'invalid dotenv dialect');
  }
  if (config.quotes !== undefined && !isQuoteStyle(config.quotes)) {
    throw new EnvAsCodeError('INVALID_CONFIG', 'invalid default dotenv quote style');
  }
  if (
    config.logger !== undefined &&
    config.logger !== false &&
    typeof config.logger !== 'function'
  ) {
    throw new EnvAsCodeError('INVALID_CONFIG', 'logger must be a function or false');
  }
  if (config.environments !== undefined && !Array.isArray(config.environments)) {
    throw new EnvAsCodeError('INVALID_CONFIG', 'environments must be an array');
  }

  const environments = new Set<string>();
  for (const name of config.environments ?? []) {
    if (typeof name !== 'string' || !/^[a-z]+$/.test(name)) {
      throw new EnvAsCodeError(
        'INVALID_ENVIRONMENT',
        `invalid environment name found: ${String(name)}`,
      );
    }
    if (environments.has(name)) {
      throw new EnvAsCodeError('INVALID_ENVIRONMENT', `duplicate environment name: "${name}"`, {
        environment: name,
      });
    }
    environments.add(name);
  }

  for (const [variable, value] of Object.entries(config.variables)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(variable)) {
      throw new EnvAsCodeError('INVALID_VARIABLE', `invalid variable name found: ${variable}`, {
        variable,
      });
    }
    if (!isEnvironmentMap(value)) {
      validateValue(value, dialect, { variable });
      continue;
    }
    if (environments.size === 0) {
      throw new EnvAsCodeError('INVALID_VALUE', `variable "${variable}" requires an environment`, {
        variable,
      });
    }
    for (const environment of Object.keys(value)) {
      if (!environments.has(environment)) {
        throw new EnvAsCodeError(
          'INVALID_ENVIRONMENT',
          `unexpected environment "${environment}" for variable "${variable}"`,
          { variable, environment },
        );
      }
    }
    for (const environment of environments) {
      validateEnvironmentValue(value, variable, environment, dialect);
    }
  }
  return environments;
}

export function validateEnvironmentValue(
  values: Record<string, unknown>,
  variable: string,
  environment: string,
  dialect: DotenvDialect,
) {
  const context = { variable, environment };
  if (!Object.hasOwn(values, environment)) {
    throw new EnvAsCodeError(
      'INVALID_VALUE',
      `missing value for variable "${variable}" in environment "${environment}"`,
      context,
    );
  }
  validateValue(values[environment], dialect, context);
  return values[environment];
}
