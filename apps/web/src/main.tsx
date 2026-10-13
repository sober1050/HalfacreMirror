import React from 'react';
import ReactDOM from 'react-dom/client';
import { App, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './session';
import { Application } from './Application';
import 'antd/dist/reset.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      virtual={false}
      button={{ autoInsertSpace: false }}
      theme={{
        token: {
          motion: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          colorPrimary: '#111827',
          colorInfo: '#2563eb',
          colorSuccess: '#087f68',
          colorWarning: '#9b5707',
          colorError: '#c53643',
          colorErrorHover: '#b32c3a',
          colorErrorTextHover: '#b32c3a',
          colorLink: '#2563eb',
          colorLinkHover: '#1d4ed8',
          colorPrimaryBg: '#edf4ff',
          colorPrimaryBorder: '#b4ceef',
          colorInfoBg: '#edf4ff',
          colorInfoBorder: '#bdd5f5',
          colorSuccessBg: '#ecf9f2',
          colorSuccessBorder: '#bce4d1',
          colorWarningBg: '#fff8e7',
          colorWarningBorder: '#eed598',
          colorErrorBg: '#fff0f1',
          colorErrorBorder: '#f2bdc3',
          controlOutline: 'rgba(37, 99, 235, 0.18)',
          colorText: '#141820',
          colorTextSecondary: '#566174',
          colorTextTertiary: '#64748b',
          colorTextPlaceholder: '#68758a',
          colorBgLayout: '#f6f9fd',
          colorBgContainer: '#ffffff',
          colorBgElevated: 'rgba(255, 255, 255, 0.94)',
          colorBorder: '#ccd4df',
          colorBorderSecondary: '#e4eaf1',
          borderRadius: 12,
          controlHeight: 40,
          fontSize: 14,
          fontFamily:
            "'PingFang SC', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          boxShadow: '0 16px 48px rgba(23, 43, 77, 0.12)',
        },
        components: {
          Button: {
            primaryShadow: 'inset 0 1px 0 #ffffff24, 0 3px 8px #11182718',
            fontWeight: 500,
          },
          Menu: {
            itemBg: 'transparent',
            itemColor: '#475569',
            itemSelectedBg: '#151d2b',
            itemSelectedColor: '#ffffff',
            itemHoverBg: 'rgba(255, 255, 255, 0.75)',
            itemBorderRadius: 14,
            itemHeight: 46,
          },
          Table: {
            headerBg: '#f4f7fb',
            rowHoverBg: '#f2f7ff',
            cellPaddingBlock: 15,
          },
          Card: { paddingLG: 24, borderRadiusLG: 22 },
          Modal: { borderRadiusLG: 26 },
          Tag: { defaultBg: '#f1f5f9', defaultColor: '#475569' },
        },
      }}
    >
      <App message={{ top: 24 }}>
        <BrowserRouter>
          <SessionProvider>
            <Application />
          </SessionProvider>
        </BrowserRouter>
      </App>
    </ConfigProvider>
  </React.StrictMode>,
);
