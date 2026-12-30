import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initTheme } from '@karaoke/ui';
import { App } from './App';

initTheme();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
