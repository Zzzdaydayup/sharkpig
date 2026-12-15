/**
 * 「敲键盘模式」渲染层 v4 —— 继承 BongoCat 的做法：参数 → 网格顶点，不是整图/裁切件变换。
 *
 * BongoCat 的参数化模型（Cubism）里，鼠标只改 ParamMouseX/Y 后重算网格顶点；AngleX 等只让猫
 * 的头身部 mesh 弯，桌面/键盘不参与。我们不做 Live2D（不能脚本生成 moc3），但使用同一种
 * 「静态权重图 + 每帧顶点位移」来做连续变形：
 *   - base 的 40×24 网格：只有头部/头套椭圆权重内的顶点随指针转动、俯仰与呼吸位移；桌子、
 *     键盘、鼠标垫的权重为 0，一像素都不动。不再对整幕做 scale/rotate。
 *   - arm 层：肩根(225,228)权重 0 → 手/鼠标权重 1 的平滑梯度。指针 x 让它像软网格一样沿
 *     网格拉伸/弯动，肩根仍在身体里；没有整个透明裁切件绕轴旋转。
 *   - 眼睛层：同样吃头部网格位移，再加 ±3px/2px 的瞳孔位移；眨眼只换 eyes-closed 一层。
 *   - 落爪/鼠标高亮是状态层；落爪底来自「去掉举爪的干净底 + 只贴新手」的合成。
 *   - scissor 只覆盖局部层的 bbox；base 全幅，arm/eyes/glow 的小矩形由 layerRects 指定，
 *     避免 WebGL 软件合成下做整屏 4-pass（太大）。
 *
 * 对外契约沿用 window.PetBongo.mount(canvas, { scene, keys })：
 *   press / release / mouse / pointer / reset / destroy / __state。
 * @module dsh-pet/runtime/electron-helper/bongo
 */
'use strict';

(function () {
  const TAU = Math.PI * 2;

  const VERT_SRC = [
    'attribute vec2 aPos;',
    'attribute vec2 aUv;',
    'varying vec2 vUv;',
    'void main() {',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '  vUv = aUv;',
    '}',
  ].join('\n');

  const FRAG_SRC = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'void main() {',
    '  gl_FragColor = texture2D(uTex, vUv);',
    '}',
  ].join('\n');

  function smooth(e0, e1, v) {
    const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('bongo shader compile: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function makeProgram(gl) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT_SRC));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.bindAttribLocation(p, 1, 'aUv');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('bongo program link: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  function mount(canvas, options) {
    const scene = options.scene;
    const motion = scene.motion;
    const scale = Number.isFinite(scene.displayScale) ? scene.displayScale : 1;
    const anchorX = Number.isFinite(scene.anchorX) ? scene.anchorX : scene.w / 2;
    const anchorY = Number.isFinite(scene.anchorY) ? scene.anchorY : scene.h;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('bongo: WebGL unavailable');

    // Canvas 缓冲 = 舞台实际显示像素；612×354 逻辑坐标经 setTransform 等价映射，再统一乘 displayScale。
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cssW = canvas.clientWidth || canvas.getBoundingClientRect().width || scene.w;
    const cssH = canvas.clientHeight || (cssW * scene.h) / scene.w;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

    const program = makeProgram(gl);
    gl.useProgram(program);
    const aPos = 0;
    const aUv = 1;
    const uTex = gl.getUniformLocation(program, 'uTex');

    // ---------- grid ----------
    const cols = (scene.mesh && scene.mesh.cols) || 40;
    const rows = (scene.mesh && scene.mesh.rows) || 24;
    const vcount = (cols + 1) * (rows + 1);
    const gx = new Float32Array(vcount);
    const gy = new Float32Array(vcount);
    const uvs = new Float32Array(vcount * 2);
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const k = j * (cols + 1) + i;
        gx[k] = (scene.w * i) / cols;
        gy[k] = (scene.h * j) / rows;
        uvs[k * 2] = i / cols;
        uvs[k * 2 + 1] = j / rows;
      }
    }
    const indices = new Uint16Array(cols * rows * 6);
    let ip = 0;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * (cols + 1) + i;
        const b = a + 1;
        const c = a + cols + 1;
        const d = c + 1;
        indices[ip++] = a; indices[ip++] = c; indices[ip++] = b;
        indices[ip++] = b; indices[ip++] = c; indices[ip++] = d;
      }
    }

    // static vertex weights (precomputed once; scene coords)
    const wh = new Float32Array(vcount); // head / face / hood weight
    const wa = new Float32Array(vcount); // left arm weight (0 at shoulder, 1 at hand+mouse)
    const h = motion.head;
    for (let k = 0; k < vcount; k++) {
      const x = gx[k];
      const y = gy[k];
      const e = Math.sqrt(((x - h.cx) / h.rx) ** 2 + ((y - h.cy) / h.ry) ** 2);
      wh[k] = 1 - smooth(h.inner, h.outer, e);
      // Keep the left shoulder root (armpit) pinned: the no-arm plate still carries a bit of shoulder
      // skin here; moving it with the head while the arm layer is cut around it opens a white notch.
      const shoulderGuard = (1 - smooth(255, 285, x)) * smooth(190, 205, y);
      wh[k] *= 1 - shoulderGuard;
      const d = Math.sqrt((x - motion.arm.x) ** 2 + (y - motion.arm.y) ** 2);
      wa[k] = smooth(motion.arm.inner, motion.arm.outer, d);
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, vcount * 2 * 4, gl.DYNAMIC_DRAW);
    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const posData = new Float32Array(vcount * 2);
    const baseDx = new Float32Array(vcount);
    const baseDy = new Float32Array(vcount);
    const SCISSOR_PAD = 28;

    /** 逻辑场景矩形 → WebGL scissor 的设备像素矩形（scissor 原点在左下）。 */
    function setLogicalScissor(x0, y0, x1, y1) {
      const ax = anchorX;
      const ay = anchorY;
      const sx0 = Math.floor(((ax + (x0 - ax) * scale) / scene.w) * canvas.width) - 2;
      const sx1 = Math.ceil(((ax + (x1 - ax) * scale) / scene.w) * canvas.width) + 2;
      const sy0 = Math.floor(((ay + (y0 - ay) * scale) / scene.h) * canvas.height) - 2;
      const sy1 = Math.ceil(((ay + (y1 - ay) * scale) / scene.h) * canvas.height) + 2;
      const x = Math.max(0, sx0);
      const y = Math.max(0, sy0);
      const xEnd = Math.min(canvas.width, sx1);
      const yEnd = Math.min(canvas.height, sy1);
      gl.scissor(x, canvas.height - yEnd, Math.max(1, xEnd - x), Math.max(1, yEnd - y));
    }

    function setLayerScissor(texId) {
      const r = scene.layerRects && scene.layerRects[texId];
      if (!r) {
        setLogicalScissor(0, 0, scene.w, scene.h);
        return;
      }
      setLogicalScissor(r[0] - SCISSOR_PAD, r[1] - SCISSOR_PAD, r[0] + r[2] + SCISSOR_PAD, r[1] + r[3] + SCISSOR_PAD);
    }

    // ---------- textures ----------
    const textures = new Map();
    let loaded = 0;
    let failed = 0;
    const layerIds = Object.keys(scene.layers || {});
    for (const id of layerIds) {
      const img = new Image();
      img.decoding = 'async';
      img.addEventListener('load', () => {
        loaded += 1;
        if (destroyed) return;
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        const entry = textures.get(id);
        entry.tex = tex;
        render(performance.now());
      }, { once: true });
      img.addEventListener('error', () => {
        failed += 1;
        console.warn('[dsh-pet] bongo layer load failed: ' + scene.layers[id]);
      }, { once: true });
      img.decoding = 'async';
      img.src = scene.layers[id];
      textures.set(id, { img, tex: null });
    }

    function textureReady(id) {
      const t = textures.get(id);
      return !!(t && t.tex);
    }

    // ---------- state ----------
    let destroyed = false;
    let blinkActive = false;
    let blinkTimer = 0;
    let blinkEndTimer = 0;
    let tickTimer = 0;
    let lastFrameAt = performance.now();
    let boostUntil = 0;
    const startedAt = performance.now();
    const pressedOrder = [];
    const mouseButtons = new Set();
    const pointerTarget = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0 };
    const stats = (window.__bongoStats = window.__bongoStats || { key: 0, mouse: 0, pointer: 0, frames: 0, last: null });

    function hasKey(name) {
      return typeof name === 'string' && Object.prototype.hasOwnProperty.call(scene.keys || {}, name);
    }

    function zoneFor(name) {
      const z = scene.pressZones || {};
      return Object.prototype.hasOwnProperty.call(z, name) ? z[name] : 'center';
    }

    function currentBase() {
      if (pressedOrder.length > 0) {
        const want = 'base-press-' + zoneFor(pressedOrder[pressedOrder.length - 1]);
        if (textureReady(want)) return want;
      }
      return 'base-idle';
    }

    // ---------- deform ----------
    function computeField(now) {
      const t = (now - startedAt) / 1000;
      const breath = Math.sin((TAU * t) / motion.breathCycle);
      const sway = Math.sin((TAU * t) / motion.swayCycle);
      const px = pointer.x;
      const py = pointer.y;
      const theta = ((h.angleX * px + h.angleSway * sway + h.angleBreath * breath) * Math.PI) / 180;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const shiftX = h.shiftX * px;
      const shiftY = h.shiftY * py + h.breathY * breath;
      const pvx = h.pivotX;
      const pvy = h.pivotY;
      for (let k = 0; k < vcount; k++) {
        const x = gx[k];
        const y = gy[k];
        const w = wh[k];
        baseDx[k] = w * (shiftX + cos * (x - pvx) - sin * (y - pvy) + pvx - x);
        baseDy[k] = w * (shiftY + sin * (x - pvx) + cos * (y - pvy) + pvy - y);
      }
    }

    function fillAndDraw(texId, mode, gazeX, gazeY) {
      if (!textureReady(texId)) return;
      setLayerScissor(texId);
      const ax = anchorX;
      const ay = anchorY;
      const pxa = pointer.x;
      const pya = pointer.y;
      for (let k = 0; k < vcount; k++) {
        let dx = baseDx[k];
        let dy = baseDy[k];
        if (mode === 'arm') {
          const w = wa[k];
          dx += w * pxa * motion.arm.dx;
          dy += w * pya * motion.arm.dy;
        } else if (mode === 'eyes') {
          dx += gazeX;
          dy += gazeY;
        }
        const lx = ax + (gx[k] + dx - ax) * scale;
        const ly = ay + (gy[k] + dy - ay) * scale;
        posData[k * 2] = (lx / scene.w) * 2 - 1;
        posData[k * 2 + 1] = 1 - (ly / scene.h) * 2;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, posData);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.get(texId).tex);
      gl.uniform1i(uTex, 0);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    }

    function render(now) {
      if (destroyed) return;
      const dt = Math.min(0.12, Math.max(0, (now - lastFrameAt) / 1000));
      lastFrameAt = now;
      const k = 1 - Math.pow(motion.smoothPerFrame60, dt * 60);
      pointer.x += (pointerTarget.x - pointer.x) * k;
      pointer.y += (pointerTarget.y - pointer.y) * k;
      stats.frames += 1;

      computeField(now);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.useProgram(program);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);

      fillAndDraw(currentBase(), 'base', 0, 0);
      fillAndDraw('arm', 'arm', 0, 0);
      const blinkLayer = blinkActive ? 'eyes-closed' : 'eyes-open';
      const gazeX = blinkActive ? 0 : motion.eyes.dx * pointer.x;
      const gazeY = blinkActive ? 0 : motion.eyes.dy * pointer.y;
      fillAndDraw(blinkLayer, 'eyes', gazeX, gazeY);
      for (const b of mouseButtons) fillAndDraw('mouse-' + b + '-glow', 'arm', 0, 0);
    }

    // ---------- timer ----------
    function boost(now) {
      boostUntil = now + ((scene.frameRate && scene.frameRate.boostMs) || 600);
    }

    function tick() {
      tickTimer = 0;
      if (destroyed || document.hidden) return;
      const now = performance.now();
      render(now);
      const fr = scene.frameRate || { idle: 30, active: 60 };
      tickTimer = setTimeout(tick, 1000 / (now < boostUntil ? fr.active : fr.idle));
    }

    function startTicker() {
      if (tickTimer || destroyed) return;
      tick();
    }

    function stopTicker() {
      if (tickTimer) clearTimeout(tickTimer);
      tickTimer = 0;
    }

    // ---------- blink ----------
    function scheduleBlink() {
      if (destroyed) return;
      if (blinkTimer) clearTimeout(blinkTimer);
      const b = scene.blink || {};
      const min = b.delayMin || 2600;
      const max = Math.max(min, b.delayMax || 6200);
      blinkTimer = setTimeout(() => {
        blinkTimer = 0;
        if (destroyed) return;
        startBlink();
      }, min + Math.random() * (max - min));
    }

    function startBlink() {
      if (destroyed || blinkActive) return;
      blinkActive = true;
      boost(performance.now());
      render(performance.now());
      if (blinkEndTimer) clearTimeout(blinkEndTimer);
      blinkEndTimer = setTimeout(() => {
        blinkEndTimer = 0;
        blinkActive = false;
        if (!destroyed) {
          render(performance.now());
          scheduleBlink();
        }
      }, (scene.blink && scene.blink.duration) || 130);
    }

    function kick() {
      const now = performance.now();
      boost(now);
      render(now);
    }

    const instance = {
      press(name) {
        stats.key += 1;
        stats.last = 'down:' + name;
        if (!hasKey(name) || pressedOrder.includes(name)) return;
        pressedOrder.push(name);
        kick();
      },
      release(name) {
        stats.key += 1;
        stats.last = 'up:' + name;
        const idx = pressedOrder.indexOf(name);
        if (idx < 0) return;
        pressedOrder.splice(idx, 1);
        kick();
      },
      mouse(button, down) {
        const b = String(button);
        stats.mouse += 1;
        stats.last = 'mouse:' + b + ':' + (down ? 'down' : 'up');
        if (b !== 'left' && b !== 'right') return;
        if (down) mouseButtons.add(b);
        else mouseButtons.delete(b);
        kick();
      },
      pointer(x, y) {
        stats.pointer += 1;
        pointerTarget.x = Math.max(-1, Math.min(1, Number(x) || 0));
        pointerTarget.y = Math.max(-1, Math.min(1, Number(y) || 0));
        boost(performance.now());
      },
      reset() {
        pressedOrder.length = 0;
        mouseButtons.clear();
        kick();
      },
      __state() {
        return {
          pressed: [...pressedOrder],
          keys: [...pressedOrder],
          mouse: [...mouseButtons],
          blink: blinkActive,
          renderer: 'webgl-mesh-rig',
          ready: loaded === layerIds.length && failed === 0,
          version: window.PET_BONGO_VERSION || '',
          pointer: [Math.round(pointer.x * 1000) / 1000, Math.round(pointer.y * 1000) / 1000],
          pointerTarget: [pointerTarget.x, pointerTarget.y],
          base: currentBase(),
        };
      },
      destroy() {
        destroyed = true;
        stopTicker();
        if (blinkTimer) clearTimeout(blinkTimer);
        if (blinkEndTimer) clearTimeout(blinkEndTimer);
        blinkTimer = 0;
        blinkEndTimer = 0;
        document.removeEventListener('visibilitychange', onVisibility);
        window.__bongoBlink = null;
      },
    };

    function onVisibility() {
      if (destroyed) return;
      if (document.hidden) stopTicker();
      else {
        lastFrameAt = performance.now();
        startTicker();
      }
    }
    document.addEventListener('visibilitychange', onVisibility);

    window.__bongoLast = instance;
    window.__bongoBlink = startBlink;
    startTicker();
    scheduleBlink();
    return instance;
  }

  window.PetBongo = { mount };
})();
