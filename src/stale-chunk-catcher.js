/**
 * Stale Chunk Catcher
 *
 * Handles errors caused by non-incremental builds where old chunks are replaced
 * and the browser tries to load stale/missing JavaScript bundles.
 *
 * @version 1.0.0
 * @license MIT
 */

(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined'
    ? module.exports = factory()
    : typeof define === 'function' && define.amd
      ? define(factory)
      : (global = global || self, global.StaleChunkCatcher = factory());
}(this, function () {
  'use strict';

  /**
   * Error patterns that indicate stale/missing chunks across browsers
   */
  const STALE_CHUNK_PATTERNS = [
    // Chrome/Edge - When HTML is returned instead of JS (404 pages)
    /Unexpected token '<'/i,
    /Unexpected token '\x3c'/i,

    // Firefox - Similar HTML instead of JS error
    /expected expression, got '<'/i,
    /expected expression, got '\x3c'/i,

    // Safari - Variable not found (chunk didn't load)
    /Can't find variable:/i,

    // Chrome/Firefox - Reference errors for missing chunk exports
    /ReferenceError:.*is not defined/i,
    /Uncaught ReferenceError:.*is not defined/i,

    // Webpack specific chunk loading errors
    /Loading chunk \d+ failed/i,
    /ChunkLoadError/i,

    // Dynamic import failures
    /Failed to fetch dynamically imported module/i,
    /error loading dynamically imported module/i,

    // Network errors during chunk load
    /Loading CSS chunk.*failed/i,

    // Vite specific
    /Failed to load module script/i,
    /Unable to preload CSS/i,
  ];

  /**
   * File patterns that indicate first-party bundles
   */
  const BUNDLE_FILE_PATTERNS = [
    /\.js$/i,
    /\.mjs$/i,
    /\.chunk\.js$/i,
    /\.bundle\.js$/i,
    /[a-f0-9]{8,}\.js$/i,  // Hash-based filenames
    /\.(vendor|main|app|runtime|chunk)[\.-]/i,
  ];

  /**
   * Default configuration
   */
  const DEFAULT_CONFIG = {
    maxRetries: 3,
    retryDelay: 1000,
    retryDelayMultiplier: 1.5,
    showUI: true,
    clearServiceWorker: true,
    clearCaches: true,
    clearWorkbox: true,
    allowedOrigins: null, // null = same origin only, array = specific origins
    storageKey: 'stale_chunk_catcher_retries',
    retryWindowMs: 30000, // Time window to track retries
    onError: null,
    onRetry: null,
    onMaxRetriesReached: null,
    onRecovered: null,

    // UI Customization
    ui: {
      retryingTitle: 'Updating Application',
      retryingMessage: 'A new version is available. Please wait while we refresh...',
      failedTitle: 'Update Required',
      failedMessage: 'We couldn\'t automatically update the application. Please click the button below to refresh.',
      buttonText: 'Refresh Now',
      retryingSpinnerColor: '#3b82f6',
      backgroundColor: 'rgba(0, 0, 0, 0.85)',
      textColor: '#ffffff',
      buttonColor: '#3b82f6',
      buttonTextColor: '#ffffff',
      zIndex: 999999,
    }
  };

  /**
   * Main StaleChunkCatcher class
   */
  class StaleChunkCatcher {
    constructor(options = {}) {
      this.config = this._mergeConfig(DEFAULT_CONFIG, options);
      this.isRetrying = false;
      this.overlayElement = null;
      this.boundErrorHandler = this._handleError.bind(this);
      this.boundUnhandledRejectionHandler = this._handleUnhandledRejection.bind(this);
    }

    /**
     * Deep merge configuration objects
     */
    _mergeConfig(defaults, overrides) {
      const result = { ...defaults };
      for (const key in overrides) {
        if (overrides[key] !== undefined) {
          if (typeof overrides[key] === 'object' && !Array.isArray(overrides[key]) && overrides[key] !== null) {
            result[key] = this._mergeConfig(defaults[key] || {}, overrides[key]);
          } else {
            result[key] = overrides[key];
          }
        }
      }
      return result;
    }

    /**
     * Initialize the error catcher
     */
    init() {
      // Check if we just recovered from a reload
      this._checkRecovery();

      // Attach global error handlers
      window.addEventListener('error', this.boundErrorHandler, true);
      window.addEventListener('unhandledrejection', this.boundUnhandledRejectionHandler);

      // Inject styles
      this._injectStyles();

      console.log('[StaleChunkCatcher] Initialized');
      return this;
    }

    /**
     * Destroy the error catcher and clean up
     */
    destroy() {
      window.removeEventListener('error', this.boundErrorHandler, true);
      window.removeEventListener('unhandledrejection', this.boundUnhandledRejectionHandler);
      this._removeOverlay();
      console.log('[StaleChunkCatcher] Destroyed');
    }

    /**
     * Handle window error events
     */
    _handleError(event) {
      const error = event.error || event;
      const message = event.message || (error && error.message) || String(event);
      const filename = event.filename || (error && error.fileName) || '';

      if (this._isStaleChunkError(message, filename, error)) {
        event.preventDefault && event.preventDefault();
        this._handleStaleChunk(message, filename);
      }
    }

    /**
     * Handle unhandled promise rejections (for dynamic imports)
     */
    _handleUnhandledRejection(event) {
      const error = event.reason;
      const message = error && (error.message || String(error)) || '';
      const filename = (error && error.fileName) || '';

      if (this._isStaleChunkError(message, filename, error)) {
        event.preventDefault && event.preventDefault();
        this._handleStaleChunk(message, filename);
      }
    }

    /**
     * Check if an error matches stale chunk patterns
     */
    _isStaleChunkError(message, filename, error) {
      // Check if message matches known patterns
      const matchesPattern = STALE_CHUNK_PATTERNS.some(pattern => pattern.test(message));

      if (!matchesPattern) {
        return false;
      }

      // Verify it's from our bundle, not third-party
      if (!this._isFirstPartyError(filename, error)) {
        console.log('[StaleChunkCatcher] Ignoring third-party error:', message);
        return false;
      }

      console.log('[StaleChunkCatcher] Detected stale chunk error:', message);
      return true;
    }

    /**
     * Check if the error originated from first-party code
     */
    _isFirstPartyError(filename, error) {
      // If no filename, try to extract from error stack
      let sourceUrl = filename;

      if (!sourceUrl && error && error.stack) {
        const stackMatch = error.stack.match(/https?:\/\/[^\s]+\.js[^\s]*/i);
        if (stackMatch) {
          sourceUrl = stackMatch[0];
        }
      }

      // If still no source, assume it could be first-party (be cautious)
      if (!sourceUrl) {
        return true;
      }

      try {
        const errorUrl = new URL(sourceUrl, window.location.origin);
        const currentOrigin = window.location.origin;

        // Check against allowed origins
        if (this.config.allowedOrigins) {
          return this.config.allowedOrigins.some(origin => {
            if (origin === '*') return true;
            return errorUrl.origin === origin || errorUrl.href.startsWith(origin);
          });
        }

        // Default: same origin check
        if (errorUrl.origin !== currentOrigin) {
          return false;
        }

        // Additional check: looks like a bundle file
        return BUNDLE_FILE_PATTERNS.some(pattern => pattern.test(sourceUrl));
      } catch (e) {
        // If URL parsing fails, assume first-party
        return true;
      }
    }

    /**
     * Handle a detected stale chunk error
     */
    async _handleStaleChunk(message, filename) {
      if (this.isRetrying) {
        console.log('[StaleChunkCatcher] Already handling a stale chunk error');
        return;
      }

      this.isRetrying = true;

      // Get retry count
      const retryData = this._getRetryData();
      const currentRetries = retryData.count;

      // Call error callback
      if (typeof this.config.onError === 'function') {
        this.config.onError({ message, filename, retryCount: currentRetries });
      }

      if (currentRetries >= this.config.maxRetries) {
        console.log('[StaleChunkCatcher] Max retries reached, showing manual intervention UI');
        this._showFailedUI();

        if (typeof this.config.onMaxRetriesReached === 'function') {
          this.config.onMaxRetriesReached({ message, filename, retryCount: currentRetries });
        }
        return;
      }

      // Increment retry count
      this._incrementRetryCount();

      // Show retrying UI
      if (this.config.showUI) {
        this._showRetryingUI(currentRetries + 1);
      }

      // Call retry callback
      if (typeof this.config.onRetry === 'function') {
        this.config.onRetry({ message, filename, retryCount: currentRetries + 1 });
      }

      // Calculate delay with exponential backoff
      const delay = this.config.retryDelay * Math.pow(this.config.retryDelayMultiplier, currentRetries);

      console.log(`[StaleChunkCatcher] Attempting recovery (attempt ${currentRetries + 1}/${this.config.maxRetries})...`);

      // Wait a moment for UI to render
      await this._sleep(100);

      try {
        // Clear caches and service workers
        await this._clearAll();

        // Wait for the configured delay
        await this._sleep(delay);

        // Perform hard reload
        this._hardReload();
      } catch (e) {
        console.error('[StaleChunkCatcher] Error during recovery:', e);
        this._hardReload();
      }
    }

    /**
     * Clear all caches, service workers, and Workbox data
     */
    async _clearAll() {
      const tasks = [];

      if (this.config.clearServiceWorker) {
        tasks.push(this._clearServiceWorkers());
      }

      if (this.config.clearCaches) {
        tasks.push(this._clearCaches());
      }

      if (this.config.clearWorkbox) {
        tasks.push(this._clearWorkboxCaches());
      }

      await Promise.allSettled(tasks);
    }

    /**
     * Unregister all service workers
     */
    async _clearServiceWorkers() {
      if (!('serviceWorker' in navigator)) {
        return;
      }

      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        const unregisterPromises = registrations.map(registration => {
          console.log('[StaleChunkCatcher] Unregistering service worker:', registration.scope);
          return registration.unregister();
        });
        await Promise.all(unregisterPromises);
        console.log('[StaleChunkCatcher] All service workers unregistered');
      } catch (e) {
        console.error('[StaleChunkCatcher] Error clearing service workers:', e);
      }
    }

    /**
     * Clear all caches from the Cache API
     */
    async _clearCaches() {
      if (!('caches' in window)) {
        return;
      }

      try {
        const cacheNames = await caches.keys();
        const deletePromises = cacheNames.map(name => {
          console.log('[StaleChunkCatcher] Deleting cache:', name);
          return caches.delete(name);
        });
        await Promise.all(deletePromises);
        console.log('[StaleChunkCatcher] All caches cleared');
      } catch (e) {
        console.error('[StaleChunkCatcher] Error clearing caches:', e);
      }
    }

    /**
     * Clear Workbox-specific caches and data
     */
    async _clearWorkboxCaches() {
      try {
        // Clear Workbox precache and runtime caches
        if ('caches' in window) {
          const cacheNames = await caches.keys();
          const workboxCaches = cacheNames.filter(name =>
            name.includes('workbox') ||
            name.includes('precache') ||
            name.includes('runtime') ||
            name.includes('webpack')
          );

          for (const cacheName of workboxCaches) {
            console.log('[StaleChunkCatcher] Deleting Workbox cache:', cacheName);
            await caches.delete(cacheName);
          }
        }

        // Clear Workbox's IndexedDB data if present
        if ('indexedDB' in window) {
          const workboxDBNames = [
            'workbox-expiration',
            'workbox-background-sync',
            'workbox-precache-v2'
          ];

          for (const dbName of workboxDBNames) {
            try {
              indexedDB.deleteDatabase(dbName);
              console.log('[StaleChunkCatcher] Deleted IndexedDB:', dbName);
            } catch (e) {
              // Ignore errors for non-existent databases
            }
          }
        }

        console.log('[StaleChunkCatcher] Workbox caches cleared');
      } catch (e) {
        console.error('[StaleChunkCatcher] Error clearing Workbox caches:', e);
      }
    }

    /**
     * Get retry data from storage
     */
    _getRetryData() {
      try {
        const data = sessionStorage.getItem(this.config.storageKey);
        if (data) {
          const parsed = JSON.parse(data);
          // Check if within retry window
          if (Date.now() - parsed.timestamp < this.config.retryWindowMs) {
            return parsed;
          }
        }
      } catch (e) {
        // Ignore storage errors
      }
      return { count: 0, timestamp: Date.now() };
    }

    /**
     * Increment retry count in storage
     */
    _incrementRetryCount() {
      try {
        const data = this._getRetryData();
        data.count += 1;
        data.timestamp = Date.now();
        sessionStorage.setItem(this.config.storageKey, JSON.stringify(data));
      } catch (e) {
        // Ignore storage errors
      }
    }

    /**
     * Clear retry count from storage
     */
    _clearRetryCount() {
      try {
        sessionStorage.removeItem(this.config.storageKey);
      } catch (e) {
        // Ignore storage errors
      }
    }

    /**
     * Check if we just recovered from a stale chunk error
     */
    _checkRecovery() {
      const data = this._getRetryData();
      if (data.count > 0 && Date.now() - data.timestamp < this.config.retryWindowMs) {
        // We're in a retry cycle, check if page loads successfully
        // If this code runs, the page loaded, so we recovered
        window.addEventListener('load', () => {
          setTimeout(() => {
            console.log('[StaleChunkCatcher] Page loaded successfully after recovery');
            this._clearRetryCount();

            if (typeof this.config.onRecovered === 'function') {
              this.config.onRecovered({ retryCount: data.count });
            }
          }, 1000);
        });
      }
    }

    /**
     * Perform a hard reload bypassing cache
     */
    _hardReload() {
      // Use location.reload(true) for older browsers, and cache-busting for modern ones
      if (window.location.reload) {
        // Modern approach: navigate with cache-busting param
        const url = new URL(window.location.href);
        url.searchParams.set('_scc_reload', Date.now());
        window.location.replace(url.toString());
      } else {
        // Fallback
        window.location.reload(true);
      }
    }

    /**
     * Manual reload triggered by user
     */
    async manualReload() {
      this._showRetryingUI(0, 'Refreshing...');
      this._clearRetryCount();

      await this._clearAll();
      await this._sleep(500);

      this._hardReload();
    }

    /**
     * Inject CSS styles for the overlay
     */
    _injectStyles() {
      if (document.getElementById('stale-chunk-catcher-styles')) {
        return;
      }

      const ui = this.config.ui;
      const styles = document.createElement('style');
      styles.id = 'stale-chunk-catcher-styles';
      styles.textContent = `
        .scc-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: ${ui.backgroundColor};
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: ${ui.zIndex};
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
          opacity: 0;
          transition: opacity 0.3s ease;
        }

        .scc-overlay.scc-visible {
          opacity: 1;
        }

        .scc-content {
          text-align: center;
          padding: 40px;
          max-width: 400px;
        }

        .scc-title {
          color: ${ui.textColor};
          font-size: 24px;
          font-weight: 600;
          margin: 0 0 16px 0;
        }

        .scc-message {
          color: ${ui.textColor};
          font-size: 16px;
          line-height: 1.5;
          margin: 0 0 24px 0;
          opacity: 0.85;
        }

        .scc-spinner {
          width: 48px;
          height: 48px;
          border: 3px solid rgba(255, 255, 255, 0.1);
          border-top-color: ${ui.retryingSpinnerColor};
          border-radius: 50%;
          animation: scc-spin 1s linear infinite;
          margin: 0 auto 24px;
        }

        @keyframes scc-spin {
          to { transform: rotate(360deg); }
        }

        .scc-retry-count {
          color: ${ui.textColor};
          font-size: 14px;
          opacity: 0.6;
          margin-top: 8px;
        }

        .scc-button {
          background: ${ui.buttonColor};
          color: ${ui.buttonTextColor};
          border: none;
          padding: 14px 32px;
          font-size: 16px;
          font-weight: 500;
          border-radius: 8px;
          cursor: pointer;
          transition: transform 0.15s ease, box-shadow 0.15s ease;
        }

        .scc-button:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        }

        .scc-button:active {
          transform: translateY(0);
        }

        .scc-icon-warning {
          width: 64px;
          height: 64px;
          margin: 0 auto 24px;
        }

        .scc-icon-warning svg {
          width: 100%;
          height: 100%;
        }
      `;
      document.head.appendChild(styles);
    }

    /**
     * Show the retrying UI overlay
     */
    _showRetryingUI(retryCount, customMessage) {
      if (!this.config.showUI) return;

      this._removeOverlay();

      const ui = this.config.ui;
      const overlay = document.createElement('div');
      overlay.className = 'scc-overlay';
      overlay.innerHTML = `
        <div class="scc-content">
          <div class="scc-spinner"></div>
          <h2 class="scc-title">${ui.retryingTitle}</h2>
          <p class="scc-message">${customMessage || ui.retryingMessage}</p>
          ${retryCount > 0 ? `<p class="scc-retry-count">Attempt ${retryCount} of ${this.config.maxRetries}</p>` : ''}
        </div>
      `;

      document.body.appendChild(overlay);
      this.overlayElement = overlay;

      // Trigger animation
      requestAnimationFrame(() => {
        overlay.classList.add('scc-visible');
      });
    }

    /**
     * Show the failed UI with manual reload button
     */
    _showFailedUI() {
      if (!this.config.showUI) return;

      this._removeOverlay();

      const ui = this.config.ui;
      const overlay = document.createElement('div');
      overlay.className = 'scc-overlay';
      overlay.innerHTML = `
        <div class="scc-content">
          <div class="scc-icon-warning">
            <svg viewBox="0 0 24 24" fill="none" stroke="${ui.textColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <h2 class="scc-title">${ui.failedTitle}</h2>
          <p class="scc-message">${ui.failedMessage}</p>
          <button class="scc-button" id="scc-reload-button">${ui.buttonText}</button>
        </div>
      `;

      document.body.appendChild(overlay);
      this.overlayElement = overlay;

      // Bind button click
      const button = overlay.querySelector('#scc-reload-button');
      button.addEventListener('click', () => this.manualReload());

      // Trigger animation
      requestAnimationFrame(() => {
        overlay.classList.add('scc-visible');
      });
    }

    /**
     * Remove the overlay
     */
    _removeOverlay() {
      if (this.overlayElement && this.overlayElement.parentNode) {
        this.overlayElement.parentNode.removeChild(this.overlayElement);
        this.overlayElement = null;
      }
    }

    /**
     * Sleep utility
     */
    _sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Static method for quick initialization
     */
    static init(options) {
      const instance = new StaleChunkCatcher(options);
      instance.init();
      return instance;
    }
  }

  return StaleChunkCatcher;
}));
