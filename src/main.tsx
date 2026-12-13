import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';

import { App } from './app/App';
import './index.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('OptionsLab could not find its application root.');
}

createRoot(root).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
