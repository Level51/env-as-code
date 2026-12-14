import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it, afterAll } from 'bun:test';
import { compileDisclaimer, EnvAsCodeError, init, v } from '../src/main.js';

const targetDir = await mkdtemp(join(tmpdir(), 'env-as-code-'));
const createFilePath = (filename: string) => join(targetDir, filename);

afterAll(() => rm(targetDir, { recursive: true, force: true }));

describe('Compiler', () => {
  it('should error on invalid environment name format', () => {
    const testInit = (testEnv: string) =>
      init({
        environments: [testEnv],
        variables: {},
      });
    const invalid1 = () => testInit('invalid stage');
    const invalid2 = () => testInit('Strängestage');
    const invalid3 = () => testInit('stage:with-special_chars');
    const valid = () => testInit('develop');

    expect(invalid1).toThrowError();
    expect(invalid2).toThrowError();
    expect(invalid3).toThrowError();
    expect(valid).not.toThrowError();
  });

  it('should error on invalid variable name format', () => {
    const testInit = (variables: Record<string, string>) => init({ variables });
    const invalid1 = () => testInit({ 'key with whitespace': 'invalid 1' });
    const invalid2 = () => testInit({ ÜBER: 'invalid 2' });
    const invalid3 = () => testInit({ '3RDTEST': 'invalid 3' });
    const invalid4 = () => testInit({ 'NO-WORK': 'invalid 4' });
    const valid = () => testInit({ FOO: 'bar' });

    expect(invalid1).toThrowError();
    expect(invalid2).toThrowError();
    expect(invalid3).toThrowError();
    expect(invalid4).toThrowError();
    expect(valid).not.toThrowError();
  });

  it('should return env value with config', () => {
    const envValueWithConfig = v('bar', {
      quotes: 'single',
    });

    expect(envValueWithConfig).toMatchObject({
      _value: 'bar',
      config: {
        quotes: 'single',
      },
    });
  });

  it('should compile a single env file with implicit default env', async () => {
    const filePath = createFilePath('simple-single-with-implicit-env.env');

    await init({
      variables: {
        FOO: 'bar',
        BAR: 'baz',
        BAZ: v('phew', {
          quotes: 'none',
        }),
      },
    })
      .compile(['FOO', 'BAR', 'BAZ'], filePath)
      .execute();

    expect(await readFile(filePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
FOO=bar
BAR=baz
BAZ=phew
    `.trim(),
    );
  });

  it('should compile two env files with implicit default env', async () => {
    const filePath1 = createFilePath('file1.env');
    const filePath2 = createFilePath('file2.env');

    await init({
      variables: {
        FOO: 'bar',
        BAR: 'baz',
      },
    })
      .compile(['FOO'], filePath1)
      .compile(['BAR'], filePath2)
      .execute();

    expect(await readFile(filePath1, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
FOO=bar
    `.trim(),
    );

    expect(await readFile(filePath2, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
BAR=baz
    `.trim(),
    );
  });

  it('should support different quotation styles as top-level config', async () => {
    const noQuotesFilePath = createFilePath('no-quotes.env');
    await init({
      variables: {
        QUOTE_STYLE: 'none',
      },
    })
      .compile(['QUOTE_STYLE'], noQuotesFilePath)
      .execute();

    const singleQuotesFilePath = createFilePath('single-quotes.env');
    await init({
      variables: {
        QUOTE_STYLE: 'single',
      },
      quotes: 'single',
    })
      .compile(['QUOTE_STYLE'], singleQuotesFilePath)
      .execute();

    const doubleQuotesFilePath = createFilePath('double-quotes.env');
    await init({
      variables: {
        QUOTE_STYLE: 'double',
      },
      quotes: 'double',
    })
      .compile(['QUOTE_STYLE'], doubleQuotesFilePath)
      .execute();

    expect(await readFile(noQuotesFilePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
QUOTE_STYLE=none
    `.trim(),
    );

    expect(await readFile(singleQuotesFilePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
QUOTE_STYLE='single'
    `.trim(),
    );

    expect(await readFile(doubleQuotesFilePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
QUOTE_STYLE="double"
    `.trim(),
    );
  });

  it('should support different quotation styles as env-var-level config', async () => {
    const filePath = createFilePath('mixed-quote-style-config.env');
    await init({
      variables: {
        NO_QUOTES: 'no quotes',
        SINGLE_QUOTES: v('single quotes', { quotes: 'single' }),
        DOUBLE_QUOTES: v('double quotes', { quotes: 'double' }),
      },
    })
      .compile(['NO_QUOTES', 'SINGLE_QUOTES', 'DOUBLE_QUOTES'], filePath)
      .execute();

    expect(await readFile(filePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
NO_QUOTES=no quotes
SINGLE_QUOTES='single quotes'
DOUBLE_QUOTES="double quotes"
    `.trim(),
    );
  });

  it('should error on missing variable value for specified env', () => {
    const values = { staging: 'bar', prod: 'baz' };
    const builder = init({ environments: ['staging', 'prod'], variables: { BAR: values } });
    Reflect.deleteProperty(values, 'prod');

    expect(() => builder.compile(['BAR'], { prod: createFilePath('missing-value.env') })).toThrow(
      'missing value for variable "BAR" in environment "prod"',
    );
  });

  it('should compile two env files with environment-specific values', async () => {
    const devFilePath = createFilePath('dev.env');
    const stagingFilePath = createFilePath('staging.env');

    await init({
      environments: ['develop', 'staging'],
      variables: {
        API_URL: {
          develop: 'https://dev.api.local',
          staging: 'https://staging.api.local',
        },
      },
    })
      .compile(['API_URL'], {
        develop: devFilePath,
        staging: stagingFilePath,
      })
      .execute();

    expect(await readFile(devFilePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
API_URL=https://dev.api.local
    `.trim(),
    );

    expect(await readFile(stagingFilePath, 'utf8')).toEqual(
      `
# ${compileDisclaimer}
API_URL=https://staging.api.local
    `.trim(),
    );
  });

  it('should preserve values in a dotenv round trip with automatic quoting', async () => {
    const file = createFilePath('round-trip.env');
    await init({
      variables: {
        LABEL: 'x#y',
        PAD: '  two  ',
        DESCRIPTION: 'hi\nthere=ok',
        TITLE: "it's #1",
        LITERAL: 'x\\ny',
        EMPTY: '',
        PORT: 8108,
        FLAG: false,
      },
    })
      .compile(['LABEL', 'PAD', 'DESCRIPTION', 'TITLE', 'LITERAL', 'EMPTY', 'PORT', 'FLAG'], file)
      .execute();

    expect(parseEnv(await readFile(file, 'utf8'))).toEqual({
      LABEL: 'x#y',
      PAD: '  two  ',
      DESCRIPTION: 'hi\nthere=ok',
      TITLE: "it's #1",
      LITERAL: 'x\\ny',
      EMPTY: '',
      PORT: '8108',
      FLAG: 'false',
    });
  });

  it('should report the variable when its requested quoting would alter its value', () => {
    const builder = init({ variables: { LABEL: v('x#y', { quotes: 'none' }) } });

    expect(() => builder.compile(['LABEL'], createFilePath('unsafe-quote.env'))).toThrow(
      'value for "LABEL" cannot be represented with none dotenv quoting',
    );
  });

  it('should reject unknown output environments before enqueuing any files from that call', async () => {
    const kept = createFilePath('kept.env');
    const discarded = createFilePath('discarded.env');
    const typo = createFilePath('typo.env');
    const builder = init({ environments: ['dev'], variables: { PORT: 8108 } }).compile(
      ['PORT'],
      kept,
    );

    expect(() =>
      // @ts-expect-error Simulate a JavaScript caller passing an unknown environment.
      builder.compile(['PORT'], { dev: discarded, stagin: typo }),
    ).toThrow('unknown output environment "stagin"');

    await builder.execute();
    expect(parseEnv(await readFile(kept, 'utf8'))).toEqual({ PORT: '8108' });
    expect(await readFile(discarded, 'utf8').catch((error: unknown) => error)).toMatchObject({
      code: 'ENOENT',
    });
    expect(await readFile(typo, 'utf8').catch((error: unknown) => error)).toMatchObject({
      code: 'ENOENT',
    });
  });

  it('should reject duplicate paths within a call and across queued calls', async () => {
    const file = createFilePath('duplicate.env');
    const builder = init({
      environments: ['dev', 'prod'],
      variables: { HOST: { dev: 'local', prod: 'remote' }, PORT: 8108 },
    });

    expect(() =>
      builder.compile(['HOST'], { dev: file, prod: `${targetDir}/./duplicate.env` }),
    ).toThrow('duplicate dotenv output path');

    builder.compile(['HOST'], { dev: file });
    expect(() => builder.compile(['PORT'], file)).toThrow('duplicate dotenv output path');
    await builder.execute();
    expect(parseEnv(await readFile(file, 'utf8'))).toEqual({ HOST: 'local' });
  });
});

it('rejects incomplete, extra and ambiguous environment maps during init', () => {
  const environments = ['dev', 'prod'];
  const invalidCases = [
    { values: { dev: 'a' }, code: 'INVALID_VALUE', environment: 'prod' },
    {
      values: { dev: 'a', prod: 'b', typo: 'c' },
      code: 'INVALID_ENVIRONMENT',
      environment: 'typo',
    },
    {
      values: { dev: 'a', prod: 'b', _value: 'c' },
      code: 'INVALID_ENVIRONMENT',
      environment: '_value',
    },
  ];

  for (const { values, code, environment } of invalidCases) {
    try {
      Reflect.apply(init, undefined, [{ environments, variables: { URL: values } }]);
      throw new Error('init accepted an invalid environment map');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvAsCodeError);
      expect(error).toMatchObject({ code, context: { variable: 'URL', environment } });
    }
  }
});

it('rejects empty and duplicate selections without queuing an output', async () => {
  const builder = init({ variables: { PORT: 8108 } });
  const path = createFilePath('invalid-selection.env');
  expect(() => builder.compile([], path)).toThrow('at least one variable must be selected');
  expect(() => builder.compile(['PORT', 'PORT'], path)).toThrow('duplicate selected variable');
  await builder.execute();
  expect(await readFile(path, 'utf8').catch((error: unknown) => error)).toMatchObject({
    code: 'ENOENT',
  });
});

it.each(['# both quotes \' and "', 'a\rb', 'a\0b', '\uD800'])(
  'rejects unrepresentable dotenv value %p',
  (value) => {
    const builder = init({ variables: { VALUE: value } });
    expect(() => builder.compile(['VALUE'], createFilePath('unrepresentable.env'))).toThrow(
      EnvAsCodeError,
    );
  },
);
