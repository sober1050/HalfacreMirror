import React from 'react';
import ReactDOM from 'react-dom/client';
import { App as AntApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import jaJP from 'antd/locale/ja_JP';
import 'dayjs/locale/zh-cn';
import 'dayjs/locale/ja';
import { useTranslation } from 'react-i18next';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './stores/session';
import { Application } from './App';
import { useDocumentLanguage } from './stores/preferences';
import { theme, cssVariables } from './styles/tokens';
import './locales';
import 'antd/dist/reset.css';
import './styles/base.css';
import './styles/antd-overrides.css';
for (const [name, value] of Object.entries(cssVariables))
  document.documentElement.style.setProperty(name, value);
function Root() {
  const { i18n } = useTranslation();
  useDocumentLanguage();
  return (
    <ConfigProvider
      locale={i18n.language === 'en-US' ? enUS : i18n.language === 'ja-JP' ? jaJP : zhCN}
      virtual={false}
      button={{ autoInsertSpace: false }}
      theme={theme}
    >
      <AntApp message={{ top: 24 }}>
        <BrowserRouter>
          <SessionProvider>
            <Application />
          </SessionProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  );
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
