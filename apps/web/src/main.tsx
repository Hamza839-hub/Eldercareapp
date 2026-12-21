import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AppProvider } from './state/AppProvider';
import './styles.css';
import './styles.mobile.css';
import './theme.css';
import './designs.css';
import { applyDesign } from './lib/design';
import { applyTheme, watchSystemTheme } from './lib/theme';

// Look first, then mode: until a mode is chosen it follows the look.
applyDesign();
applyTheme();
watchSystemTheme();

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root is missing');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <App />
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
);
