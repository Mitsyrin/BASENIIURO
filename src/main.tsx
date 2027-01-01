import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initLocalStore } from '@/lib/db';
import '@/styles/global.css';

// Данные должны попасть в кэш до первого рендера: приложение хранит импортированные
// из .udb данные в IndexedDB.
void initLocalStore().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
