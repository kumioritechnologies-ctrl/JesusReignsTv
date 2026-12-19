import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { reloadOnceForChunkError } from './app/chunkReload';
import './styles/index.css';

// Vite fires this when a preloaded chunk or stylesheet fails (typically a tab left open across a deploy).
// Reload once to pick up the new build; if that already happened, let the router's error screen show.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForChunkError()) event.preventDefault();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
