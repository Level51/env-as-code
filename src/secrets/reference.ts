export const secretReference = Symbol('env-as-code.secret');

/** An unresolved secret reference. Create one with a provider helper such as gitlabSecret(). */
export interface SecretReference<Provider extends string> {
  readonly [secretReference]: true;
  readonly provider: Provider;
  readonly key: string;
}

export type SecretResolver = (
  reference: Pick<SecretReference<string>, 'key'>,
  context: { env: Readonly<Record<string, string | undefined>> },
) => string | undefined | Promise<string | undefined>;

export function isSecretReference(value: unknown): value is SecretReference<string> {
  return (
    value !== null &&
    typeof value === 'object' &&
    secretReference in value &&
    value[secretReference] === true &&
    'provider' in value &&
    typeof value.provider === 'string' &&
    'key' in value &&
    typeof value.key === 'string'
  );
}
