/**
 * WebGL Chroma Key Engine
 * 实时视频色键抠像，将深色背景变为透明
 */
class ChromaKeyEngine {
  constructor(canvas, videoElement) {
    this.canvas = canvas;
    this.video = videoElement;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.params = {
      keyColor: [0.05, 0.03, 0.08],
      satThreshold: 0.12,
      satSmoothness: 0.08,
      lumHigh: 0.25,
      lumLow: 0.04,
      edgeSoftness: 0.03,
      spillSuppression: 0.2,
      enabled: true
    };
    this.initialized = false;
    this.use2D = false;
    this.ctx2d = null;
  }

  setParams(params) {
    Object.assign(this.params, params);
  }

  init() {
    const gl = this.canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: false
    }) || this.canvas.getContext('webgl', {
      premultipliedAlpha: false,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: false
    });

    if (!gl) {
      console.warn('WebGL not supported, falling back to Canvas 2D');
      return this._init2D();
    }
    this.gl = gl;

    // Vertex shader
    const vsSource = `
      attribute vec2 a_position;
      attribute vec2 a_texCoord;
      varying vec2 v_texCoord;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_texCoord = a_texCoord;
      }
    `;

    // Fragment shader - HSL-based chroma key with layered masking
    // Strategy: background is dark + low-saturation; foreground has either
    // high saturation (glow effects) or bright highlights (skin, gold, core)
    // or detail in mid-tones (armor textures)
    const fsSource = `
      precision mediump float;
      uniform sampler2D u_texture;
      uniform vec3 u_keyColor;
      uniform float u_satThreshold;
      uniform float u_satSmoothness;
      uniform float u_lumHigh;
      uniform float u_lumLow;
      uniform float u_edgeSoftness;
      uniform float u_spillSuppression;
      uniform float u_enabled;
      varying vec2 v_texCoord;

      float rgb2lum(vec3 c) {
        return dot(c, vec3(0.299, 0.587, 0.114));
      }

      float rgb2sat(vec3 c) {
        float maxC = max(max(c.r, c.g), c.b);
        float minC = min(min(c.r, c.g), c.b);
        float l = (maxC + minC) * 0.5;
        if (maxC == minC) return 0.0;
        float d = maxC - minC;
        return l > 0.5 ? d / (2.0 - maxC - minC) : d / (maxC + minC);
      }

      void main() {
        vec4 color = texture2D(u_texture, v_texCoord);

        if (u_enabled < 0.5) {
          gl_FragColor = color;
          return;
        }

        float lum = rgb2lum(color.rgb);
        float sat = rgb2sat(color.rgb);

        // === Layer 1: High saturation → definitely foreground (glow effects) ===
        // Blue/purple energy ribbons have high saturation even if not super bright
        float satMask = smoothstep(u_satThreshold, u_satThreshold + u_satSmoothness, sat);

        // === Layer 2: High brightness → definitely foreground (skin, gold, core glow) ===
        float lumHighMask = smoothstep(u_lumHigh - 0.05, u_lumHigh, lum);

        // === Layer 3: Mid/low brightness with saturation → foreground (armor, hair) ===
        // Dark areas that still have color are not background
        float darkSatMask = sat * smoothstep(0.0, 0.03, sat);
        // Weight more heavily in mid-luminance range (armor details)
        float midLumFactor = smoothstep(0.02, 0.08, lum) * (1.0 - smoothstep(0.3, 0.5, lum));
        float detailMask = darkSatMask * (0.5 + midLumFactor);
        detailMask = clamp(detailMask * 2.5, 0.0, 1.0);

        // === Layer 4: Background = dark AND low saturation ===
        // Only pixels that are both very dark AND very gray are background
        float bgLum = 1.0 - smoothstep(u_lumLow, u_lumLow + u_edgeSoftness, lum);
        float bgSat = 1.0 - smoothstep(u_satThreshold * 0.4, u_satThreshold * 0.6, sat);
        float bgMask = bgLum * bgSat;  // Both conditions must be true

        // === Combine: foreground = high sat OR high lum OR detailed dark areas ===
        float fgMask = max(satMask, max(lumHighMask, detailMask));

        // Subtract background confidence from foreground
        float mask = max(fgMask, 1.0 - bgMask);
        mask = clamp(mask, 0.0, 1.0);

        // === Edge softening: use saturation gradient for smoother edges ===
        mask = smoothstep(0.1, 0.35, mask);

        // === Spill suppression: desaturate near-background pixels slightly ===
        vec3 result = color.rgb;
        if (u_spillSuppression > 0.0 && mask < 1.0) {
          float gray = dot(result, vec3(0.299, 0.587, 0.114));
          float spillAmt = (1.0 - mask) * u_spillSuppression * 0.5;
          result = mix(result, vec3(gray), spillAmt);
        }

        gl_FragColor = vec4(result, mask);
      }
    `;

    // Compile shaders
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return false;

    // Link program
    this.program = gl.createProgram();
    gl.attachShader(this.program, vs);
    gl.attachShader(this.program, fs);
    gl.linkProgram(this.program);

    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(this.program));
      return false;
    }

    // Setup geometry (fullscreen quad)
    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,  1, -1,  -1, 1,
      -1,  1,  1, -1,   1, 1
    ]), gl.STATIC_DRAW);

    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    // Flip Y coordinate for video texture
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 1,  1, 1,  0, 0,
      0, 0,  1, 1,  1, 0
    ]), gl.STATIC_DRAW);

    // Store attribute locations
    this.attribs = {
      position: gl.getAttribLocation(this.program, 'a_position'),
      texCoord: gl.getAttribLocation(this.program, 'a_texCoord')
    };

    // Bind position attribute
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.enableVertexAttribArray(this.attribs.position);
    gl.vertexAttribPointer(this.attribs.position, 2, gl.FLOAT, false, 0, 0);

    // Bind texCoord attribute
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.enableVertexAttribArray(this.attribs.texCoord);
    gl.vertexAttribPointer(this.attribs.texCoord, 2, gl.FLOAT, false, 0, 0);

    // Create texture
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Get uniform locations
    this.uniforms = {
      texture: gl.getUniformLocation(this.program, 'u_texture'),
      keyColor: gl.getUniformLocation(this.program, 'u_keyColor'),
      satThreshold: gl.getUniformLocation(this.program, 'u_satThreshold'),
      satSmoothness: gl.getUniformLocation(this.program, 'u_satSmoothness'),
      lumHigh: gl.getUniformLocation(this.program, 'u_lumHigh'),
      lumLow: gl.getUniformLocation(this.program, 'u_lumLow'),
      edgeSoftness: gl.getUniformLocation(this.program, 'u_edgeSoftness'),
      spillSuppression: gl.getUniformLocation(this.program, 'u_spillSuppression'),
      enabled: gl.getUniformLocation(this.program, 'u_enabled')
    };

    // Set clear color to transparent
    gl.clearColor(0, 0, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.initialized = true;
    return true;
  }

  _compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  resize(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
    if (this.gl) {
      this.gl.viewport(0, 0, width, height);
    }
  }

  render() {
    if (!this.initialized) return;
    if (this.use2D) {
      this._render2D();
      return;
    }
    if (!this.gl) return;

    const gl = this.gl;

    // Check if video has data
    if (this.video.readyState < this.video.HAVE_CURRENT_DATA) return;

    // Update texture with current video frame
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
    } catch (e) {
      // Video not ready yet
      return;
    }

    // Clear and draw
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    // Set uniforms
    gl.uniform1i(this.uniforms.texture, 0);
    gl.uniform3fv(this.uniforms.keyColor, this.params.keyColor);
    gl.uniform1f(this.uniforms.satThreshold, this.params.satThreshold);
    gl.uniform1f(this.uniforms.satSmoothness, this.params.satSmoothness);
    gl.uniform1f(this.uniforms.lumHigh, this.params.lumHigh);
    gl.uniform1f(this.uniforms.lumLow, this.params.lumLow);
    gl.uniform1f(this.uniforms.edgeSoftness, this.params.edgeSoftness);
    gl.uniform1f(this.uniforms.spillSuppression, this.params.spillSuppression);
    gl.uniform1f(this.uniforms.enabled, this.params.enabled ? 1.0 : 0.0);

    // Draw the quad
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /**
   * Canvas 2D fallback initialization
   */
  _init2D() {
    this.ctx2d = this.canvas.getContext('2d', { alpha: true });
    if (!this.ctx2d) {
      console.error('Canvas 2D not supported either');
      return false;
    }
    this.use2D = true;
    this.initialized = true;
    console.log('Using Canvas 2D fallback for chroma key');
    return true;
  }

  /**
   * Canvas 2D chroma key render
   */
  _render2D() {
    if (!this.ctx2d || this.video.readyState < this.video.HAVE_CURRENT_DATA) return;

    const ctx = this.ctx2d;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Draw video frame to canvas
    ctx.drawImage(this.video, 0, 0, w, h);

    if (!this.params.enabled) return;

    // Get pixel data
    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, w, h);
    } catch (e) {
      return;
    }
    const data = imageData.data;

    const kr = this.params.keyColor[0] * 255;
    const kg = this.params.keyColor[1] * 255;
    const kb = this.params.keyColor[2] * 255;
    const threshold = this.params.threshold * 255 * 1.5;
    const smoothness = this.params.smoothness * 255 * 1.5;
    const lumThreshold = this.params.lumThreshold * 255;
    const lumSmoothness = this.params.lumSmoothness * 255;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      // Color distance
      const dr = r - kr;
      const dg = g - kg;
      const db = b - kb;
      const colorDist = Math.sqrt(dr * dr + dg * dg + db * db);

      // Luminance
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Color mask
      let mask = this._smoothstep(threshold, threshold + smoothness, colorDist);
      // Luminance mask
      const lumMask = this._smoothstep(lumThreshold, lumThreshold + lumSmoothness, lum);
      mask = Math.max(mask, lumMask);

      // Saturation refinement
      const avg = (r + g + b) / 3;
      const sat = Math.sqrt((r - avg) ** 2 + (g - avg) ** 2 + (b - avg) ** 2);
      if (lum < lumThreshold && sat < 8) {
        mask = 0;
      }

      // Spill suppression
      if (this.params.spillSuppression > 0 && mask < 1) {
        const spillAmt = (1 - mask) * this.params.spillSuppression;
        data[i] = r * (1 - spillAmt) + avg * spillAmt;
        data[i + 1] = g * (1 - spillAmt) + avg * spillAmt;
        data[i + 2] = b * (1 - spillAmt) + avg * spillAmt;
      }

      data[i + 3] = Math.round(mask * 255);
    }

    ctx.putImageData(imageData, 0, 0);
  }

  _smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  /**
   * Sample the background color from video corners
   * Call this when video is playing to auto-detect key color
   */
  sampleKeyColor() {
    if (!this.initialized || this.video.readyState < this.video.HAVE_CURRENT_DATA) return;

    // 2D fallback: sample from canvas
    if (this.use2D) {
      return this._sampleKeyColor2D();
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
    } catch (e) {
      return;
    }

    // Create a framebuffer to read pixels
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);

    // Sample 4 corners and center-top
    const samples = [];
    const samplePoints = [
      [2, 2],                              // top-left
      [this.video.videoWidth - 2, 2],      // top-right
      [2, this.video.videoHeight - 2],     // bottom-left
      [this.video.videoWidth - 2, this.video.videoHeight - 2]  // bottom-right
    ];

    for (const [x, y] of samplePoints) {
      const pixel = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      samples.push(pixel);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);

    // Average the corner colors
    let r = 0, g = 0, b = 0;
    for (const s of samples) {
      r += s[0];
      g += s[1];
      b += s[2];
    }
    r /= (samples.length * 255);
    g /= (samples.length * 255);
    b /= (samples.length * 255);

    this.params.keyColor = [r, g, b];
    console.log('Auto-detected key color:', this.params.keyColor);
    return this.params.keyColor;
  }

  _sampleKeyColor2D() {
    const ctx = this.ctx2d;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.drawImage(this.video, 0, 0, w, h);

    const corners = [
      ctx.getImageData(0, 0, 4, 4),
      ctx.getImageData(w - 4, 0, 4, 4),
      ctx.getImageData(0, h - 4, 4, 4),
      ctx.getImageData(w - 4, h - 4, 4, 4)
    ];

    let r = 0, g = 0, b = 0, count = 0;
    for (const corner of corners) {
      for (let i = 0; i < corner.data.length; i += 4) {
        r += corner.data[i];
        g += corner.data[i + 1];
        b += corner.data[i + 2];
        count++;
      }
    }
    r /= (count * 255);
    g /= (count * 255);
    b /= (count * 255);
    this.params.keyColor = [r, g, b];
    console.log('Auto-detected key color (2D):', this.params.keyColor);
    return this.params.keyColor;
  }

  destroy() {
    if (this.gl) {
      if (this.program) this.gl.deleteProgram(this.program);
      if (this.texture) this.gl.deleteTexture(this.texture);
    }
    this.initialized = false;
  }
}

// Export for renderer
if (typeof window !== 'undefined') {
  window.ChromaKeyEngine = ChromaKeyEngine;
}
