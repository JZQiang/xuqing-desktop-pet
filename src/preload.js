const { contextBridge, ipcRenderer } = require('electron');
const path = require('path');
const fs = require('fs');

const isPackaged = __dirname.includes('app.asar');
const basePath = isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked')
  : path.join(__dirname, '..');

let configData = {};
let frameConfig = {};
let frameBasePath = '';

try {
  // Load config.json
  const configPath = isPackaged
    ? path.join(process.resourcesPath, 'app.asar', 'config.json')
    : path.join(__dirname, '..', 'config.json');
  configData = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

  // Load frame config
  const framesDir = path.join(basePath, 'assets', 'frames');
  frameBasePath = framesDir;
  
  const frameConfigPath = path.join(framesDir, 'config.json');
  if (fs.existsSync(frameConfigPath)) {
    frameConfig = JSON.parse(fs.readFileSync(frameConfigPath, 'utf-8'));
  } else {
    // 默认配置
    frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
  }
} catch (e) {
  console.error('[preload] Failed to resolve paths:', e);
}

contextBridge.exposeInMainWorld('petAPI', {
  dragWindow: (dx, dy) => ipcRenderer.send('window-drag', dx, dy),
  getWindowPos: () => ipcRenderer.invoke('get-window-pos'),
  resizeWindow: (w, h) => ipcRenderer.send('resize-window', w, h),
  toggleAlwaysOnTop: (enabled) => ipcRenderer.send('toggle-always-on-top', enabled),
  onForceState: (callback) => ipcRenderer.on('force-state', (_, state) => callback(state)),
  // PNG 序列帧配置
  frameConfig: frameConfig,
  getFramePath: (state, frameNum) => {
    return 'file://' + path.join(frameBasePath, state, `frame_${frameNum}.png`);
  },
  config: configData
});
