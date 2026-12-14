import { EnvAsCodeError, type EnvAsCodeErrorContext } from '../errors.js';
import { resolveGitLabSecret } from './gitlab.js';
import { type SecretReference, type SecretResolver } from './reference.js';

const providers = new Map<string, { label: string; source?: string; resolve: SecretResolver }>([
  [
    'gitlab',
    { label: 'GitLab CI variable', source: 'the job environment', resolve: resolveGitLabSecret },
  ],
]);

function secretIdentity(reference: SecretReference<string>): string {
  return JSON.stringify([reference.provider, reference.key]);
}

export function createSecretResolver(
  env: Readonly<Record<string, string | undefined>>,
  allowEmpty = false,
) {
  const values = new Map<string, string>();

  return async (reference: SecretReference<string>, output: EnvAsCodeErrorContext) => {
    const identity = secretIdentity(reference);
    const cached = values.get(identity);
    if (cached !== undefined) return cached;

    const context = { ...output, provider: reference.provider, reference: reference.key };
    const provider = providers.get(reference.provider);
    if (!provider) {
      throw new EnvAsCodeError('SECRET_RESOLUTION_FAILED', 'unknown secret provider', context);
    }

    let value: string | undefined;
    try {
      value = await provider.resolve(reference, { env });
    } catch {
      // Provider exceptions can contain resolved values or credentials.
      throw new EnvAsCodeError(
        'SECRET_RESOLUTION_FAILED',
        `could not resolve ${provider.label} "${reference.key}" for "${output.variable}"`,
        context,
      );
    }
    if (value === undefined || (!allowEmpty && value === '')) {
      const problem = allowEmpty ? 'missing' : 'missing or empty';
      const target =
        output.environment === undefined ? '' : ` for environment "${output.environment}"`;
      throw new EnvAsCodeError(
        'MISSING_SECRET',
        `${provider.label} "${reference.key}" is ${problem} for "${output.variable}" in ${JSON.stringify(output.path)}${target}`,
        context,
      );
    }

    values.set(identity, value);
    return value;
  };
}

export function reportSecretResolution(
  references: Iterable<SecretReference<string>>,
  report: (message: string) => void,
) {
  const keysByProvider = new Map<string, Set<string>>();
  for (const { provider, key } of references) {
    const keys = keysByProvider.get(provider) ?? new Set<string>();
    keys.add(key);
    keysByProvider.set(provider, keys);
  }
  for (const [provider, keys] of keysByProvider) {
    const info = providers.get(provider);
    const label = info?.label ?? 'secret';
    const suffix = info?.source ? ` from ${info.source}` : '';
    report(`Resolving ${keys.size} ${label}${keys.size === 1 ? '' : 's'}${suffix}.`);
  }
}
