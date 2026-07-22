const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

// Disable sandbox for environments where it's not supported
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

// Load config
const configPath = path.join(__dirname, '..', 'config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

let mainWindow = null;
let tray = null;
let isQuiting = false;

function createWindow() {
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
  const winW = config.windowSize.width;
  const winH = config.windowSize.height;
  const margin = config.startup.marginFromEdge;

  // Default position: bottom-right corner
  const x = config.startup.x !== null ? config.startup.x : screenWidth - winW - margin;
  const y = config.startup.y !== null ? config.startup.y : screenHeight - winH - margin;

  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x: x,
    y: y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Set always-on-top level for macOS
  if (process.platform === 'darwin') {
    mainWindow.setAlwaysOnTop(true, 'floating');
    // setVisibleOnAllWorkspaces allows pet to show on all desktops
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Prevent closing - minimize to tray instead
  mainWindow.on('close', (event) => {
    if (!isQuiting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // Keep window above others
  mainWindow.on('blur', () => {
    mainWindow.setAlwaysOnTop(true, 'floating');
  });

  mainWindow.on('minimize', (event) => {
    event.preventDefault();
    mainWindow.hide();
  });
}

function createTray() {
  // Create a simple tray icon (1x1 transparent pixel as placeholder)
  const iconSize = 16;
  const trayIcon = nativeImage.createEmpty();

  tray = new Tray(trayIcon);
  tray.setTitle('🐉'); // Use emoji as tray title on macOS

  const contextMenu = Menu.buildFromTemplate([
    { label: config.petName, enabled: false },
    { type: 'separator' },
    {
      label: '显示桌宠',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    {
      label: '隐藏桌宠',
      click: () => {
        mainWindow.hide();
      }
    },
    { type: 'separator' },
    {
      label: '待机状态',
      click: () => {
        mainWindow.show();
        mainWindow.webContents.send('force-state', 'idle');
      }
    },
    {
      label: '唤醒状态',
      click: () => {
        mainWindow.show();
        mainWindow.webContents.send('force-state', 'awake');
      }
    },
    {
      label: '睡眠状态',
      click: () => {
        mainWindow.show();
        mainWindow.webContents.send('force-state', 'sleep');
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuiting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
  tray.setToolTip(config.petName);

  tray.on('click', () => {
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// IPC: Window dragging
ipcMain.on('window-drag', (event, dx, dy) => {
  if (mainWindow) {
    const [x, y] = mainWindow.getPosition();
    mainWindow.setPosition(x + dx, y + dy);
  }
});

// IPC: Get window position for drag start
ipcMain.handle('get-window-pos', () => {
  if (mainWindow) {
    return mainWindow.getPosition();
  }
  return [0, 0];
});

// IPC: Set window size
ipcMain.on('resize-window', (event, width, height) => {
  if (mainWindow) {
    mainWindow.setSize(width, height);
  }
});

// IPC: Toggle always on top
ipcMain.on('toggle-always-on-top', (event, enabled) => {
  if (mainWindow) {
    mainWindow.setAlwaysOnTop(enabled, 'floating');
  }
});

app.whenReady().then(() => {
  createWindow();
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else {
      mainWindow.show();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuiting = true;
});
