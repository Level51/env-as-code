# env-as-code

Define environment variables in TypeScript and generate the dotenv files each app needs. Variable and environment names are checked by TypeScript, and each output can select the values it needs.

## Install

```bash
npm install --save-dev env-as-code
```

The package is ESM and supports Node.js 24 and later. TypeScript users need TypeScript 5.4 or later. Run the following examples as `env.mts` with `node env.mts`.

## Quick start

```ts
import { init } from 'env-as-code';

await init({
  variables: { APP_PORT: 8108, APP_NAME: 'Search' },
})
  .compile(['APP_PORT', 'APP_NAME'], '.env')
  .execute();
```

This writes `.env` in the current directory. Output paths are relative to the working directory unless absolute. Create the parent directories first.

## Environments

```ts
import { init } from 'env-as-code';

await init({
  environments: ['dev', 'staging'],
  variables: {
    TYPESENSE_HOST: { dev: 'localhost', staging: 'search.example.com' },
    TYPESENSE_PORT: 8108,
  },
})
  .compile(['TYPESENSE_PORT'], '.env.shared')
  .compile(['TYPESENSE_HOST', 'TYPESENSE_PORT'], {
    dev: '.env.dev',
    staging: '.env.staging',
  })
  .execute();
```

Environment names use lowercase ASCII letters. Give each environment-specific variable a value for every declared environment. Each output map can select a subset of those environments. A plain path accepts shared variables.

## Per-value options with `v()`

`v(value, { quotes })` attaches a quoting override to one value. It accepts strings, numbers, booleans, and secret references. Use it for shared values or for a single entry in an environment map.

```ts
import { init, v } from 'env-as-code';

await init({
  quotes: 'auto',
  variables: {
    APP_LABEL: v('Demo #1', { quotes: 'double' }),
    APP_PORT: 8108,
  },
})
  .compile(['APP_LABEL', 'APP_PORT'], '.env')
  .execute();
```

This writes `APP_LABEL="Demo #1"` and `APP_PORT=8108`. Values without an override use the global `quotes` setting, which defaults to `'auto'`.

- `'auto'` adds quotes when needed to preserve spaces, hashes, or line breaks.
- `'single'` and `'double'` require the specified quotes.
- `'none'` requires an unquoted value.

By default the serializer targets the Node.js dotenv dialect. Values that cannot be represented, including strings with carriage returns or NUL characters, raise `INVALID_VALUE`. [Node.js dotenv documentation](https://nodejs.org/api/environment_variables.html#dotenv)

## Legacy dotenv compatibility

Set `dialect: 'legacy'` on `init()` to generate files that both `dotenv` 8 and `m1/env` 2.2.0 can read. The dialect uses their shared syntax and can be used by projects that only run dotenv 8. SilverStripe is one consumer of `m1/env`.

```ts
import { gitlabSecret, init, v } from 'env-as-code';

await init({
  dialect: 'legacy',
  variables: {
    APP_CODE: '0012',
    APP_LABEL: 'Label #1',
    APP_PRIVATE_KEY: v(gitlabSecret('CI_APP_PRIVATE_KEY'), { format: 'pem' }),
  },
})
  .compile(['APP_CODE', 'APP_LABEL', 'APP_PRIVATE_KEY'], '.env')
  .execute();
```

Automatic quoting keeps numbers, booleans, `null` and empty strings as strings in both parsers. It also preserves spaces and hashes, and uses single quotes for literal `${...}` expressions. Bare output preserves the two-character sequences `\n` and `\t` when the rest of the value can also be emitted bare. Both sequences are interpreted by `m1/env` inside quotes. Explicit quote styles use the same checks.

Ordinary values must fit on one line. An actual carriage return or newline, including a trailing one, raises `INVALID_VALUE`. Values with no shared representation also fail, for example `section # \t`, where the space followed by a hash forces quoting. Quoted output is limited to 2,048 backslash pairs to fit within the PHP parser's regular-expression stack. The error identifies the key and compilation stops before any file is replaced.

Use `v(value, { format: 'pem' })` for a PEM string or secret reference. Supply actual LF line breaks. The output uses one double-quoted assignment with `\n` escapes, and both parsers recover the original line breaks, including a final LF. CRLF and an already escaped `\n` sequence are rejected. PEM formatting uses double quotes irrespective of the builder's default quote style.

## GitLab CI variables

Put references to GitLab CI variables in `env.mts` and store their values in GitLab. Use `gitlabSecret()` directly or inside an environment map or `v()`.

```ts
import { init, gitlabSecret as secret } from 'env-as-code';

await init({
  environments: ['staging'],
  variables: {
    TYPESENSE_PORT: 8108,
    TYPESENSE_API_KEY: secret('CI_TYPESENSE_API_KEY'),
  },
})
  .compile(['TYPESENSE_PORT', 'TYPESENSE_API_KEY'], { staging: '.env.staging' })
  .execute();
```

`execute()` reads the references needed by the queued outputs. A missing value fails the batch before any file is written. An explicitly empty value is allowed in the legacy dialect. The default Node.js dialect requires a nonempty value. Progress messages and `print()` keep resolved references out of the logs. Files containing resolved references use owner-only permissions (`0600`) on POSIX.

Use the GitLab CI/CD variable type **Variable**. A **File** variable exposes a temporary path as its value, which the resolver would use as-is. For environment-scoped variables, give the job a matching GitLab environment and generate that environment's output in the job. Keep generated files containing secrets out of Git, job artifacts, caches, and dotenv reports.

The source checkout includes a GitLab CI demo under `examples/gitlab-ci/`. It runs staging, production, and missing-variable jobs with a packed copy of the library.

## Preview and API reference

```ts
import { gitlabSecret, init } from 'env-as-code';

init({
  variables: { API_URL: 'https://example.test', API_KEY: gitlabSecret('CI_API_KEY') },
})
  .compile(['API_URL', 'API_KEY'], '.env')
  .preview();
```

The preview shows the resolved output path, the planned dotenv lines, and counts. This example shows `API_KEY=[secret:gitlab:CI_API_KEY]` even when the CI variable is unavailable. Preview writes no files and leaves them queued for `execute()`. Both `preview()` and `print()` display literal values, so use secret references for sensitive values.

| API                    | Behavior                                                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init(config)`         | Checks variable names, environment maps, and options and returns a builder.                                                                                             |
| `compile(keys, paths)` | Queues output files. Each selection must contain at least one key and each key may appear once. Returns the builder.                                                    |
| `preview()`            | Prints queued outputs with unresolved secret placeholders and returns the builder.                                                                                      |
| `execute()`            | Resolves secrets and validates all destinations before replacing each file atomically. Successfully written files leave the queue. Failed writes stay queued for retry. |
| `print()`              | Prints the original configuration as JSON.                                                                                                                              |
| `v(value, options)`    | Overrides formatting for one value.                                                                                                                                     |
| `gitlabSecret(key)`    | References a GitLab CI/CD variable by name.                                                                                                                             |
| `compileDisclaimer`    | Text of the generated file header.                                                                                                                                      |

Progress messages go to stderr by default. Pass `logger: false` to disable progress messages, or pass `logger: (message) => myLogger.info(message)` to route them through your own logger. Logger exceptions and rejected promises do not stop generation.

Existing regular files are replaced in place by atomic rename. On POSIX, ordinary files keep their mode and new ordinary files use the process umask. Symbolic links are allowed in parent paths, while a symbolic link at the destination is rejected. Two queued paths resolving to the same destination through parent links are also rejected. Once writing begins, a failure can leave other files in the batch successfully written.

## Troubleshooting

Catch `EnvAsCodeError` and handle its stable `code`. Its `context` identifies the relevant variable, environment, output path, provider, or reference when available. Filesystem failures also expose the underlying error through `cause`.

| Code                                                        | Where to look                                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `INVALID_CONFIG`, `INVALID_ENVIRONMENT`, `INVALID_VARIABLE` | The configuration, environment names, and variable names.                                    |
| `INVALID_SELECTION`, `INVALID_VALUE`                        | The keys selected by `compile()`, environment value coverage, and quoting.                   |
| `INVALID_OUTPUT`, `DUPLICATE_OUTPUT`                        | The requested destinations and any symbolic links.                                           |
| `OUTPUT_PREFLIGHT_FAILED`                                   | The destination's parent directory and permissions. This batch has written no files.         |
| `OUTPUT_WRITE_FAILED`                                       | The filesystem error on `cause`. Fix it and call `execute()` again to write remaining files. |
| `MISSING_SECRET`, `SECRET_RESOLUTION_FAILED`                | The referenced CI variable and whether the current job can access it.                        |

## Development

Use Node.js 24, pnpm 10.6.5, and the Bun version in `.bun-version`.

```bash
pnpm install --frozen-lockfile
pnpm run lint
pnpm run format:check
pnpm test
pnpm run test:pack
```

The packed consumer check installs the tarball in a fresh directory, builds consumer declarations, and runs the TypeScript examples in this README. The GitLab CI demo instructions cover the separate environment-scoping check.
