/**
 * =============================================================================
 * Scroll-Reactive Water Pool Background Engine (water-backdrop.js)
 * =============================================================================
 * Lightweight 1D shallow-water simulation enclosed by the screen edges (bucket):
 * - No floating blobs; a single continuous water pool along the bottom edge.
 * - Downward scroll velocity pulls water upward toward the cursor's x position.
 * - Upward scroll velocity pushes water downward near the cursor and outward/up
 *   toward the surrounding bucket borders.
 * - Gravity and surface wave propagation restore level organically with ripples.
 *
 * Public API:
 *   window.initWaterBackdrop() -> { setScroll(scrollY, progress), setTheme(isLight) } | null
 * =============================================================================
 */

(function () {
  'use strict';

  const NODES = 64;
  const TARGET_FRAME_MS = 16;

  // Color palettes matching style.css (dark: black + near-black blue; light: light sky blue)
  const PALETTE = {
    dark: {
      bgTop: [0, 0, 0],
      bgMid: [1, 3, 8],
      bgBot: [2, 8, 21],
      waterTop: [17, 61, 143],
      waterDeep: [4, 17, 50]
    },
    light: {
      bgTop: [240, 248, 255],
      bgMid: [220, 240, 254],
      bgBot: [194, 231, 254],
      waterTop: [130, 210, 252],
      waterDeep: [93, 190, 249]
    }
  };

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // ===========================================================================
  // 1. WEBGL 1.0 WATER POOL RENDERER
  // ===========================================================================

  function createWebGLRenderer(canvas, state) {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false
    }) || canvas.getContext('experimental-webgl');

    if (!gl) return null;

    const vsSource = `
      attribute vec2 aPos;
      varying vec2 vUv;
      void main() {
        vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
        gl_Position = vec4(aPos, 0.0, 1.0);
      }
    `;

    const fsSource = `
      #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
      #else
        precision mediump float;
      #endif

      varying vec2 vUv;

      uniform vec2 uResolution;
      uniform float uTime;
      uniform float uScroll;
      uniform float uTheme;
      uniform float uBaseDepth;
      uniform vec4 uWater[16]; // 64 surface column offsets packed 4 per vec4

      const vec3 DARK_BG_TOP  = vec3(0.0000, 0.0000, 0.0000);
      const vec3 DARK_BG_MID  = vec3(0.0039, 0.0118, 0.0314);
      const vec3 DARK_BG_BOT  = vec3(0.0078, 0.0314, 0.0824);

      const vec3 LIGHT_BG_TOP = vec3(0.9412, 0.9725, 1.0000);
      const vec3 LIGHT_BG_MID = vec3(0.8627, 0.9412, 0.9961);
      const vec3 LIGHT_BG_BOT = vec3(0.7608, 0.9059, 0.9961);

      vec3 ramp(vec3 c0, vec3 c1, vec3 c2, float t) {
        return t < 0.5 ? mix(c0, c1, t * 2.0) : mix(c1, c2, (t - 0.5) * 2.0);
      }

      float scrollGradientPos(float y, float scr) {
        float yc = clamp(y, 0.0, 1.0);
        float topBias = pow(yc, 2.05);
        float botBias = mix(0.42, 1.0, pow(yc, 0.58));
        return clamp(mix(topBias, botBias, smoothstep(0.0, 1.0, scr)), 0.0, 1.0);
      }

      float sampleSurfaceOffset(float x) {
        float fx = clamp(x, 0.0, 1.0) * 63.0;
        float i0 = floor(fx);
        float i1 = min(63.0, i0 + 1.0);
        float frac = fx - i0;
        float smoothT = frac * frac * (3.0 - 2.0 * frac);

        float h0 = 0.0;
        float h1 = 0.0;
        for (int i = 0; i < 16; i++) {
          vec4 id4 = vec4(float(i * 4)) + vec4(0.0, 1.0, 2.0, 3.0);
          vec4 v = uWater[i];
          h0 += dot(v, max(vec4(0.0), 1.0 - abs(id4 - i0)));
          h1 += dot(v, max(vec4(0.0), 1.0 - abs(id4 - i1)));
        }
        return mix(h0, h1, smoothT);
      }

      void main() {
        vec2 uv = vUv;
        float bgT = scrollGradientPos(uv.y, uScroll);

        vec3 col = mix(
          ramp(DARK_BG_TOP, DARK_BG_MID, DARK_BG_BOT, bgT),
          ramp(LIGHT_BG_TOP, LIGHT_BG_MID, LIGHT_BG_BOT, bgT),
          uTheme
        );

        // Soft secondary background swell for subtle organic water depth
        float hMain = sampleSurfaceOffset(uv.x);
        float backOffset = 0.008 * sin(uv.x * 7.2 - uTime * 0.48) + 0.004 * cos(uv.x * 13.5 + uTime * 0.34);
        float backSurfY = 1.0 - clamp(uBaseDepth + hMain * 0.65 + backOffset + 0.004, 0.012, 1.40);

        float aa = max(0.0028, 1.8 / max(uResolution.y, 1.0));
        float backMask = smoothstep(backSurfY - aa * 2.4, backSurfY + aa * 2.4, uv.y);

        vec3 dWaterBack = vec3(0.035, 0.145, 0.380);
        vec3 lWaterBack = vec3(0.600, 0.845, 0.990);
        vec3 backCol = mix(dWaterBack, lWaterBack, uTheme);
        col = mix(col, backCol, backMask * mix(0.50, 0.42, uTheme));

        // Primary simulated water body
        float surfY = 1.0 - clamp(uBaseDepth + hMain, 0.015, 1.40);
        float waterMask = smoothstep(surfY - aa, surfY + aa, uv.y);

        // Soft neon blue atmospheric glow above the dark-mode waterline
        float distAbove = max(0.0, surfY - uv.y);
        float neonHalo = exp(-distAbove * 36.0) * (1.0 - waterMask) * (1.0 - uTheme);
        col += vec3(0.110, 0.450, 0.980) * (neonHalo * 0.28);

        if (waterMask > 0.001) {
          float depthT = clamp((uv.y - surfY) / max(0.04, 1.0 - surfY), 0.0, 1.0);
          float crestBand = exp(-max(0.0, uv.y - surfY) * 34.0);

          vec3 dWaterTop  = vec3(0.065, 0.240, 0.560);
          vec3 dWaterDeep = vec3(0.016, 0.068, 0.195);
          vec3 dCrest     = vec3(0.240, 0.620, 1.000);

          vec3 lWaterTop  = vec3(0.510, 0.824, 0.990);
          vec3 lWaterDeep = vec3(0.365, 0.745, 0.975);
          vec3 lCrest     = vec3(0.790, 0.928, 0.997);

          vec3 waterBody = mix(
            mix(dWaterTop, dWaterDeep, pow(depthT, 0.72)),
            mix(lWaterTop, lWaterDeep, pow(depthT, 0.72)),
            uTheme
          );
          vec3 crestCol = mix(dCrest, lCrest, uTheme);
          waterBody = mix(waterBody, crestCol, crestBand * mix(0.62, 0.42, uTheme));

          col = mix(col, waterBody, waterMask * mix(0.95, 0.88, uTheme));
        }

        // Crisp neon crest meniscus gleam along the surface edge in dark mode
        float neonRim = exp(-abs(uv.y - surfY) * 210.0) * (1.0 - uTheme);
        col += vec3(0.320, 0.760, 1.000) * (neonRim * 0.36);

        float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col += dither * (1.2 / 255.0);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    }

    const vs = compile(gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'aPos');
    const uRes = gl.getUniformLocation(prog, 'uResolution');
    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uScroll = gl.getUniformLocation(prog, 'uScroll');
    const uTheme = gl.getUniformLocation(prog, 'uTheme');
    const uBaseDepth = gl.getUniformLocation(prog, 'uBaseDepth');
    const uWaterLoc = gl.getUniformLocation(prog, 'uWater[0]');

    function resize() {
      const maxDim = Math.max(state.vw, state.vh);
      const scale = Math.min(0.65, Math.max(0.40, 800 / maxDim));
      canvas.width = Math.max(1, Math.round(state.vw * scale));
      canvas.height = Math.max(1, Math.round(state.vh * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function draw() {
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, state.time);
      gl.uniform1f(uScroll, state.smoothProgress);
      gl.uniform1f(uTheme, state.themeCurrent);
      gl.uniform1f(uBaseDepth, state.baseDepth);
      gl.uniform4fv(uWaterLoc, state.heights);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    resize();
    return { resize, draw };
  }

  // ===========================================================================
  // 2. CANVAS 2D FALLBACK RENDERER
  // ===========================================================================

  function createCanvas2DRenderer(canvas, state) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    function mixRgb(a, b, t) {
      return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.max(1, Math.round(state.vw * dpr));
      canvas.height = Math.max(1, Math.round(state.vh * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw() {
      const w = state.vw;
      const h = state.vh;
      const t = state.themeCurrent;

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, mixRgb(PALETTE.dark.bgTop, PALETTE.light.bgTop, t));
      bg.addColorStop(0.5, mixRgb(PALETTE.dark.bgMid, PALETTE.light.bgMid, t));
      bg.addColorStop(1, mixRgb(PALETTE.dark.bgBot, PALETTE.light.bgBot, t));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const wg = ctx.createLinearGradient(0, h * (1 - state.baseDepth - 0.1), 0, h);
      wg.addColorStop(0, mixRgb(PALETTE.dark.waterTop, PALETTE.light.waterTop, t));
      wg.addColorStop(1, mixRgb(PALETTE.dark.waterDeep, PALETTE.light.waterDeep, t));
      ctx.fillStyle = wg;

      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < NODES; i++) {
        const px = (i / (NODES - 1)) * w;
        const surfY = h * (1 - clamp(state.baseDepth + state.heights[i], 0.015, 1.35));
        ctx.lineTo(px, surfY);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Subtle neon blue crest glow in dark mode for Canvas 2D fallback
      if (t < 0.95) {
        const glowAlpha = (1 - t) * 0.75;
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < NODES; i++) {
          const px = (i / (NODES - 1)) * w;
          const surfY = h * (1 - clamp(state.baseDepth + state.heights[i], 0.015, 1.35));
          if (i === 0) ctx.moveTo(px, surfY);
          else ctx.lineTo(px, surfY);
        }
        ctx.shadowColor = `rgba(61, 158, 255, ${glowAlpha.toFixed(2)})`;
        ctx.shadowBlur = 14;
        ctx.strokeStyle = `rgba(110, 195, 255, ${(glowAlpha * 0.85).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    resize();
    return { resize, draw };
  }

  // ===========================================================================
  // 3. 1D GRAVITY BUCKET WATER SIMULATION
  // ===========================================================================

  function initWaterBackdrop() {
    const container = document.getElementById('dynamic-gradient-bg');
    const canvas = document.getElementById('lava-canvas');
    const fallbackBase = document.getElementById('dynamic-bg-base');
    if (!container || !canvas) return null;

    const reduceMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let isReducedMotion = Boolean(reduceMotionQuery && reduceMotionQuery.matches);

    const initialScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    const heights = new Float32Array(NODES);
    const velocities = new Float32Array(NODES);
    const nextHeights = new Float32Array(NODES);
    const renderHeights = new Float32Array(NODES);
    const pullProfile = new Float32Array(NODES);
    const ripples = [];

    // Build zero-mean Gaussian pull profile centered at mouseX in [0, 1]
    function updatePullProfile(centerX) {
      const sigma = 0.23;
      const invTwoVar = 1.0 / (2.0 * sigma * sigma);
      let sum = 0;
      let maxW = 0;
      for (let i = 0; i < NODES; i++) {
        const x = i / (NODES - 1);
        const d = x - centerX;
        const w = Math.exp(-d * d * invTwoVar);
        pullProfile[i] = w;
        sum += w;
        if (w > maxW) maxW = w;
      }
      const mean = sum / NODES;
      const scale = 0.44 / Math.max(0.42, maxW - mean);
      for (let i = 0; i < NODES; i++) {
        pullProfile[i] = (pullProfile[i] - mean) * scale;
      }
    }
    updatePullProfile(0.5);

    const state = {
      vw: container.clientWidth || window.innerWidth || 1280,
      vh: container.clientHeight || window.innerHeight || 800,
      restDepth: 0.088,
      baseDepth: 0.088,
      themeTarget: document.documentElement.getAttribute('data-theme') === 'light' ? 1 : 0,
      themeCurrent: document.documentElement.getAttribute('data-theme') === 'light' ? 1 : 0,
      scrollY: initialScrollY,
      prevScrollY: initialScrollY,
      scrollProgress: 0,
      smoothProgress: 0,
      scrollVel: 0,
      mouseXTarget: 0.5,
      mouseX: 0.5,
      lastProfileMouseX: 0.5,
      hasPointer: false,
      prevPointerX: 0.5,
      prevPointerY: 0.5,
      lastRippleMs: 0,
      lastRippleX: 0.5,
      lastRippleY: 0.5,
      time: 0,
      rafId: null,
      lastTs: 0,
      isHidden: document.visibilityState === 'hidden',
      heights: renderHeights
    };

    function updateRisingBaseDepth() {
      // Rises gently through early scroll, then climbs to > 1.0 so Contact sits underwater
      const p = clamp(state.smoothProgress, 0, 1);
      state.baseDepth = state.restDepth + 0.08 * p + 1.02 * Math.pow(p, 3.8);
    }

    function updateMetrics() {
      state.vw = Math.max(1, container.clientWidth || window.innerWidth || 1280);
      state.vh = Math.max(1, container.clientHeight || window.innerHeight || 800);
      // Slightly thinner pool proportion on narrow mobile viewports
      state.restDepth = state.vw <= 768 ? 0.068 : 0.088;
      updateRisingBaseDepth();
    }

    function stepPhysics(dt) {
      state.themeCurrent = lerp(state.themeCurrent, state.themeTarget, Math.min(1, dt * 5.2));
      state.smoothProgress = lerp(state.smoothProgress, state.scrollProgress, Math.min(1, dt * 6.5));
      updateRisingBaseDepth();
      state.mouseX = lerp(state.mouseX, state.mouseXTarget, Math.min(1, dt * 14.0));
      if (Math.abs(state.mouseX - state.lastProfileMouseX) > 0.002) {
        updatePullProfile(state.mouseX);
        state.lastProfileMouseX = state.mouseX;
      }

      // Compute normalized downward (+) / upward (-) scroll velocity in viewports/sec
      const dScroll = state.scrollY - state.prevScrollY;
      state.prevScrollY = state.scrollY;
      const instVel = clamp(dScroll / Math.max(420, state.vh) / Math.max(dt, 0.008), -7.5, 7.5);
      const velRate = Math.abs(instVel) > Math.abs(state.scrollVel) ? 20.0 : 9.0;
      state.scrollVel = lerp(state.scrollVel, instVel, Math.min(1, dt * velRate));
      const shapedVel = Math.tanh(state.scrollVel * 0.42) * 2.1;

      // Sub-step wave solver for unconditional CFL stability with full spatial curvature
      const subSteps = 6;
      const subDt = dt / subSteps;
      const invDxSq = (NODES - 1) * (NODES - 1);
      const waveSpeedSq = 1.05; // Physical wave propagation speed squared across [0..1] width
      const gravityPull = 3.0;  // Gravity restoring equilibrium toward flat level
      const damping = Math.exp(-subDt * 2.35);
      const maxDip = Math.min(state.baseDepth * 0.84, 0.16);

      for (let step = 0; step < subSteps; step++) {
        // Gentle idle breeze ripple so the pool always breathes subtly at rest
        const idleStrength = 0.012;
        for (let i = 0; i < NODES; i++) {
          const x = i / (NODES - 1);
          const left = i === 0 ? heights[0] : heights[i - 1];
          const right = i === NODES - 1 ? heights[NODES - 1] : heights[i + 1];
          // Neumann boundary conditions act like reflective bucket walls at screen edges
          const curvature = (left + right - 2.0 * heights[i]) * invDxSq;

          // Downward scroll (vel > 0): +pullProfile pulls water UP at mouseX and DOWN away from mouseX
          // Upward scroll (vel < 0): pushes water DOWN at mouseX and UP toward surrounding edges
          const scrollDrive = shapedVel * 2.15 * pullProfile[i];
          const breeze = idleStrength * (
            Math.sin(x * 7.5 + state.time * 1.05) +
            0.55 * Math.cos(x * 13.0 - state.time * 0.72)
          );

          const accel = curvature * waveSpeedSq - heights[i] * gravityPull + scrollDrive + breeze;
          velocities[i] = (velocities[i] + accel * subDt) * damping;
          nextHeights[i] = clamp(heights[i] + velocities[i] * subDt, -maxDip, 0.24);
        }

        // Enforce strict zero-mean height perturbation so total water volume stays constant in the bucket
        let sum = 0;
        for (let i = 0; i < NODES; i++) sum += nextHeights[i];
        const mean = sum / NODES;
        for (let i = 0; i < NODES; i++) {
          heights[i] = nextHeights[i] - mean;
        }
      }

      stepRipples(dt);
    }

    function sampleWaterHeight(normX) {
      const fx = clamp(normX, 0, 1) * (NODES - 1);
      const i0 = Math.floor(fx);
      const i1 = Math.min(NODES - 1, i0 + 1);
      return lerp(renderHeights[i0], renderHeights[i1], fx - i0);
    }

    function spawnEdgeRipple(x0, distMoved) {
      if (isReducedMotion) return;
      const strength = clamp(distMoved / 0.032, 0.75, 1.4);
      if (ripples.length >= 10) ripples.shift();
      ripples.push({
        x0,
        age: 0,
        amp: 0.0088 * strength
      });
    }

    function stepRipples(dt) {
      for (let r = ripples.length - 1; r >= 0; r--) {
        ripples[r].age += dt;
        if (ripples[r].age >= 1.25) {
          ripples.splice(r, 1);
        }
      }

      if (ripples.length === 0) {
        renderHeights.set(heights);
        return;
      }

      const maxDip = Math.min(state.baseDepth * 0.84, 0.16);
      const speed = 0.26;
      const width = 0.045;
      for (let i = 0; i < NODES; i++) {
        const x = i / (NODES - 1);
        let rippleSum = 0;
        for (let r = 0; r < ripples.length; r++) {
          const rp = ripples[r];
          const front = speed * rp.age;
          const u = (Math.abs(x - rp.x0) - front) / width;
          if (Math.abs(u) < 3.0) {
            const fade = (1.0 - Math.exp(-rp.age * 28.0)) * Math.exp(-rp.age * 2.5);
            const u2 = u * u;
            rippleSum += rp.amp * fade * (1.0 - 1.6 * u2) * Math.exp(-u2);
          }
        }
        renderHeights[i] = clamp(heights[i] + rippleSum, -maxDip, 0.24);
      }
    }

    updateMetrics();
    const renderer = createWebGLRenderer(canvas, state) || createCanvas2DRenderer(canvas, state);
    if (!renderer) return null;

    if (fallbackBase) {
      fallbackBase.style.opacity = '0';
    }

    function renderStatic() {
      state.smoothProgress = state.scrollProgress;
      state.themeCurrent = state.themeTarget;
      updateRisingBaseDepth();
      renderer.draw();
    }

    function frame(ts) {
      if (state.isHidden) {
        state.rafId = null;
        return;
      }
      if (!state.lastTs) state.lastTs = ts;
      const elapsed = ts - state.lastTs;
      if (elapsed >= TARGET_FRAME_MS) {
        const dt = clamp(elapsed / 1000, 0.001, 0.045);
        state.lastTs = ts;
        state.time += dt;
        stepPhysics(dt);
        renderer.draw();
      }
      state.rafId = window.requestAnimationFrame(frame);
    }

    function start() {
      if (isReducedMotion) {
        renderStatic();
        return;
      }
      if (!state.rafId && !state.isHidden) {
        state.lastTs = performance.now();
        state.rafId = window.requestAnimationFrame(frame);
      }
    }

    function updateMouseFromEvent(e) {
      if (!e || typeof e.clientX !== 'number') return;
      const x = clamp(e.clientX / Math.max(1, state.vw), 0, 1);
      state.mouseXTarget = x;

      if (typeof e.clientY !== 'number') return;
      const yFromBottom = 1.0 - clamp(e.clientY / Math.max(1, state.vh), 0, 1);
      if (!state.hasPointer) {
        state.prevPointerX = x;
        state.prevPointerY = yFromBottom;
        state.hasPointer = true;
        return;
      }

      const distMoved = Math.hypot(x - state.prevPointerX, yFromBottom - state.prevPointerY);
      const midX = (x + state.prevPointerX) * 0.5;
      const surfH = clamp(state.baseDepth + sampleWaterHeight(midX), 0.015, 1.40);

      if (surfH > 0.01 && surfH < 0.995 && distMoved > 0.004) {
        const prevDiff = state.prevPointerY - surfH;
        const currDiff = yFromBottom - surfH;
        const crossed = (prevDiff > 0 && currDiff <= 0) || (prevDiff < 0 && currDiff >= 0);
        const inEdgeBand = Math.abs(currDiff) <= 0.022;
        const nowMs = (window.performance && performance.now ? performance.now() : Date.now());
        const sinceLast = nowMs - state.lastRippleMs;

        if ((crossed && sinceLast >= 75) ||
            (inEdgeBand && sinceLast >= 130 && Math.hypot(x - state.lastRippleX, yFromBottom - state.lastRippleY) >= 0.028)) {
          spawnEdgeRipple(crossed ? midX : x, distMoved);
          state.lastRippleMs = nowMs;
          state.lastRippleX = x;
          state.lastRippleY = yFromBottom;
        }
      }

      state.prevPointerX = x;
      state.prevPointerY = yFromBottom;
    }

    const pointerMoveEvent = 'PointerEvent' in window ? 'pointermove' : 'mousemove';
    window.addEventListener(pointerMoveEvent, updateMouseFromEvent, { passive: true });

    window.addEventListener('resize', () => {
      updateMetrics();
      renderer.resize();
      if (isReducedMotion) renderStatic();
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      state.isHidden = document.visibilityState === 'hidden';
      if (!state.isHidden) start();
    });

    if (reduceMotionQuery && reduceMotionQuery.addEventListener) {
      reduceMotionQuery.addEventListener('change', () => {
        isReducedMotion = reduceMotionQuery.matches;
        if (isReducedMotion && state.rafId) {
          window.cancelAnimationFrame(state.rafId);
          state.rafId = null;
          ripples.length = 0;
          heights.fill(0);
          velocities.fill(0);
          renderHeights.fill(0);
          renderStatic();
        } else {
          start();
        }
      });
    }

    start();

    return {
      setScroll: function (scrollY, progress) {
        state.scrollY = scrollY;
        state.scrollProgress = clamp(progress, 0, 1);
        if (isReducedMotion) renderStatic();
      },
      setTheme: function (isLight) {
        state.themeTarget = isLight ? 1 : 0;
        if (isReducedMotion) renderStatic();
      }
    };
  }

  window.initWaterBackdrop = initWaterBackdrop;
})();
