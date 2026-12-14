import { init, gitlabSecret as secret, v } from 'env-as-code';

const builder = init({
  environments: ['dev', 'staging'],
  variables: {
    HOST: { dev: 'localhost', staging: v('staging.example.com', { quotes: 'single' }) },
    PORT: 8108,
  },
});

const appVariables = ['HOST', 'PORT'] as const;
const devOutput = { dev: '.env.dev' };
const execution: Promise<void> = builder
  .compile(['PORT'], '.env.shared')
  .compile(appVariables, devOutput)
  .compile(['HOST'], { dev: '.env.develop', staging: '.env.staging' })
  .execute();
void execution;

// @ts-expect-error Chaining preserves variable key checking through package declarations.
builder.compile(['PORT'], '.env').compile(['TYPO'], devOutput);

// @ts-expect-error A shared output cannot use an environment-specific variable.
builder.compile(['HOST'], '.env');

// @ts-expect-error An environment target must contain at least one path.
builder.compile(appVariables, {});

// @ts-expect-error Inline output keys must match declared environments.
builder.compile(appVariables, { stagign: '.env' });

const wrongOutputs = { dev: '.env.dev', stagign: '.env.staging' };
// @ts-expect-error Extracting the paths into a variable must still catch stale keys.
builder.compile(appVariables, wrongOutputs);

// @ts-expect-error A scoped variable needs a value for staging.
init({ environments: ['dev', 'staging'], variables: { HOST: { dev: 'localhost' } } });

const staleValues = { dev: 'localhost', staging: 'staging.example.com', prod: 'example.com' };
// @ts-expect-error A scoped variable can only name declared environments.
init({ environments: ['dev', 'staging'], variables: { HOST: staleValues } });

// @ts-expect-error Scoped values require an environment declaration.
init({ variables: { HOST: { dev: 'localhost' } } });

// @ts-expect-error An empty environment list still allows only shared values.
init({ environments: [], variables: { HOST: {} } });

const shared = init({ variables: { FLAG: v(false, { quotes: 'single' }) } });
shared.compile(['FLAG'], '.env');

// @ts-expect-error A builder with only shared configuration accepts plain paths.
shared.compile(['FLAG'], devOutput);

const withSecrets = init({
  environments: ['dev', 'staging'],
  variables: {
    API_KEY: secret('CI_API_KEY'),
    DB_PASSWORD: { dev: 'local', staging: v(secret('CI_DB_PASSWORD'), { quotes: 'single' }) },
  },
});
withSecrets.compile(['API_KEY'], '.env').compile(['DB_PASSWORD'], { staging: '.env.staging' });

// @ts-expect-error An environment map containing a secret still requires a target environment.
withSecrets.compile(['DB_PASSWORD'], '.env');

// @ts-expect-error A reference is constructed with a CI variable name.
secret(123);

// These exports must remain nameable when a consumer emits its own declarations.
export const releaseVariables = {
  API_KEY: secret('CI_API_KEY'),
  WRAPPED: v(secret('CI_OTHER_KEY'), { quotes: 'auto' }),
};
export const releaseBuilder = init({ variables: releaseVariables })
  .compile(['API_KEY', 'WRAPPED'], '.env')
  .preview();

const overloaded = init({
  environments: ['dev', 'prod'],
  variables: { HOST: { dev: 'a', prod: 'b' } },
});
// @ts-expect-error Calling preview must preserve the compile overloads.
overloaded.preview().compile(['HOST'], '.env');

// @ts-expect-error _value is not a valid environment and cannot forge a configured value.
init({ environments: ['dev', 'prod'], variables: { HOST: { dev: 'a', prod: 'b', _value: 'c' } } });
