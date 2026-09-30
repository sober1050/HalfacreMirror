import React from 'react';
import ReactDOM from 'react-dom/client';
import { Toast } from '@heroui/react';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './session';
import { Application } from './Application';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Toast.Provider placement="top" />
    <BrowserRouter>
      <SessionProvider>
        <Application />
      </SessionProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
