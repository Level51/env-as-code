import type { EnvOptions } from './types.js';

export function createReporter(
  logger: EnvOptions['logger'] = (message) => {
    process.stderr.write(`${message}\n`);
  },
) {
  return (message: string) => {
    if (!logger) return;
    try {
      void Promise.resolve(logger(`[env-as-code] ${message}`)).catch(() => {});
    } catch {
      // A logging failure must never interrupt file generation.
    }
  };
}
