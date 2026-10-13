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
          colorPrimary: '#202124',
          colorInfo: '#202124',
          colorSuccess: '#52525b',
          colorWarning: '#73737c',
          colorError: '#565660',
          colorPrimaryBg: '#f0f0f3',
          colorPrimaryBorder: '#d7d7de',
          colorInfoBg: '#f3f3f5',
          colorInfoBorder: '#dedee3',
          colorSuccessBg: '#f3f3f5',
          colorSuccessBorder: '#dedee3',
          colorWarningBg: '#f3f3f5',
          colorWarningBorder: '#dedee3',
          colorErrorBg: '#f1f1f4',
          colorErrorBorder: '#c9c9d2',
          controlOutline: 'rgba(35, 35, 45, 0.1)',
          colorText: '#232326',
          colorTextSecondary: '#727278',
          colorBgLayout: '#f2f2f3',
          colorBgContainer: 'rgba(255, 255, 255, 0.78)',
          colorBgElevated: 'rgba(255, 255, 255, 0.96)',
          colorBorder: '#dedee1',
          colorBorderSecondary: '#e9e9ec',
          borderRadius: 10,
          controlHeight: 38,
          fontSize: 13,
          fontFamily:
            "'PingFang SC', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          boxShadow: '0 12px 40px rgba(20, 20, 25, 0.08)',
        },
        components: {
          Button: { primaryShadow: '0 3px 9px rgba(0, 0, 0, 0.08)', fontWeight: 500 },
          Menu: {
            itemBg: 'transparent',
            itemColor: '#6a6a70',
            itemSelectedBg: '#242426',
            itemSelectedColor: '#ffffff',
            itemHoverBg: 'rgba(0, 0, 0, 0.04)',
            itemBorderRadius: 10,
            itemHeight: 44,
          },
          Table: {
            headerBg: 'rgba(245, 245, 246, 0.92)',
            rowHoverBg: 'rgba(245, 245, 246, 0.85)',
            cellPaddingBlock: 15,
          },
          Card: { paddingLG: 24, borderRadiusLG: 16 },
          Modal: { borderRadiusLG: 20 },
          Tag: { defaultBg: 'rgba(0, 0, 0, 0.035)', defaultColor: '#626268' },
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
