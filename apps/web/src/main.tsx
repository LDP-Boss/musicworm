import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import './styles/themes.css';
import './styles/app.css';
import App from './App';

// Recover safely from stale JS/CSS chunk hashes after a new deployment (single controlled reload).
// Never clears localStorage or IndexedDB.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const guardKey = 'opplayer_preload_reload_at';
  try {
    const lastReload = Number(sessionStorage.getItem(guardKey) || 0);
    if (Date.now() - lastReload < 15_000) return;
    sessionStorage.setItem(guardKey, String(Date.now()));
  } catch {
    // proceed safely
  }
  window.location.reload();
});

const isNativeApp = (() => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
})();

// Never register Service Worker inside Capacitor native APK builds so bundled assets stay fresh.
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNativeApp) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const notifyWaiting = (worker: ServiceWorker | null) => {
          if (!worker) return;
          window.dispatchEvent(new CustomEvent('opplayer:update-available', { detail: worker }));
        };

        if (reg.waiting && navigator.serviceWorker.controller) {
          notifyWaiting(reg.waiting);
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(installing);
            }
          });
        });
      })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
