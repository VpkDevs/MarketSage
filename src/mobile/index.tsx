import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceApp } from '../workspace/WorkspaceApp';

if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration is progressive; app works without it too.
    });
  });
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<WorkspaceApp />);
}
