import { registerRootComponent } from 'expo';
import { getRandomValues } from 'expo-crypto';

// Hermes has no Web Crypto. Client-generated UUIDs are the sync layer's identity/idempotency
// keys, so give uuid() a cryptographically secure source instead of its Math.random fallback.
const g = globalThis as any;
if (typeof g.crypto?.getRandomValues !== 'function') {
  g.crypto = { ...(g.crypto ?? {}), getRandomValues };
}

// Background task definitions must be registered at module scope, before the app renders.
import './src/services/backgroundSync';
import App from './App';

registerRootComponent(App);
