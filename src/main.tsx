import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __deferredPwaPrompt?: Event | null;
  }
}

if (typeof window !== 'undefined') {
  window.__deferredPwaPrompt = window.__deferredPwaPrompt ?? null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    window.__deferredPwaPrompt = event;
  });
}

registerSW({
  immediate: true,
  onNeedRefresh() {
    // A new build is ready. Reloading the moment it lands is what pulled people
    // out of a section they had just opened, so wait for a moment when the page
    // is not in use: hidden in the background, or untouched for two minutes.
    if (typeof document === 'undefined') return;
    let applied = false;
    const apply = () => {
      if (applied) return;
      applied = true;
      window.location.reload();
    };
    let idleTimer = 0;
    const cleanup = () => {
      window.clearTimeout(idleTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach((name) =>
        document.removeEventListener(name, onActivity, true)
      );
    };
    const schedule = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        cleanup();
        apply();
      }, 120000);
    };
    const onActivity = () => schedule();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        cleanup();
        apply();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach((name) =>
      document.addEventListener(name, onActivity, true)
    );
    schedule();
  },
  onRegisteredSW(_swUrl, registration) {

    if (!registration || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void registration.update().catch(() => {});
      }
    });
  },
});

createRoot(document.getElementById('root')!).render(<App />);
