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
