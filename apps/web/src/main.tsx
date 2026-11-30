import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { bus } from './state/store';
import './styles.css';

if (!globalThis.crossOriginIsolated) console.info('[phosphor] not cross-origin isolated: audio uses the message fallback, WASM runs single-threaded');

// Global undo/redo shortcuts (Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z), skipped while typing.
window.addEventListener('keydown', (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) bus.redo();
    else bus.undo();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
