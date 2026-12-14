import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const releaseTarball = process.argv[2];
const temporary = await mkdtemp(join(tmpdir(), 'env-as-code-pack-'));
const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: 'inherit', ...options });

try {
  run('npm', ['pack', '--pack-destination', temporary], { cwd: root });
  const tarball = (await readdir(temporary)).find((name) => name.endsWith('.tgz'));
  assert.ok(tarball, 'npm pack produced a tarball');
  const npmOptions = [
    '--offline',
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    '--no-package-lock',
    '--cache',
    '.npm-cache',
  ];
  run('npm', ['install', ...npmOptions, join(temporary, tarball)], { cwd: temporary });
  const installed = join(temporary, 'node_modules', 'env-as-code');
  const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  await readFile(join(installed, 'LICENSE'), 'utf8');
  await readFile(join(installed, 'CHANGELOG.md'), 'utf8');

  const sourceReadme = await readFile(join(root, 'README.md'), 'utf8');
  assert.equal(await readFile(join(installed, 'README.md'), 'utf8'), sourceReadme);
  await copyFile(join(root, 'type-tests', 'consumer.ts'), join(temporary, 'consumer.mts'));
  const examples = [...sourceReadme.matchAll(/^```ts\n([\s\S]*?)^```$/gm)];
  const pem = '-----BEGIN PRIVATE KEY-----\nZml4dHVyZQ==\n-----END PRIVATE KEY-----\n';
  const exampleFiles = [];
  for (const [index, [, contents]] of examples.entries()) {
    const directory = join(temporary, `example-${index}`);
    const file = join(directory, 'env.mts');
    await mkdir(directory);
    await writeFile(file, contents);
    exampleFiles.push(file);
    run(process.execPath, [file], {
      cwd: directory,
      env: {
        ...process.env,
        CI_TYPESENSE_API_KEY: 'synthetic-pack-fixture',
        CI_APP_PRIVATE_KEY: pem,
      },
    });
  }

  assert.equal(examples.length, 6);
  const readOutput = async (index, file) =>
    parseEnv(await readFile(join(temporary, `example-${index}`, file), 'utf8'));
  assert.deepEqual(await readOutput(0, '.env'), { APP_PORT: '8108', APP_NAME: 'Search' });
  assert.equal((await readOutput(1, '.env.dev')).TYPESENSE_HOST, 'localhost');
  assert.equal((await readOutput(1, '.env.staging')).TYPESENSE_HOST, 'search.example.com');
  assert.equal((await readOutput(2, '.env')).APP_LABEL, 'Demo #1');
  const compatible = await readFile(join(temporary, 'example-3', '.env'), 'utf8');
  assert.equal(parseEnv(compatible).APP_CODE, '0012');
  assert.ok(compatible.endsWith(`APP_PRIVATE_KEY="${pem.replaceAll('\n', '\\n')}"`));
  assert.equal((await readOutput(4, '.env.staging')).TYPESENSE_API_KEY, 'synthetic-pack-fixture');
  await assert.rejects(readFile(join(temporary, 'example-5', '.env')), { code: 'ENOENT' });

  const tsc =
    process.env.ENV_AS_CODE_TEST_TSC ?? join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  run(
    process.execPath,
    [
      tsc,
      '--strict',
      '--module',
      'nodenext',
      '--target',
      'es2022',
      '--declaration',
      '--emitDeclarationOnly',
      'consumer.mts',
      ...exampleFiles,
    ],
    { cwd: temporary },
  );
  console.log('Packed consumer declarations and README examples passed.');
  if (releaseTarball) {
    await copyFile(join(temporary, tarball), releaseTarball);
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
