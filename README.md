# 🎣 Stale Chunk Catcher

A lightweight vanilla JavaScript library that gracefully handles stale chunk errors caused by non-incremental builds. When your server replaces bundle files and users try to load chunks that no longer exist, this library catches those errors, clears caches, and automatically retries — or prompts users for manual intervention.

## The Problem

Modern web applications use code splitting and lazy loading for better performance. However, when you deploy a new build that completely replaces the old bundles (non-incremental deployment), users who have the old page open can encounter errors when navigating:

```
# Chrome/Edge
Unexpected token '<'
Uncaught ReferenceError: __webpack_require__ is not defined

# Firefox
expected expression, got '<'
ReferenceError: bundle_xxx is not defined

# Safari
Can't find variable: __webpack_require__
ReferenceError: Can't find variable: bundle_xxx
```

This happens because:
1. User visits Page A (with old bundle references)
2. Developer deploys new build, replacing all bundles
3. User clicks link to Page B (lazy loaded)
4. Browser tries to fetch the old chunk that no longer exists
5. Server returns 404 (often as HTML), causing parse errors

## Installation

### NPM
```bash
npm install stale-chunk-catcher
```

### CDN
```html
<script src="https://unpkg.com/stale-chunk-catcher/dist/stale-chunk-catcher.min.js"></script>
```

### Direct Download
Download `stale-chunk-catcher.js` from the `src` folder and include it in your project.

## Quick Start

```javascript
// Basic initialization - catches errors and handles recovery automatically
const catcher = StaleChunkCatcher.init();
```

## Configuration

```javascript
const catcher = StaleChunkCatcher.init({
  // Retry Settings
  maxRetries: 3,              // Number of automatic retry attempts
  retryDelay: 1000,           // Initial delay before retry (ms)
  retryDelayMultiplier: 1.5,  // Multiplier for exponential backoff
  retryWindowMs: 30000,       // Time window to track retries

  // Features
  showUI: true,               // Show overlay UI during retry/failure
  clearServiceWorker: true,   // Unregister service workers on error
  clearCaches: true,          // Clear Cache API caches
  clearWorkbox: true,         // Clear Workbox-specific caches

  // Origin Filtering
  allowedOrigins: null,       // null = same origin only
                              // ['https://cdn.example.com'] = specific origins
                              // ['*'] = all origins (not recommended)

  // Storage
  storageKey: 'stale_chunk_catcher_retries',

  // Callbacks
  onError: ({ message, filename, retryCount }) => {
    // Called when a stale chunk error is detected
    console.log('Stale chunk error:', message);
    analytics.track('stale_chunk_error', { message, filename });
  },

  onRetry: ({ message, filename, retryCount }) => {
    // Called before each retry attempt
    console.log(`Retry attempt ${retryCount}`);
  },

  onMaxRetriesReached: ({ message, filename, retryCount }) => {
    // Called when all automatic retries have failed
    console.log('Manual intervention required');
  },

  onRecovered: ({ retryCount }) => {
    // Called when page successfully loads after recovery
    console.log(`Recovered after ${retryCount} attempts`);
  },

  // UI Customization
  ui: {
    retryingTitle: 'Updating Application',
    retryingMessage: 'A new version is available. Please wait while we refresh...',
    failedTitle: 'Update Required',
    failedMessage: 'We couldn\'t automatically update. Please click below to refresh.',
    buttonText: 'Refresh Now',
    retryingSpinnerColor: '#3b82f6',
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    textColor: '#ffffff',
    buttonColor: '#3b82f6',
    buttonTextColor: '#ffffff',
    zIndex: 999999,
  }
});
```

## How It Works

### 1. Error Detection
The library listens for `error` and `unhandledrejection` events and matches them against known stale chunk error patterns:

- `Unexpected token '<'` — HTML returned instead of JS
- `expected expression, got '<'` — Firefox variant
- `Can't find variable:` — Safari reference errors
- `Loading chunk X failed` — Webpack chunk errors
- `Failed to fetch dynamically imported module` — Vite/ESM errors
- And more...

### 2. Origin Filtering
To avoid catching third-party script errors, the library checks if the error originated from your bundle:

```javascript
// Only catch errors from same origin (default)
StaleChunkCatcher.init({ allowedOrigins: null });

// Also catch errors from your CDN
StaleChunkCatcher.init({
  allowedOrigins: [
    window.location.origin,
    'https://cdn.myapp.com'
  ]
});
```

### 3. Cache Clearing
When an error is detected, the library:

1. **Unregisters Service Workers** — Prevents serving stale cached responses
2. **Clears Cache API** — Removes all cached assets
3. **Clears Workbox Caches** — Specifically targets Workbox precache and runtime caches
4. **Clears Workbox IndexedDB** — Removes Workbox expiration and sync data

### 4. Retry Logic
The library uses exponential backoff:

```
Attempt 1: 1000ms delay
Attempt 2: 1500ms delay (1000 × 1.5)
Attempt 3: 2250ms delay (1500 × 1.5)
```

### 5. Hard Reload
After clearing caches, performs a cache-busting reload:

```javascript
// Adds timestamp to bypass any remaining caches
window.location.replace('https://app.com/page?_scc_reload=1674567890123')
```

### 6. Manual Intervention
If automatic retries fail, shows a UI asking the user to manually trigger a refresh.

## API

### Static Methods

```javascript
// Quick initialization
const catcher = StaleChunkCatcher.init(options);
```

### Instance Methods

```javascript
const catcher = new StaleChunkCatcher(options);

// Start listening for errors
catcher.init();

// Stop listening and clean up
catcher.destroy();

// Trigger manual reload with cache clearing
await catcher.manualReload();
```

## Framework Integration

### React

```jsx
// src/index.js or src/main.jsx
import StaleChunkCatcher from 'stale-chunk-catcher';

// Initialize before React mounts
StaleChunkCatcher.init({
  onRecovered: () => {
    // Optionally show a toast notification
    toast.success('Application updated successfully!');
  }
});

// Then render your app
ReactDOM.render(<App />, document.getElementById('root'));
```

### Vue

```javascript
// src/main.js
import StaleChunkCatcher from 'stale-chunk-catcher';

StaleChunkCatcher.init();

// Then create your app
createApp(App).mount('#app');
```

### Angular

```typescript
// src/main.ts
import StaleChunkCatcher from 'stale-chunk-catcher';

StaleChunkCatcher.init();

// Then bootstrap Angular
platformBrowserDynamic().bootstrapModule(AppModule);
```

### Plain HTML

```html
<!DOCTYPE html>
<html>
<head>
  <script src="stale-chunk-catcher.min.js"></script>
  <script>
    // Initialize as early as possible
    StaleChunkCatcher.init();
  </script>
</head>
<body>
  <!-- Your app -->
</body>
</html>
```

## Customizing the UI

### Using CSS

The library injects styles dynamically, but you can override them:

```css
/* Override retry overlay */
.scc-overlay {
  background: linear-gradient(135deg, #1a1a2e, #16213e) !important;
}

.scc-title {
  font-family: 'Your Font', sans-serif !important;
}

.scc-button {
  background: #10b981 !important;
  border-radius: 9999px !important;
}
```

### Using JavaScript Options

```javascript
StaleChunkCatcher.init({
  ui: {
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    textColor: '#f8fafc',
    buttonColor: '#10b981',
    retryingSpinnerColor: '#10b981',
    retryingTitle: '🔄 Refreshing...',
    retryingMessage: 'Hang tight! We\'re loading the latest version.',
    failedTitle: '⚠️ Oops!',
    failedMessage: 'Something went wrong. Click below to try again.',
    buttonText: 'Try Again',
  }
});
```

### Disable UI Completely

```javascript
StaleChunkCatcher.init({
  showUI: false,
  onError: ({ message }) => {
    // Handle with your own UI
    showCustomModal('Application needs to refresh');
  },
  onMaxRetriesReached: () => {
    showCustomModal('Please refresh the page manually');
  }
});
```

## Best Practices

### 1. Initialize Early
Load the library as early as possible, before your main bundle:

```html
<script src="stale-chunk-catcher.min.js"></script>
<script src="your-app.bundle.js"></script>
```

### 2. Track Errors
Use the callbacks to track stale chunk errors in your analytics:

```javascript
StaleChunkCatcher.init({
  onError: ({ message, filename }) => {
    analytics.track('stale_chunk_error', {
      message,
      filename,
      url: window.location.href,
      userAgent: navigator.userAgent
    });
  }
});
```

### 3. Consider Your CDN
If you serve assets from a CDN, include it in allowed origins:

```javascript
StaleChunkCatcher.init({
  allowedOrigins: [
    window.location.origin,
    'https://cdn.yourapp.com',
    'https://assets.yourapp.com'
  ]
});
```

### 4. Test Your Deployment
Simulate the scenario:
1. Open your app
2. Deploy a new build with different chunk hashes
3. Navigate to a lazy-loaded route
4. Verify the library handles it correctly

## Browser Support

- Chrome 60+
- Firefox 55+
- Safari 11+
- Edge 79+

The library uses:
- `async/await`
- `Promise.allSettled`
- Cache API
- Service Worker API
- `sessionStorage`

## TypeScript

Type definitions are included:

```typescript
import StaleChunkCatcher, { StaleChunkCatcherOptions } from 'stale-chunk-catcher';

const options: StaleChunkCatcherOptions = {
  maxRetries: 3,
  onError: ({ message }) => console.log(message)
};

const catcher = StaleChunkCatcher.init(options);
```

## License

MIT © 2024

## Contributing

Contributions are welcome! Please open an issue or submit a PR.
