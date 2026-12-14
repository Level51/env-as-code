import { createBuilder } from './builder.js';
import type {
  CheckedEnvironmentValues,
  EnvBuilder,
  EnvOptions,
  EnvironmentValues,
  MixedEnvVal,
} from './types.js';

export { EnvAsCodeError, type EnvAsCodeErrorCode, type EnvAsCodeErrorContext } from './errors.js';
export { gitlabSecret } from './secrets/gitlab.js';
export type { SecretReference } from './secrets/reference.js';
export { compileDisclaimer } from './serializer.js';
export type { DotenvDialect, EnvBuilder, EnvOptions, QuoteStyle, ValueOptions } from './types.js';
export { v, type ConfiguredValue } from './value.js';

/** Create a builder for shared variables. Call compile() to select outputs. */
export function init<const Variables extends Record<string, MixedEnvVal>>(
  config: EnvOptions & {
    variables: Variables;
    environments?: readonly [];
  },
): EnvBuilder<never, Variables>;
/** Create a builder for shared values and values keyed by every declared environment. */
export function init<
  const Environments extends readonly string[],
  const Variables extends Record<
    string,
    MixedEnvVal | EnvironmentValues<NoInfer<Environments[number]>>
  >,
>(
  config: EnvOptions & {
    environments: Environments;
    variables: Variables & CheckedEnvironmentValues<NoInfer<Environments[number]>, Variables>;
  },
): EnvBuilder<Environments[number], Variables>;
export function init(
  config: EnvOptions & {
    variables: Record<string, unknown>;
    environments?: readonly string[];
  },
) {
  return createBuilder(config);
}
