import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppProvider } from './store/app.tsx';
import { ProveedorConfirmacion } from './components/ui/confirmar.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <ProveedorConfirmacion>
        <App />
      </ProveedorConfirmacion>
    </AppProvider>
  </StrictMode>,
);

// Service worker: cachea el armazón para que la app abra al instante y siga
// abriendo sin señal. Solo en producción, para no pelear con el hot reload.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Sin service worker la app funciona igual, solo que sin modo offline.
    });
  });
}
