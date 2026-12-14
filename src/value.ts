import { EnvAsCodeError } from './errors.js';
import type { EnvValue, ValueOptions } from './types.js';

const configuredValue = Symbol('env-as-code.value');

/** A value with per-variable formatting options. Create one with v(). */
export interface ConfiguredValue<Value extends EnvValue = EnvValue> {
  readonly [configuredValue]: true;
  readonly _value: Value;
  readonly config: Readonly<ValueOptions>;
}

/** Attach per-value options, such as a quoting override, to a literal or secret reference. */
export function v<const Value extends EnvValue>(
  value: Value,
  config: ValueOptions,
): ConfiguredValue<Value> {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new EnvAsCodeError('INVALID_CONFIG', 'invalid options for v()');
  }
  return {
    _value: value,
    config,
    get [configuredValue](): true {
      return true;
    },
  };
}

export function isConfiguredValue(value: unknown): value is ConfiguredValue {
  return (
    value !== null &&
    typeof value === 'object' &&
    configuredValue in value &&
    value[configuredValue] === true
  );
}
