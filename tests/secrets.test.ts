import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it, afterAll, spyOn } from 'bun:test';
import { gitlabSecret, init, v } from '../src/main.js';

const targetDir = await mkdtemp(join(tmpdir(), 'env-as-code-'));
const createFilePath = (filename: string) => join(targetDir, filename);

afterAll(() => rm(targetDir, { recursive: true, force: true }));

const testKey = () => `ENV_AS_CODE_TEST_${randomUUID().replaceAll('-', '')}`;

describe('GitLab CI secrets', () => {
  it('should resolve plain and stage-specific references at execution and keep values private in output messages', async () => {
    const key = testKey();
    const value = '  synthetic#value  ';
    const file = createFilePath('gitlab-secret.env');
    const messages: string[] = [];
    const consoleLog = spyOn(console, 'log').mockImplementation(() => {});
    try {
      const builder = init({
        environments: ['staging', 'production'],
        variables: {
          API_KEY: gitlabSecret(key),
          OTHER_KEY: {
            staging: v(gitlabSecret(key), { quotes: 'double' }),
            production: gitlabSecret(testKey()),
          },
        },
        logger: (message) => messages.push(message),
      }).compile(['API_KEY', 'OTHER_KEY'], { staging: file });

      await writeFile(file, 'PREVIOUS=1', { mode: 0o644 });
      if (process.platform !== 'win32') await chmod(file, 0o644);
      process.env[key] = value;
      await builder.execute();
      builder.print();

      const contents = await readFile(file, 'utf8');
      expect(parseEnv(contents)).toEqual({ API_KEY: value, OTHER_KEY: value });
      expect(contents).toContain(`OTHER_KEY="${value}"`);
      if (process.platform !== 'win32') {
        expect((await stat(file)).mode & 0o777).toBe(0o600);
      }

      expect(messages).toContain(
        '[env-as-code] Resolving 1 GitLab CI variable from the job environment.',
      );
      expect(messages.join('\n')).not.toContain(value);
      const printed = JSON.stringify(consoleLog.mock.calls);
      expect(printed).toContain(key);
      expect(printed).not.toContain(value);
    } finally {
      delete process.env[key];
      consoleLog.mockRestore();
    }
  });

  it('should allow a shared output to omit an unavailable GitLab CI variable', async () => {
    const file = createFilePath('no-gitlab-secret.env');
    await init({
      variables: { PORT: 8108, API_KEY: gitlabSecret(testKey()) },
      logger: false,
    })
      .compile(['PORT'], file)
      .execute();

    expect(parseEnv(await readFile(file, 'utf8'))).toEqual({ PORT: '8108' });
  });

  it('should leave the entire batch unwritten for missing and empty values and resolve again on retry', async () => {
    const key = testKey();
    const shared = createFilePath('gitlab-retry-shared.env');
    const secret = createFilePath('gitlab-retry-secret.env');
    await writeFile(shared, 'PORT=3000');

    const builder = init({
      environments: ['staging'],
      variables: { PORT: 8108, API_KEY: gitlabSecret(key) },
      logger: false,
    })
      .compile(['PORT'], shared)
      .compile(['API_KEY'], { staging: secret });
    const message = `GitLab CI variable "${key}" is missing or empty for "API_KEY" in ${JSON.stringify(secret)} for environment "staging"`;

    try {
      for (const value of [undefined, '']) {
        if (value !== undefined) process.env[key] = value;
        const error: unknown = await builder.execute().catch((error: unknown) => error);
        expect(error).toMatchObject({
          code: 'MISSING_SECRET',
          message,
          context: {
            provider: 'gitlab',
            reference: key,
            path: secret,
            variable: 'API_KEY',
            environment: 'staging',
          },
        });
        expect(await readFile(shared, 'utf8')).toBe('PORT=3000');
        expect(await readFile(secret, 'utf8').catch((error: unknown) => error)).toMatchObject({
          code: 'ENOENT',
        });
      }

      process.env[key] = 'synthetic-retry-value';
      await builder.execute();
      expect(parseEnv(await readFile(shared, 'utf8'))).toEqual({ PORT: '8108' });
      expect(parseEnv(await readFile(secret, 'utf8'))).toEqual({
        API_KEY: 'synthetic-retry-value',
      });
    } finally {
      delete process.env[key];
    }
  });
});

it('previews literal lines and secret references without resolving or writing files', async () => {
  const key = testKey();
  const file = createFilePath('preview.env');
  const consoleLog = spyOn(console, 'log').mockImplementation(() => {});
  try {
    const builder = init({
      environments: ['staging'],
      variables: { LABEL: 'label # one', API_KEY: gitlabSecret(key) },
      logger: false,
    }).compile(['LABEL', 'API_KEY'], { staging: file });
    expect(builder.preview()).toBe(builder);
    const printed = consoleLog.mock.calls[0][0];
    expect(printed).toContain(`${file} (staging)`);
    expect(printed).toContain("LABEL='label # one'");
    expect(printed).toContain(`API_KEY=[secret:gitlab:${key}]`);
    expect(printed).toContain('1 file · 2 variables · 1 secret');
    expect(await readFile(file, 'utf8').catch((error: unknown) => error)).toMatchObject({
      code: 'ENOENT',
    });
    process.env[key] = 'synthetic-preview-value';
    await builder.execute();
    expect(parseEnv(await readFile(file, 'utf8'))).toMatchObject({
      API_KEY: 'synthetic-preview-value',
    });
  } finally {
    consoleLog.mockRestore();
    delete process.env[key];
  }
});
