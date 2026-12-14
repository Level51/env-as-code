import { EnvAsCodeError } from '../errors.js';
import { secretReference, type SecretReference, type SecretResolver } from './reference.js';

/**
 * Reference a GitLab CI/CD variable of type Variable by name.
 * The current job environment supplies the value during execute().
 */
export function gitlabSecret(key: string): SecretReference<'gitlab'> {
  if (typeof key !== 'string' || !/^[a-zA-Z0-9_]+$/.test(key)) {
    throw new EnvAsCodeError('INVALID_CONFIG', 'invalid GitLab CI variable key');
  }
  return Object.freeze<SecretReference<'gitlab'>>({
    [secretReference]: true,
    provider: 'gitlab',
    key,
  });
}

export const resolveGitLabSecret: SecretResolver = ({ key }, { env }) =>
  Object.hasOwn(env, key) ? env[key] : undefined;
