const { app, BrowserWindow, shell, protocol, net, ipcMain } = require('electron');
const memoryService = require('./memoryService');
const path = require('path');
const url = require('url');

const isDev = process.env.NODE_ENV === 'development';

// Register custom scheme privilege before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: '#090d16',
    title: 'Football Manager 2024 · Tactical Builder & Squad Analyzer',
    icon: path.join(__dirname, '../public/next.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  });

  // Sleek native look: hide default menu bar
  mainWindow.setMenuBarVisibility(false);

  // External links opened in user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      shell.openExternal(targetUrl);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  const startRoute = process.env.FM_START_ROUTE || '';
  if (isDev) {
    mainWindow.loadURL(`http://localhost:3000${startRoute}`);
  } else {
    const entryFile = startRoute ? (startRoute.startsWith('/') ? startRoute.slice(1) : startRoute) + '.html' : 'index.html';
    mainWindow.loadURL(`app://localhost/${entryFile}`);
  }
}

app.whenReady().then(() => {
  const fs = require('fs');

  // Start clean: user must click Sync first to populate the temporary database
  memoryService.cleanupTempDatabase();
  protocol.handle('app', async (request) => {
    const parsedUrl = new URL(request.url);
    let requestedPath = decodeURIComponent(parsedUrl.pathname);

    if (requestedPath === '/' || requestedPath === '') {
      requestedPath = '/index.html';
    }

    let filePath = path.join(__dirname, '../out', requestedPath);

    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      if (stat.isDirectory()) {
        if (fs.existsSync(filePath + '.html')) {
          filePath = filePath + '.html';
        } else if (fs.existsSync(path.join(filePath, 'index.html'))) {
          filePath = path.join(filePath, 'index.html');
        }
      }
    } else if (fs.existsSync(filePath + '.html')) {
      filePath = filePath + '.html';
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      return new Response('Not Found', { status: 404 });
    }

    try {
      return await net.fetch(url.pathToFileURL(filePath).toString());
    } catch (err) {
      return new Response('Internal Error', { status: 500 });
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Register FM24 Live Memory IPC Handlers
ipcMain.handle('fm:check-status', () => memoryService.checkFmStatus());
ipcMain.handle('fm:sync-squad', (_event, options) => memoryService.syncLiveSquad(options));
ipcMain.handle('fm:sync-tactic', () => memoryService.syncLiveTactic());
ipcMain.handle('fm:scout-targets', (_event, query) => memoryService.scoutGlobalTargets(query));
ipcMain.handle('fm:get-all-database-players', (_event, query) => memoryService.getAllDatabasePlayers(query));
ipcMain.handle('fm:start-streaming-sync', async (event, options) => {
  return memoryService.startStreamingSync((progress) => {
    event.sender.send('fm:sync-progress', progress);
  }, options);
});

app.on('before-quit', () => {
  memoryService.cleanupTempDatabase();
});

app.on('will-quit', () => {
  memoryService.cleanupTempDatabase();
});

process.on('exit', () => {
  memoryService.cleanupTempDatabase();
});

app.on('window-all-closed', () => {
  memoryService.cleanupTempDatabase();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
