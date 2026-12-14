import { randomUUID } from 'node:crypto';
import { lstat, open, realpath, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { EnvAsCodeError } from './errors.js';

interface Destination {
  readonly path: string;
  readonly canonicalPath: string;
  readonly existingMode?: number;
}

export async function inspectDestinations(paths: readonly string[]): Promise<Destination[]> {
  const seen = new Map<string, string>();
  const destinations = [];
  for (const path of paths) {
    const context = { path };
    try {
      const parent = await realpath(dirname(path));
      if (!(await stat(parent)).isDirectory()) {
        throw new EnvAsCodeError(
          'INVALID_OUTPUT',
          `output parent is not a directory for ${JSON.stringify(path)}`,
          context,
        );
      }
      const canonicalPath = join(parent, basename(path));
      const key = process.platform === 'win32' ? canonicalPath.toLowerCase() : canonicalPath;
      const previous = seen.get(key);
      if (previous !== undefined) {
        throw new EnvAsCodeError(
          'DUPLICATE_OUTPUT',
          `output paths ${JSON.stringify(previous)} and ${JSON.stringify(path)} refer to the same destination`,
          context,
        );
      }

      const entry = await lstat(canonicalPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      if (entry && !entry.isFile()) {
        throw new EnvAsCodeError(
          'INVALID_OUTPUT',
          `expected a regular file or a new file at ${JSON.stringify(path)}`,
          context,
        );
      }

      seen.set(key, path);
      destinations.push({ path, canonicalPath, existingMode: entry && entry.mode & 0o777 });
    } catch (error) {
      if (error instanceof EnvAsCodeError) throw error;
      throw new EnvAsCodeError(
        'OUTPUT_PREFLIGHT_FAILED',
        `could not validate output path ${JSON.stringify(path)}`,
        context,
        { cause: error },
      );
    }
  }
  return destinations;
}

export async function writeOutput(
  destination: Destination,
  contents: string,
  containsSecrets: boolean,
) {
  const { path, canonicalPath, existingMode } = destination;
  const temporary = join(dirname(canonicalPath), `.env-as-code-${randomUUID()}`);
  let created = false;

  try {
    const handle = await open(temporary, 'wx', 0o600);
    created = true;
    try {
      await handle.writeFile(contents, 'utf8');
      if (process.platform !== 'win32') {
        const mode = containsSecrets ? 0o600 : (existingMode ?? 0o666 & ~process.umask());
        await handle.chmod(mode);
      }
    } finally {
      await handle.close();
    }
    await rename(temporary, canonicalPath);
  } catch (error) {
    if (created) await unlink(temporary).catch(() => {});
    throw new EnvAsCodeError(
      'OUTPUT_WRITE_FAILED',
      `could not write ${JSON.stringify(path)}`,
      { path },
      { cause: error },
    );
  }
}
