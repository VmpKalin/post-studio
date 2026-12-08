import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts';
import './styles/app.css';
import { initI18n } from './i18n';
import { bootstrap } from './app/bootstrap';
import { App } from './app/App';

async function start() {
  await initI18n();
  await bootstrap();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
