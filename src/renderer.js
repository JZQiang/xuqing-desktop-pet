/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.canvas = document.getElementById('petCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = false;
    
    // 帧动画相关
    this.frames = {}; // 每个状态的Image对象数组
    this.frameCounts = {}; // 每个状态的帧数
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Resize canvas
    this._resizeCanvas();

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      // 默认值
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 预加载所有帧
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      console.log(`预加载 ${state}: ${count} 帧...`);
      this.frames[state] = [];
      
      const loadPromises = [];
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        
        const img = new Image();
        this.frames[state][i - 1] = img;
        
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => {
            console.warn(`Failed to load frame: ${state}/${frameNum}`);
            resolve();
          };
          img.src = src;
        }));
      }
      
      await Promise.all(loadPromises);
      console.log(`${state} 加载完成`);
    }
  }

  _resizeCanvas() {
    const size = this.config.windowSize;
    this.canvas.width = size.width;
    this.canvas.height = size.height;
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frames = this.frames[this.state];
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frames && frames.length > 0 && frames[this.currentFrame]) {
        // 绘制当前帧
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.ctx.drawImage(
          frames[this.currentFrame],
          0, 0, this.canvas.width, this.canvas.height
        );
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
    if (this.state === PetState.IDLE && this.config.behavior.loopIdle) return true;
    if (this.state === PetState.SLEEP && this.config.behavior.loopSleep) return true;
    return false;
  }

  _onAnimationEnded() {
    // Awake state plays once, then back to idle
    if (this.state === PetState.AWAKE) {
      this.setState(PetState.IDLE);
    } else {
      // 其他状态停在最后一帧
      this.currentFrame = this.frameCounts[this.state] - 1;
    }
  }

  _setupMouseInteraction() {
    const canvas = this.canvas;

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this._isDragging = true;
        this._dragStart = { x: e.clientX, y: e.clientY };
      }
      this.lastInteractionTime = Date.now();
    });

    canvas.addEventListener('mousemove', (e) => {
      if (this._isDragging && window.petAPI) {
        const dx = e.clientX - this._dragStart.x;
        const dy = e.clientY - this._dragStart.y;
        window.petAPI.dragWindow(dx, dy);
      }
    });

    canvas.addEventListener('mouseup', () => {
      this._isDragging = false;
    });

    canvas.addEventListener('mouseleave', () => {
      this._isDragging = false;
    });

    canvas.addEventListener('click', (e) => {
      if (this._isDragging) return;
      if (this.config.behavior.clickToAwake) {
        if (this.state === PetState.SLEEP) {
          this.setState(PetState.IDLE);
        } else {
          this.setState(PetState.AWAKE);
        }
      }
      this.lastInteractionTime = Date.now();
    });

    canvas.addEventListener('dblclick', () => {
      if (this.config.behavior.doubleClickToSleep) {
        if (this.state === PetState.SLEEP) {
          this.setState(PetState.IDLE);
        } else {
          this.setState(PetState.SLEEP);
        }
      }
    });

    canvas.style.cursor = 'grab';
    canvas.addEventListener('mousedown', () => {
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('mouseup', () => {
      canvas.style.cursor = 'grab';
    });
  }

  _setupContextMenu() {
    const menu = document.getElementById('contextMenu');
    const canvas = this.canvas;

    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      menu.style.left = e.clientX + 'px';
      menu.style.top = e.clientY + 'px';
      menu.style.display = 'block';
      this.lastInteractionTime = Date.now();
    });

    document.addEventListener('click', () => {
      menu.style.display = 'none';
    });

    // Menu actions
    document.getElementById('menuIdle').onclick = () => this.setState(PetState.IDLE);
    document.getElementById('menuAwake').onclick = () => this.setState(PetState.AWAKE);
    document.getElementById('menuSleep').onclick = () => this.setState(PetState.SLEEP);
    document.getElementById('menuSmall').onclick = () => this._resize(200, 355);
    document.getElementById('menuMedium').onclick = () => this._resize(300, 533);
    document.getElementById('menuLarge').onclick = () => this._resize(400, 710);
    document.getElementById('menuQuit').onclick = () => {
      if (window.petAPI) window.close();
    };
  }

  _resize(w, h) {
    this.config.windowSize = { width: w, height: h };
    this.canvas.width = w;
    this.canvas.height = h;
    if (window.petAPI) {
      window.petAPI.resizeWindow(w, h);
    }
  }

  _setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      switch(e.key.toLowerCase()) {
        case 'd':
          this.debugMode = !this.debugMode;
          this.debugEl.style.display = this.debugMode ? 'block' : 'none';
          if (!this.debugMode) this.debugEl.textContent = '';
          break;
        case '1':
          this.setState(PetState.IDLE);
          break;
        case '2':
          this.setState(PetState.AWAKE);
          break;
        case '3':
          this.setState(PetState.SLEEP);
          break;
        case 'r':
          this.currentFrame = 0;
          break;
      }
    });
  }

  _resetSleepTimer() {
    if (this.sleepTimer) clearTimeout(this.sleepTimer);
    
    const timeout = this.config.behavior.sleepTimeout * 1000;
    this.sleepTimer = setTimeout(() => {
      if (this.state !== PetState.SLEEP) {
        this.setState(PetState.SLEEP);
      }
    }, timeout);
  }

  _updateDebugInfo() {
    const now = Date.now();
    const idle = (now - this.lastInteractionTime) / 1000;
    const sleepIn = Math.max(0, this.config.behavior.sleepTimeout - idle);
    
    this.debugEl.textContent = 
      `State: ${this.state}\n` +
      `Frame: ${this.currentFrame}/${this.frameCounts[this.state] || 0}\n` +
      `Idle: ${idle.toFixed(1)}s\n` +
      `Sleep in: ${sleepIn.toFixed(1)}s\n` +
      `Size: ${this.canvas.width}x${this.canvas.height}\n` +
      `Mode: PNG Frame Sequence`;
  }
}

// Start
window.addEventListener('DOMContentLoaded', () => {
  window.pet = new DesktopPet();
});
/**
 * Desktop Pet Renderer
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLE/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    click/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height:/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('pet/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debug/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 //**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages =/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x:/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    ///**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    ///**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.A/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: {/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 100/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] ||/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloaded/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <=/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload =/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames()/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 1/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src =/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r =>/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState)/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    ///**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrent/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths ||/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame,/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.p/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now -/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode)/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = request/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
    if (this.state === PetState.IDLE && this.config.behavior.loopIdle) return/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
    if (this.state === PetState.IDLE && this.config.behavior.loopIdle) return true;
    if (this.state === PetState.SLEEP && this.config.behavior./**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
    if (this.state === PetState.IDLE && this.config.behavior.loopIdle) return true;
    if (this.state === PetState.SLEEP && this.config.behavior.loopSleep) return true;
    return false;
  }

  _onAnimationEnd/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
    if (this.state === PetState.IDLE && this.config.behavior.loopIdle) return true;
    if (this.state === PetState.SLEEP && this.config.behavior.loopSleep) return true;
    return false;
  }

  _onAnimationEnded() {
    if (this.state === PetState.AWAKE) {
      this.setState(PetState.IDLE);
    }/**
 * Desktop Pet Renderer
 * 使用 PNG 序列帧 + img 标签播放，100% 保证透明通道
 */

const PetState = {
  IDLE: 'idle',
  AWAKE: 'awake',
  SLEEP: 'sleep'
};

const DEFAULT_CONFIG = {
  behavior: {
    sleepTimeout: 60,
    clickToAwake: true,
    doubleClickToSleep: true,
    loopIdle: true,
    loopSleep: true
  },
  windowSize: {
    width: 300,
    height: 533
  }
};

class DesktopPet {
  constructor() {
    this.petImg = document.getElementById('petImg');
    this.debugEl = document.getElementById('debugInfo');
    
    this.state = null;
    this.config = null;
    this.lastInteractionTime = Date.now();
    this.sleepTimer = null;
    this.debugMode = true; // 调试模式
    
    // 帧动画相关
    this.framePaths = {}; // 每个状态的帧路径数组
    this.frameCounts = {};
    this.currentFrame = 0;
    this.fps = 24;
    this.lastFrameTime = 0;
    this.frameInterval = 1000 / this.fps;
    this.animationId = null;
    this.preloadedImages = {}; // 预加载的Image对象
    
    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    
    this._init();
  }

  async _init() {
    // 显示调试信息
    if (this.debugEl) {
      this.debugEl.style.display = 'block';
      this.debugEl.textContent = '初始化中...\n加载配置...';
    }

    // Load config from preload
    if (window.petAPI && window.petAPI.config) {
      this.config = { ...DEFAULT_CONFIG, ...window.petAPI.config };
    } else {
      this.config = DEFAULT_CONFIG;
    }

    // Setup interactions
    this._setupMouseInteraction();
    this._setupContextMenu();
    this._setupKeyboardShortcuts();

    // Load frames
    if (this.debugEl) {
      this.debugEl.textContent = '初始化中...\n加载帧序列...';
    }
    await this._loadAllFrames();

    // Listen for force-state from tray
    if (window.petAPI) {
      window.petAPI.onForceState((state) => {
        this.setState(state);
      });
    }

    // Start with idle
    this.setState(PetState.IDLE);

    // Start render loop
    this._renderLoop();

    // Start sleep timer
    this._resetSleepTimer();

    if (this.debugEl) {
      this.debugEl.textContent = '初始化完成！\n状态: idle';
    }
    console.log('Desktop pet initialized (PNG frame sequence mode)');
  }

  async _loadAllFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    
    // 获取帧数配置
    let frameConfig;
    if (window.petAPI && window.petAPI.frameConfig) {
      frameConfig = window.petAPI.frameConfig;
    } else {
      frameConfig = { fps: 24, frames: { idle: 241, awake: 241, sleep: 241 } };
    }
    
    this.fps = frameConfig.fps || 24;
    this.frameInterval = 1000 / this.fps;
    this.frameCounts = frameConfig.frames || {};
    
    console.log('Frame config:', frameConfig);
    
    // 生成帧路径
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      this.framePaths[state] = [];
      this.preloadedImages[state] = [];
      
      for (let i = 1; i <= count; i++) {
        const frameNum = String(i).padStart(4, '0');
        let src;
        if (window.petAPI && window.petAPI.getFramePath) {
          src = window.petAPI.getFramePath(state, frameNum);
        } else {
          src = `../assets/frames/${state}/frame_${frameNum}.png`;
        }
        this.framePaths[state].push(src);
      }
      
      // 预加载前10帧，确保能显示
      console.log(`预加载 ${state} 前10帧...`);
      const loadPromises = [];
      for (let i = 0; i < Math.min(10, count); i++) {
        const img = new Image();
        this.preloadedImages[state][i] = img;
        loadPromises.push(new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = (e) => {
            console.warn(`Failed to load frame: ${state}/${i+1}`, e);
            resolve();
          };
          img.src = this.framePaths[state][i];
        }));
      }
      await Promise.all(loadPromises);
      console.log(`${state} 前10帧加载完成`);
    }
    
    // 后台继续加载剩余帧
    this._preloadRemainingFrames();
  }

  async _preloadRemainingFrames() {
    const states = [PetState.IDLE, PetState.AWAKE, PetState.SLEEP];
    for (const state of states) {
      const count = this.frameCounts[state] || 241;
      for (let i = 10; i < count; i++) {
        if (!this.preloadedImages[state][i]) {
          const img = new Image();
          this.preloadedImages[state][i] = img;
          img.src = this.framePaths[state][i];
          // 每加载30帧休息一下
          if (i % 30 === 0) {
            await new Promise(r => setTimeout(r, 10));
          }
        }
      }
    }
    console.log('所有帧预加载完成');
  }

  setState(newState) {
    if (this.state === newState) return;

    console.log(`State: ${this.state} -> ${newState}`);
    this.state = newState;
    this.currentFrame = 0;
    this.lastFrameTime = performance.now();
    this.lastInteractionTime = Date.now();
    
    // 立即显示第一帧
    this._showCurrentFrame();
  }

  _showCurrentFrame() {
    const paths = this.framePaths[this.state];
    if (!paths || paths.length === 0) return;
    
    const frameIndex = Math.min(this.currentFrame, paths.length - 1);
    const src = paths[frameIndex];
    
    if (this.petImg) {
      this.petImg.src = src;
    }
  }

  _renderLoop() {
    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    
    if (elapsed >= this.frameInterval) {
      this.lastFrameTime = now - (elapsed % this.frameInterval);
      
      const frameCount = this.frameCounts[this.state] || 0;
      
      if (frameCount > 0) {
        this._showCurrentFrame();
        
        // 下一帧
        this.currentFrame++;
        
        // 循环或结束处理
        if (this.currentFrame >= frameCount) {
          if (this._shouldLoop()) {
            this.currentFrame = 0;
          } else {
            this._onAnimationEnded();
          }
        }
      }
    }

    if (this.debugMode) {
      this._updateDebugInfo();
    }

    this.animationId = requestAnimationFrame(() => this._renderLoop());
  }

  _shouldLoop() {
    if (this.state === PetState.IDLE && this.config.behavior.loopIdle) return true;
    if (this.state === PetState.SLEEP && this.config.behavior.loopSleep) return true;
    return false;
  }

  _onAnimationEnded() {
    if (this.state === PetState.AWAKE) {
      this.setState(PetState.IDLE);
    } else {
      this.currentFrame = this.frameCounts[this.state] - 1;
    }
  }

  _setupMouseInteraction