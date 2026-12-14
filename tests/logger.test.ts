import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, afterAll, spyOn } from 'bun:test';
import { init } from '../src/main.js';

const targetDir = await mkdtemp(join(tmpdir(), 'env-as-code-'));
const createFilePath = (filename: string) => join(targetDir, filename);

afterAll(() => rm(targetDir, { recursive: true, force: true }));

describe('Logging', () => {
  it('should report which files were compiled and written without logging variable data', async () => {
    const file = createFilePath('logging.env');
    const messages: string[] = [];
    const builder = init({
      environments: ['develop'],
      variables: { LABEL: 'example-value', PORT: 8108 },
      logger: (message) => messages.push(message),
    }).compile(['LABEL', 'PORT'], { develop: file });

    expect(messages).toEqual([
      `[env-as-code] Compiled ${JSON.stringify(file)} for environment "develop" with 2 variables.`,
    ]);

    await builder.execute();
    expect(messages.slice(1)).toEqual([
      '[env-as-code] Writing 1 file.',
      `[env-as-code] Wrote ${JSON.stringify(file)}.`,
    ]);
  });

  it('should write progress to stderr by default and support opting out', async () => {
    const stderr = spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await init({ variables: { PORT: 8108 } })
        .compile(['PORT'], createFilePath('default-logging.env'))
        .execute();
      expect(stderr.mock.calls.map(([message]) => message)).toContain(
        '[env-as-code] Writing 1 file.\n',
      );
      stderr.mockClear();

      await init({ variables: { PORT: 8108 }, logger: false })
        .compile(['PORT'], createFilePath('quiet.env'))
        .execute();
      expect(stderr).not.toHaveBeenCalled();
    } finally {
      stderr.mockRestore();
    }
  });
});

it('handles rejected logger promises without interrupting writes', async () => {
  const file = createFilePath('async-logger.env');
  const messages: string[] = [];
  await init({
    variables: { PORT: 8108 },
    logger: async (message) => {
      messages.push(message);
      throw new Error('test logger rejection');
    },
  })
    .compile(['PORT'], file)
    .execute();
  await new Promise<void>((done) => setImmediate(done));
  expect(messages).toHaveLength(3);
  expect(await readFile(file, 'utf8')).toContain('PORT=8108');
});
