import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const expectedKeys = {
  staging: 'demo-staging#only',
  production: 'demo-production#only',
};
const environment = process.env.CI_ENVIRONMENT_NAME;
assert.ok(
  environment === 'review' || Object.hasOwn(expectedKeys, environment),
  'Expected the demo job to have a known environment',
);

const cwd = mkdtempSync(join(tmpdir(), 'env-as-code-demo-'));
const shared = join(cwd, '.env.shared');
const api = join(cwd, '.env.api');
const previous = 'APP_PORT=3000';

try {
  writeFileSync(shared, previous);
  const child = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./env.mts', import.meta.url))],
    {
      cwd,
      encoding: 'utf8',
    },
  );
  if (child.error) throw child.error;

  if (environment === 'review') {
    assert.equal(child.status, 1, 'Expected generation to fail when the CI variable is missing');
    assert.ok(
      child.stderr.includes('GitLab CI variable "ENV_AS_CODE_DEMO_API_KEY" is missing or empty'),
      'Expected a missing CI variable diagnostic',
    );
    assert.equal(
      readFileSync(shared, 'utf8'),
      previous,
      'Expected the existing file to be untouched',
    );
    assert.ok(!existsSync(api), 'Expected the API output to be absent');
    console.log('Missing CI variable rejected before any output was written.');
  } else {
    const expectedKey = expectedKeys[environment];
    assert.equal(child.status, 0, 'Expected generation to succeed with a scoped CI variable');
    assert.deepEqual(parseEnv(readFileSync(shared, 'utf8')), { APP_PORT: '8108' });
    const config = parseEnv(readFileSync(api, 'utf8'));
    assert.equal(config.API_URL, `https://${environment}.example.test`);
    assert.equal(config.APP_PORT, '8108');
    assert.ok(config.API_KEY === expectedKey, 'Expected the CI variable for this environment');
    assert.equal(statSync(api).mode & 0o777, 0o600);
    assert.ok(child.stderr.includes('Resolving 1 GitLab CI variable'));
    assert.ok(
      !child.stdout.includes(expectedKey) && !child.stderr.includes(expectedKey),
      'Expected the CI variable value to be absent from generation logs',
    );
    console.log(
      `${environment}: scoped CI variable resolved, logs checked, API file mode is 0600.`,
    );
  }
} finally {
  rmSync(cwd, { force: true, recursive: true });
}
