/** Stable codes for failures reported by env-as-code. */
export type EnvAsCodeErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_ENVIRONMENT'
  | 'INVALID_VARIABLE'
  | 'INVALID_VALUE'
  | 'INVALID_SELECTION'
  | 'INVALID_OUTPUT'
  | 'DUPLICATE_OUTPUT'
  | 'OUTPUT_PREFLIGHT_FAILED'
  | 'OUTPUT_WRITE_FAILED'
  | 'MISSING_SECRET'
  | 'SECRET_RESOLUTION_FAILED';

/** Identifies the input or output associated with an error. */
export interface EnvAsCodeErrorContext {
  readonly variable?: string;
  readonly environment?: string;
  readonly path?: string;
  readonly provider?: string;
  readonly reference?: string;
}

/** A configuration, rendering, or output error with a stable code and optional context. */
export class EnvAsCodeError extends Error {
  override readonly name = 'EnvAsCodeError';

  constructor(
    readonly code: EnvAsCodeErrorCode,
    message: string,
    readonly context: EnvAsCodeErrorContext = {},
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
