import { renameSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'bun:test';
import { gitlabSecret, init } from '../src/main.js';
import { createSecretResolver } from '../src/secrets/resolver.js';

const root = await mkdtemp(join(tmpdir(), 'env-as-code-writer-'));
afterAll(() => rm(root, { recursive: true, force: true }));

it('preflights all paths before writing and keeps the batch queued when a parent is missing', async () => {
  const path = join(root, 'preflight.env');
  const missing = join(root, 'missing');
  const other = join(missing, 'other.env');
  await writeFile(path, 'PORT=3000');
  const builder = init({ variables: { PORT: 8108 }, logger: false })
    .compile(['PORT'], path)
    .compile(['PORT'], other);

  expect(await builder.execute().catch((error: unknown) => error)).toMatchObject({
    code: 'OUTPUT_PREFLIGHT_FAILED',
    context: { path: other },
    cause: { code: 'ENOENT' },
  });
  expect(await readFile(path, 'utf8')).toBe('PORT=3000');
  await mkdir(missing);
  await builder.execute();
  expect(await readFile(path, 'utf8')).toContain('PORT=8108');
  expect(await readFile(other, 'utf8')).toContain('PORT=8108');
});

it.skipIf(process.platform === 'win32')(
  'rejects symlink destinations and aliases through parent directories',
  async () => {
    const parent = join(root, 'real');
    const alias = join(root, 'alias');
    const path = join(parent, 'existing.env');
    const link = join(parent, 'linked.env');
    await mkdir(parent);
    await writeFile(path, 'PORT=3000');
    await symlink(parent, alias);
    await symlink(path, link);

    const config = { variables: { PORT: 8108 }, logger: false } as const;
    const duplicate = init(config)
      .compile(['PORT'], path)
      .compile(['PORT'], join(alias, 'existing.env'));
    expect(await duplicate.execute().catch((error: unknown) => error)).toMatchObject({
      code: 'DUPLICATE_OUTPUT',
    });
    const symlinkOutput = init(config).compile(['PORT'], link);
    expect(await symlinkOutput.execute().catch((error: unknown) => error)).toMatchObject({
      code: 'INVALID_OUTPUT',
    });
    expect(await readFile(path, 'utf8')).toBe('PORT=3000');
  },
);

it.skipIf(process.platform === 'win32')(
  'replaces ordinary files atomically and preserves their mode',
  async () => {
    const file = join(root, 'mode.env');
    await writeFile(file, 'PORT=3000');
    await chmod(file, 0o640);
    const old = await stat(file);
    await init({ variables: { PORT: 8108 }, logger: false })
      .compile(['PORT'], file)
      .execute();
    const current = await stat(file);
    expect(current.ino).not.toBe(old.ino);
    expect(current.mode & 0o777).toBe(0o640);
    expect(await readFile(file, 'utf8')).toContain('PORT=8108');
  },
);

it('retries a failed secret-bearing write and leaves completed writes out of the queue', async () => {
  const key = 'ENV_AS_CODE_WRITER_TEST_FIXTURE';
  const env = process.env[key];
  const parent = join(root, 'retry');
  const moved = join(root, 'retry-moved');
  const path = join(parent, 'secret.env');
  const ready = join(root, 'ready.env');
  await mkdir(parent);

  try {
    process.env[key] = 'synthetic-fixture';
    let interrupt = true;
    const builder = init({
      variables: { PORT: 8108, TOKEN: gitlabSecret(key) },
      logger: (message) => {
        if (interrupt && message.endsWith('Writing 2 files.')) {
          renameSync(parent, moved);
          interrupt = false;
        }
      },
    })
      .compile(['PORT'], ready)
      .compile(['TOKEN'], path);

    expect(await builder.execute().catch((error: unknown) => error)).toMatchObject({
      code: 'OUTPUT_WRITE_FAILED',
      context: { path },
      cause: { code: 'ENOENT' },
    });
    expect(await readFile(ready, 'utf8')).toContain('PORT=8108');
    await rm(ready);
    await rename(moved, parent);
    process.env[key] = 'synthetic-new-fixture';
    await builder.execute();
    expect(await readdir(parent)).toEqual(['secret.env']);
    expect(await readFile(path, 'utf8')).toContain('TOKEN=synthetic-new-fixture');
    expect(await readFile(ready, 'utf8').catch((error: unknown) => error)).toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    if (env === undefined) delete process.env[key];
    else process.env[key] = env;
  }
});

it('serializes concurrent executions and writes each queued file once', async () => {
  const path = join(root, 'concurrent.env');
  const writes: string[] = [];
  const builder = init({
    variables: { PORT: 8108 },
    logger: (message) => {
      if (message.includes('Wrote ')) writes.push(message);
    },
  }).compile(['PORT'], path);
  await Promise.all([builder.execute(), builder.execute(), builder.execute()]);
  expect(writes).toHaveLength(1);
  expect(await readFile(path, 'utf8')).toContain('PORT=8108');
});

it('resolves a repeated secret reference once per execution', async () => {
  const reference = gitlabSecret('DEMO');
  let reads = 0;
  const env = {
    get DEMO() {
      return `fixture-${++reads}`;
    },
  };
  const resolve = createSecretResolver(env);
  expect(await resolve(reference, { path: 'first.env' })).toBe('fixture-1');
  expect(await resolve(reference, { path: 'second.env' })).toBe('fixture-1');
  expect(await createSecretResolver(env)(reference, { path: 'third.env' })).toBe('fixture-2');
});
