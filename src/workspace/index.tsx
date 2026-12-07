import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceApp } from './WorkspaceApp';
import { ErrorBoundary } from '../popup/components/ErrorBoundary';

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <WorkspaceApp />
      </ErrorBoundary>
    </React.StrictMode>
  );
}
