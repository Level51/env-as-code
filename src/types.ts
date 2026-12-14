import type { SecretReference } from './secrets/reference.js';
import type { ConfiguredValue } from './value.js';

/** How to quote values in the generated dotenv file. */
export type QuoteStyle = 'auto' | 'single' | 'double' | 'none';

/** Parser compatibility for the generated dotenv file. */
export type DotenvDialect = 'node' | 'legacy';

/** Formatting options for an individual value. */
export interface ValueOptions {
  /** Overrides the default quote style for this value. */
  readonly quotes?: QuoteStyle;
  /** In the legacy dialect, use double quotes and escape LF in a PEM string. */
  readonly format?: 'pem';
}

/** Settings shared by every output in a builder. */
export interface EnvOptions {
  /** Uses Node.js dotenv syntax by default. Legacy targets both dotenv 8 and m1/env 2.2.0. */
  dialect?: DotenvDialect;
  /** Default quote style. Uses auto when omitted. */
  quotes?: QuoteStyle;
  /** Progress sink. Defaults to stderr. Pass false to disable progress messages. */
  logger?: false | ((message: string) => void);
}

export type SimpleEnvVal = string | number | boolean;
export type Secret = SecretReference<'gitlab'>;
export type EnvValue = SimpleEnvVal | Secret;
export type MixedEnvVal = EnvValue | ConfiguredValue;
export type EnvironmentValues<Environment extends string> = [Environment] extends [never]
  ? never
  : Readonly<Record<Environment, MixedEnvVal>>;
export type VariableName<Variables> = Extract<keyof Variables, string>;
type SharedVariableName<Variables> = {
  [Name in VariableName<Variables>]: Variables[Name] extends MixedEnvVal ? Name : never;
}[VariableName<Variables>];

export type CheckedEnvironmentValues<Environment extends string, Variables> = {
  [Name in keyof Variables]: Variables[Name] extends MixedEnvVal
    ? unknown
    : Record<Exclude<keyof Variables[Name], Environment>, never>;
};

type EnvironmentTargets<Environment extends string> = {
  [Name in Environment]: Record<Name, string> & Partial<Record<Environment, string>>;
}[Environment];

/** A compilation plan with typed variable names and environment targets. */
export interface EnvBuilder<Environment extends string, Variables> {
  /** Print the original configuration as JSON, including literal values. */
  print(): void;
  /** Queue a file containing shared variables. */
  compile(variables: readonly SharedVariableName<Variables>[], path: string): this;
  /** Queue a file for each selected environment. */
  compile<const Paths extends EnvironmentTargets<Environment>>(
    variables: readonly VariableName<Variables>[],
    paths: Paths & Record<Exclude<keyof Paths, Environment>, never>,
  ): this;
  /** Print queued paths and dotenv lines. Secret references appear as placeholders. */
  preview(): this;
  /** Resolve the queued secrets, validate output paths and replace each output atomically. */
  execute(): Promise<void>;
}
