const { app, BrowserWindow, shell } = require('electron');
const path = require('path');

const APP_URL =
  process.env.NOD_MIDP_URL ||
  'https://ais-pre-hialh247hbmjgaszzjcpb3-62660474388.europe-west3.run.app';

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: "Nicholas O'Dwyer | Information Delivery Plan (MIDP/TIDP)",
    icon: path.join(__dirname, '..', 'public', 'pwa-512x512.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow workspace sign-in inside Electron while opening external CDE links in system browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    const isAuthPopup = url.startsWith(new URL(APP_URL).origin);

    if (isAuthPopup) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
        },
      };
    }

    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.loadURL(APP_URL);
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
