import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'bun:test';
import { compileDisclaimer, EnvAsCodeError, gitlabSecret, init, v } from '../src/main.js';

const directory = await mkdtemp(join(tmpdir(), 'env-as-code-legacy-'));
const dialect = 'legacy' as const;
const pem = '-----BEGIN PRIVATE KEY-----\nZml4dHVyZQ==\n-----END PRIVATE KEY-----\n';
const pemLine = '"-----BEGIN PRIVATE KEY-----\\nZml4dHVyZQ==\\n-----END PRIVATE KEY-----\\n"';

afterAll(() => rm(directory, { recursive: true, force: true }));

it('chooses a common representation from the original values', async () => {
  const file = join(directory, 'literals.env');
  const variables = {
    NUMERIC: '0012',
    EXPONENT: '-.5e+02',
    BOOLEAN: 'YeS',
    NULL_TEXT: 'null',
    EMPTY: '',
    NUMBER: 12,
    FLAG: false,
    SPACES: '  two words  ',
    HASH: 'one #two',
    FRAGMENT: 'one#two',
    EXPANSION: '${OTHER:-fallback}',
    BOTH_QUOTES: `includes 'single' and "double"`,
    DOUBLE: ` space and an apostrophe ' `,
    LITERAL_NEWLINE: String.raw`left\nright`,
    LITERAL_TAB: String.raw`left\tright`,
    BACKSLASH_QUOTE: String.raw`left\"right`,
    TRAILING_BACKSLASH: 'path\\',
    TWO_TRAILING_BACKSLASHES: v(' path\\\\', { quotes: 'double' }),
    PEM: v(pem, { format: 'pem' }),
  };
  await init({ variables, dialect, logger: false })
    .compile(Object.keys(variables) as (keyof typeof variables)[], file)
    .execute();
  expect((await readFile(file, 'utf8')).split('\n')).toEqual([
    `# ${compileDisclaimer}`,
    "NUMERIC='0012'",
    "EXPONENT='-.5e+02'",
    "BOOLEAN='YeS'",
    "NULL_TEXT='null'",
    "EMPTY=''",
    "NUMBER='12'",
    "FLAG='false'",
    "SPACES='  two words  '",
    "HASH='one #two'",
    'FRAGMENT=one#two',
    "EXPANSION='${OTHER:-fallback}'",
    `BOTH_QUOTES=includes 'single' and "double"`,
    `DOUBLE=" space and an apostrophe ' "`,
    String.raw`LITERAL_NEWLINE=left\nright`,
    String.raw`LITERAL_TAB=left\tright`,
    String.raw`BACKSLASH_QUOTE=left\"right`,
    'TRAILING_BACKSLASH=path\\',
    'TWO_TRAILING_BACKSLASHES=" path\\\\"',
    `PEM=${pemLine}`,
  ]);
});

it('leaves default Node output unchanged', async () => {
  const file = join(directory, 'node-default.env');
  await init({ variables: { PORT: '0012', FLAG: 'yes', PEM: pem }, logger: false })
    .compile(['PORT', 'FLAG', 'PEM'], file)
    .execute();
  expect(await readFile(file, 'utf8')).toBe(
    `# ${compileDisclaimer}\nPORT=0012\nFLAG=yes\nPEM='${pem}'`,
  );
});

it.each([
  ['LF in the middle', 'example\nvalue'],
  ['trailing LF', 'example\n'],
  ['trailing CR', 'example\r'],
  ['trailing CRLF', 'example\r\n'],
  ['Unicode line separator', 'example\u2028value'],
  ['literal backslash-n requiring quotes', String.raw`contains # literal \n`],
  ['literal backslash-t requiring quotes', String.raw`contains # literal \t`],
  ['expansion requiring double quotes', "' ${OTHER}"],
  ['both kinds of quote requiring quotes', `# 'single' and "double"`],
  ['odd trailing backslashes requiring quotes', ' trailing\\'],
  ['more quoted escapes than the PHP parser can handle', ` ${'\\a'.repeat(4096)}`],
  ['numeric value with forced bare output', v('0012', { quotes: 'none' })],
  ['expansion with forced double quotes', v('${OTHER}', { quotes: 'double' })],
  ['PEM with CRLF', v(pem.replaceAll('\n', '\r\n'), { format: 'pem' })],
  ['already escaped PEM', v(pem.replaceAll('\n', '\\n'), { format: 'pem' })],
] as const)('rejects %s without replacing an existing file', async (_label, literal) => {
  const file = join(directory, `literal-reject-${randomUUID()}.env`);
  await writeFile(file, 'EXISTING=untouched');
  const builder = init({ variables: { LITERAL: literal }, dialect, logger: false });
  expect(() => builder.compile(['LITERAL'], file)).toThrow(
    /value for "LITERAL" cannot be represented/,
  );
  expect(await readFile(file, 'utf8')).toBe('EXISTING=untouched');
});

it.each(['__proto__', '___', 'exportPORT'])('rejects the incompatible key %s', (key) => {
  const builder = init({ variables: { [key]: 'example' }, dialect, logger: false });
  expect(() => builder.compile([key], join(directory, 'invalid-key.env'))).toThrow(
    `variable "${key}" cannot be represented`,
  );
});

it('requires the compatibility dialect and permits only double quotes for PEM', () => {
  expect(() => init({ variables: { KEY: v(pem, { format: 'pem' }) } })).toThrow(
    'invalid configuration for variable "KEY"',
  );
  expect(() =>
    init({ dialect, variables: { KEY: v(pem, { format: 'pem', quotes: 'single' }) } }),
  ).toThrow('invalid configuration for variable "KEY"');
});

it('renders resolved values with the same rules and keeps the file owner-only', async () => {
  const key = () => `ENV_AS_CODE_${randomUUID().replaceAll('-', '_')}`;
  const ordinaryRef = key();
  const literalEscapesRef = key();
  const emptyRef = key();
  const pemRef = key();
  const file = join(directory, 'secrets.env');
  await writeFile(file, 'EXISTING=replace');
  if (process.platform !== 'win32') await chmod(file, 0o644);
  Object.assign(process.env, {
    [ordinaryRef]: 'false',
    [literalEscapesRef]: String.raw`left\nmiddle\tright`,
    [emptyRef]: '',
    [pemRef]: pem,
  });
  try {
    await init({
      dialect,
      variables: {
        FLAG: gitlabSecret(ordinaryRef),
        ESCAPES: gitlabSecret(literalEscapesRef),
        EMPTY: gitlabSecret(emptyRef),
        PEM: v(gitlabSecret(pemRef), { format: 'pem' }),
      },
      logger: false,
    })
      .compile(['FLAG', 'ESCAPES', 'EMPTY', 'PEM'], file)
      .execute();
    expect((await readFile(file, 'utf8')).split('\n')).toEqual([
      `# ${compileDisclaimer}`,
      "FLAG='false'",
      String.raw`ESCAPES=left\nmiddle\tright`,
      "EMPTY=''",
      `PEM=${pemLine}`,
    ]);
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
  } finally {
    for (const reference of [ordinaryRef, literalEscapesRef, emptyRef, pemRef]) {
      delete process.env[reference];
    }
  }
});

it('keeps the entire batch intact and redacts a secret that cannot round-trip', async () => {
  const batch = await mkdtemp(join(directory, 'batch-'));
  const earlier = join(batch, 'earlier.env');
  const later = join(batch, 'later.env');
  const reference = `ENV_AS_CODE_${randomUUID().replaceAll('-', '_')}`;
  const logs: string[] = [];
  const marker = 'synthetic-private-marker';
  await Promise.all([writeFile(earlier, 'BEFORE=first'), writeFile(later, 'BEFORE=last')]);

  const builder = init({
    dialect,
    variables: { PORT: '08108', API_KEY: gitlabSecret(reference) },
    logger: (message) => logs.push(message),
  })
    .compile(['PORT'], earlier)
    .compile(['API_KEY'], later);

  try {
    for (const value of [`${marker}\n`, `${marker}\r`, `${marker} # \\t`]) {
      process.env[reference] = value;
      const error = await builder.execute().catch((error: unknown) => error);
      if (!(error instanceof EnvAsCodeError)) throw new Error('Expected EnvAsCodeError');
      expect(error).toMatchObject({
        code: 'INVALID_VALUE',
        context: { variable: 'API_KEY', reference, path: later },
      });
      expect(error.message).toMatch(/^value for "API_KEY" cannot be represented/);
      expect(error.message).not.toContain(marker);
      expect(JSON.stringify(error)).not.toContain(marker);
      expect(logs.join('\n')).not.toContain(marker);
      expect(await readFile(earlier, 'utf8')).toBe('BEFORE=first');
      expect(await readFile(later, 'utf8')).toBe('BEFORE=last');
      expect((await readdir(batch)).sort()).toEqual(['earlier.env', 'later.env']);
    }

    process.env[reference] = 'replacement';
    await builder.execute();
    expect(await readFile(earlier, 'utf8')).toContain("PORT='08108'");
    expect(await readFile(later, 'utf8')).toContain('API_KEY=replacement');
  } finally {
    delete process.env[reference];
  }
});
