/**
 * Stale Chunk Catcher TypeScript Definitions
 */

export interface StaleChunkErrorInfo {
  /** Error message */
  message: string;
  /** Filename where the error occurred */
  filename: string;
  /** Current retry count */
  retryCount: number;
}

export interface StaleChunkRecoveryInfo {
  /** Number of retries it took to recover */
  retryCount: number;
}

export interface StaleChunkCatcherUIOptions {
  /** Title shown during retry attempts */
  retryingTitle?: string;
  /** Message shown during retry attempts */
  retryingMessage?: string;
  /** Title shown when max retries reached */
  failedTitle?: string;
  /** Message shown when max retries reached */
  failedMessage?: string;
  /** Text for the manual reload button */
  buttonText?: string;
  /** Color of the loading spinner */
  retryingSpinnerColor?: string;
  /** Background color of the overlay */
  backgroundColor?: string;
  /** Text color */
  textColor?: string;
  /** Button background color */
  buttonColor?: string;
  /** Button text color */
  buttonTextColor?: string;
  /** Z-index of the overlay */
  zIndex?: number;
}

export interface StaleChunkCatcherOptions {
  /** Maximum number of automatic retry attempts (default: 3) */
  maxRetries?: number;
  /** Initial delay before retry in milliseconds (default: 1000) */
  retryDelay?: number;
  /** Multiplier for exponential backoff (default: 1.5) */
  retryDelayMultiplier?: number;
  /** Whether to show the UI overlay (default: true) */
  showUI?: boolean;
  /** Whether to unregister service workers (default: true) */
  clearServiceWorker?: boolean;
  /** Whether to clear Cache API caches (default: true) */
  clearCaches?: boolean;
  /** Whether to clear Workbox-specific caches (default: true) */
  clearWorkbox?: boolean;
  /**
   * Allowed origins for error detection.
   * null = same origin only
   * array = specific origins
   * ['*'] = all origins (not recommended)
   */
  allowedOrigins?: string[] | null;
  /** Storage key for retry tracking (default: 'stale_chunk_catcher_retries') */
  storageKey?: string;
  /** Time window to track retries in milliseconds (default: 30000) */
  retryWindowMs?: number;
  /** Callback when a stale chunk error is detected */
  onError?: (info: StaleChunkErrorInfo) => void;
  /** Callback before each retry attempt */
  onRetry?: (info: StaleChunkErrorInfo) => void;
  /** Callback when max retries is reached */
  onMaxRetriesReached?: (info: StaleChunkErrorInfo) => void;
  /** Callback when successfully recovered after reload */
  onRecovered?: (info: StaleChunkRecoveryInfo) => void;
  /** UI customization options */
  ui?: StaleChunkCatcherUIOptions;
}

export class StaleChunkCatcher {
  /**
   * Create a new StaleChunkCatcher instance
   * @param options Configuration options
   */
  constructor(options?: StaleChunkCatcherOptions);

  /**
   * Initialize the error catcher and start listening for errors
   * @returns The instance for chaining
   */
  init(): this;

  /**
   * Destroy the error catcher and clean up event listeners
   */
  destroy(): void;

  /**
   * Trigger a manual reload with cache clearing
   * @returns Promise that resolves when reload is triggered
   */
  manualReload(): Promise<void>;

  /**
   * Static method for quick initialization
   * @param options Configuration options
   * @returns Initialized StaleChunkCatcher instance
   */
  static init(options?: StaleChunkCatcherOptions): StaleChunkCatcher;
}

export default StaleChunkCatcher;
