/**
 * =============================================================================
 * Lava Lamp Background Engine (lava-lamp.js)
 * =============================================================================
 * Renders a soft, dynamic lava lamp backdrop behind the portfolio using a
 * lightweight single-pass WebGL 1.0 metaball shader (with Canvas 2D fallback).
 *
 * Key Behaviors:
 * - Bubbles drift continuously between background (blurry, faded) and
 *   foreground (crisper edges, richer core, subtle accent rim).
 * - Scrolling nudges bubbles via parallax, gentle eddies, and spring bobbing.
 * - Bubbles split along vertical convection currents and rejoin smoothly via
 *   persistent liquid "neck" links instead of snapping between fixed layers.
 * - All active clusters are sorted back-to-front by continuous depth every
 *   frame before drawing over the scroll-reactive top/bottom lava pools.
 *
 * Public API:
 *   window.initLavaLampBackground() -> { setScroll(scrollY, progress), setTheme(isLight) } | null
 * =============================================================================
 */

(function () {
  'use strict';

  // Keep uniform array size fixed for WebGL 1.0 shader compatibility and low GPU cost
  const MAX_BUBBLES = 16;
  // ~60fps pacing avoids wasting GPU on 120Hz+ screens while never dropping 60Hz/75Hz vsyncs under jitter
  const TARGET_FRAME_MS = 10;

  // Theme palettes (match CSS tokens in style.css)
  // Dark:  #080D18 (top) -> #191F36 (mid) -> #4A2133 (bottom), Accent: #FDA4AF
  // Light: #F4F6FB (top) -> #FCEEF3 (mid) -> #FAD5E2 (bottom), Accent: #BE123C
  const PALETTE = {
    dark: {
      bgTop: [8, 13, 24],
      bgMid: [25, 31, 54],
      bgBot: [74, 33, 51],
      lavaCool: [32, 44, 80],
      lavaMid: [72, 45, 88],
      lavaWarm: [166, 62, 102]
    },
    light: {
      bgTop: [244, 246, 251],
      bgMid: [252, 238, 243],
      bgBot: [250, 213, 226],
      lavaCool: [202, 214, 240],
      lavaMid: [234, 184, 212],
      lavaWarm: [238, 134, 170]
    }
  };

  // ===========================================================================
  // 1. ELEMENTARY MATH & COLOR HELPERS
  // ===========================================================================

  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  // Distance between two bubble centers in aspect-corrected screen space
  function bubbleDistance(a, b, aspect) {
    const dx = (b.x - a.x) * aspect;
    const dy = b.y - a.y;
    return Math.hypot(dx, dy);
  }

  // Maps vertical screen coordinate Y and page scroll [0..1] into the 3-stop gradient
  function scrollColorPosition(yNorm, scrollProgress) {
    const scr = clamp(scrollProgress, 0, 1);
    const smoothScroll = scr * scr * (3 - 2 * scr);
    const y = clamp(yNorm, 0, 1);
    const topBias = Math.pow(y, 2.05);
    const botBias = lerp(0.42, 1.0, Math.pow(y, 0.58));
    return clamp(lerp(topBias, botBias, smoothScroll), 0, 1);
  }

  // Interpolates cleanly across a 3-color ramp (top -> mid -> bottom)
  function sampleRgbRamp(topRgb, midRgb, botRgb, t) {
    const p = clamp(t, 0, 1);
    const from = p < 0.5 ? topRgb : midRgb;
    const to = p < 0.5 ? midRgb : botRgb;
    const localT = p < 0.5 ? p * 2 : (p - 0.5) * 2;
    return [
      Math.round(lerp(from[0], to[0], localT)),
      Math.round(lerp(from[1], to[1], localT)),
      Math.round(lerp(from[2], to[2], localT))
    ];
  }

  function mixRgb(rgbA, rgbB, t) {
    return [
      Math.round(lerp(rgbA[0], rgbB[0], t)),
      Math.round(lerp(rgbA[1], rgbB[1], t)),
      Math.round(lerp(rgbA[2], rgbB[2], t))
    ];
  }

  // Matches the WebGL Gaussian metaball kernel for radius conservation during splits/merges
  function metaballKernel(dist, radius) {
    const influenceRadius = radius * 2.45;
    if (dist >= influenceRadius || radius <= 0.0001) return 0;
    const q2 = (dist * dist) / (influenceRadius * influenceRadius);
    return Math.exp(-2.85 * q2) * (1 - q2);
  }

  // Finds the single-bubble radius whose outer contour (at 0.518) matches two overlapping blobs
  function solveCombinedRadius(r1, r2) {
    let low = Math.max(r1, r2) * 0.95;
    let high = (r1 + r2) * 1.1;
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) * 0.5;
      if (metaballKernel(mid, r1) + metaballKernel(mid, r2) > 0.518) {
        low = mid;
      } else {
        high = mid;
      }
    }
    return (low + high) * 0.5;
  }

  // ===========================================================================
  // 2. BUBBLE LINKING & CLUSTER GROUPING HELPERS
  // Active links join nearby blobs into a single liquid drop with a neck.
  // ===========================================================================

  function createLinkManager() {
    let nextBubbleId = 1;
    let links = []; // Array of [idA, idB] pairs

    function allocId() {
      return nextBubbleId++;
    }

    function reset() {
      links = [];
    }

    function hasLink(idA, idB) {
      for (let i = 0; i < links.length; i++) {
        const pair = links[i];
        if ((pair[0] === idA && pair[1] === idB) || (pair[0] === idB && pair[1] === idA)) {
          return true;
        }
      }
      return false;
    }

    function addLink(idA, idB) {
      if (idA !== idB && !hasLink(idA, idB)) {
        links.push([idA, idB]);
      }
    }

    function removeLink(idA, idB) {
      links = links.filter(([x, y]) => !((x === idA && y === idB) || (x === idB && y === idA)));
    }

    function clearForBubble(id) {
      links = links.filter(([x, y]) => x !== id && y !== id);
    }

    // Rewires any remaining necks attached to `fromId` onto `toId` after a merge
    function transferLinks(fromId, toId) {
      const kept = [];
      const connectedNeighbors = [];
      for (let i = 0; i < links.length; i++) {
        const [x, y] = links[i];
        if (x === fromId || y === fromId) {
          const other = x === fromId ? y : x;
          if (other !== toId) connectedNeighbors.push(other);
        } else {
          kept.push([x, y]);
        }
      }
      links = kept;
      for (let i = 0; i < connectedNeighbors.length; i++) {
        addLink(toId, connectedNeighbors[i]);
      }
    }

    // Groups connected bubbles via simple Breadth-First Search (BFS)
    function buildClusters(bubbles) {
      const clusters = [];
      const visited = new Array(bubbles.length).fill(false);

      for (let i = 0; i < bubbles.length; i++) {
        if (visited[i]) continue;
        visited[i] = true;
        const cluster = [bubbles[i]];

        for (let q = 0; q < cluster.length; q++) {
          const current = cluster[q];
          for (let j = 0; j < bubbles.length; j++) {
            if (!visited[j] && hasLink(current.id, bubbles[j].id)) {
              visited[j] = true;
              cluster.push(bubbles[j]);
            }
          }
        }
        clusters.push(cluster);
      }

      return clusters;
    }

    // Builds an easy lookup map: bubble.id -> its cluster array
    function mapClustersById(clusters) {
      const lookup = new Map();
      for (let i = 0; i < clusters.length; i++) {
        const cluster = clusters[i];
        for (let j = 0; j < cluster.length; j++) {
          lookup.set(cluster[j].id, cluster);
        }
      }
      return lookup;
    }

    return {
      allocId,
      reset,
      hasLink,
      addLink,
      removeLink,
      clearForBubble,
      transferLinks,
      buildClusters,
      mapClustersById
    };
  }

  // ===========================================================================
  // 3. BUBBLE LIFECYCLE & PHYSICS SIMULATION
  // ===========================================================================

  function getBubbleLimits(viewportWidth, sizeScale) {
    const isMobile = viewportWidth <= 768;
    return {
      poolCount: isMobile ? 2 : 3,
      initialCount: isMobile ? 7 : 10,
      minBubbles: isMobile ? 8 : 11,
      maxBubbles: isMobile ? 12 : MAX_BUBBLES,
      minR: 0.038 * sizeScale,
      minSplitR: 0.066 * sizeScale,
      maxR: 0.2 * sizeScale
    };
  }

  function createBubble(linkMgr, limits, opts = {}) {
    // size rang
    const r = opts.r !== undefined ? opts.r : randomRange(limits.minR * 1.3, limits.maxR);
    // y position spawn range
    const y = opts.y !== undefined ? opts.y : randomRange(0.04, 0.96);
    // z position (depth) spawn range
    const zBase = opts.z !== undefined ? opts.z : randomRange(0.12, 0.88);
    // Keep Z oscillation inside [0.06, 0.94] so bubbles move smoothly instead of flattening at depth walls
    const maxZAmp = Math.min(0.26, Math.max(0.06, Math.min(zBase - 0.06, 0.94 - zBase)));
    const initialHeat = (y > 0.5 ? -1 : 1) * randomRange(0.25, 0.85);
    const heat = opts.heat !== undefined ? opts.heat : initialHeat;
    const vy = opts.vy !== undefined ? opts.vy : heat * randomRange(0.012, 0.024);
    const wobblePhase = randomRange(0, Math.PI * 2);
    const initialStretch = clamp(Math.abs(vy) * 4.5 + Math.sin(wobblePhase) * 0.08, -0.20, 0.25);
    const x = opts.x !== undefined ? opts.x : randomRange(0.08, 0.92);

    return {
      id: linkMgr.allocId(),
      isPool: !!opts.isPool,
      x,
      y,
      r,
      restR: opts.restR !== undefined ? opts.restR : r,
      poolAnchorX: opts.poolAnchorX !== undefined ? opts.poolAnchorX : x,
      poolAnchorY: opts.poolAnchorY !== undefined ? opts.poolAnchorY : y,
      z: zBase,
      prevZ: zBase,
      desiredZ: zBase,
      zBase,
      zAmp: opts.zAmp !== undefined ? opts.zAmp : randomRange(Math.min(0.10, maxZAmp * 0.7), maxZAmp),
      zFreq: randomRange(0.08, 0.18),
      zPhase: randomRange(0, Math.PI * 2),
      vx: opts.vx !== undefined ? opts.vx : randomRange(-0.006, 0.006),
      vy,
      heat,
      wanderFreq: randomRange(0.18, 0.42),
      wanderPhase: randomRange(0, Math.PI * 2),
      wobbleFreq: randomRange(0.45, 0.9),
      wobblePhase,
      bobOffset: 0,
      bobVel: 0,
      stretch: initialStretch,
      weight: opts.weight !== undefined ? opts.weight : 1,
      rMorph: null,
      fadeIn: null,
      absorbing: null,
      isAbsorbing: false,
      shaderGroup: 0,
      splitCooldown: opts.splitCooldown !== undefined ? opts.splitCooldown : randomRange(2.5, 7.0),
      mergeCooldown: opts.mergeCooldown !== undefined ? opts.mergeCooldown : randomRange(2.0, 5.0)
    };
  }

  function clusterAvgZ(cluster, usePrevZ) {
    let weightedZ = 0;
    let areaSum = 0;
    for (let i = 0; i < cluster.length; i++) {
      const area = cluster[i].r * cluster[i].r;
      weightedZ += (usePrevZ ? cluster[i].prevZ : cluster[i].z) * area;
      areaSum += area;
    }
    return weightedZ / Math.max(1e-6, areaSum);
  }

  function clustersOverlap(clusterA, clusterB, aspect) {
    for (let i = 0; i < clusterA.length; i++) {
      const a = clusterA[i];
      for (let j = 0; j < clusterB.length; j++) {
        const b = clusterB[j];
        // Use a constant stretched envelope so wobble oscillations never toggle the guard boundary
        if (bubbleDistance(a, b, aspect) < (a.r + b.r) * 3.05) {
          return true;
        }
      }
    }
    return false;
  }

  function clusterHasPool(cluster) {
    for (let i = 0; i < cluster.length; i++) {
      if (cluster[i].isPool) return true;
    }
    return false;
  }

  // Lets a single cool drop finish descending into the pool halo without Z-repulsion, while blocking swaps/crossings
  function shouldGuardPoolOverlap(poolCluster, floatCluster, aspect) {
    if (floatCluster.length !== 1) return true;
    const f = floatCluster[0];
    if (f.absorbing || f.isAbsorbing || f.fadeIn || f.rMorph || f.mergeCooldown > 0) return true;
    if (f.vy < -0.008 && f.heat >= 0.35) return true;

    let minDistRatio = Infinity;
    let closestPool = null;
    for (let i = 0; i < poolCluster.length; i++) {
      const p = poolCluster[i];
      const ratio = bubbleDistance(p, f, aspect) / (p.r + f.r);
      if (ratio < minDistRatio) {
        minDistRatio = ratio;
        closestPool = p;
      }
    }
    if (!closestPool || minDistRatio <= 2.45) return true;
    const zGap = Math.abs(f.z - closestPool.z);
    // Allow close-Z descent through the outer halo (2.45..3.05) as long as draw order isn't nearly tied
    return !(zGap >= 0.015 && zGap <= 0.09);
  }

  // Ensures joining two clusters will not fuse already-overlapping drops or flip order across a 3rd neighbor
  function canClustersJoin(clusterA, clusterB, allClusters, aspect) {
    const aHasPool = clusterHasPool(clusterA);
    const bHasPool = clusterHasPool(clusterB);
    const isPoolJoin = aHasPool !== bHasPool;
    const maxPairZ = isPoolJoin ? 0.09 : 0.06;
    const floatCluster = bHasPool ? clusterA : clusterB;

    for (let i = 0; i < clusterA.length; i++) {
      const a = clusterA[i];
      for (let j = 0; j < clusterB.length; j++) {
        const b = clusterB[j];
        if (bubbleDistance(a, b, aspect) < (a.r + b.r) * 2.05 || Math.abs(a.z - b.z) > maxPairZ) {
          return false;
        }
      }
    }

    const avgA = clusterAvgZ(clusterA, false);
    const avgB = clusterAvgZ(clusterB, false);
    const avgJoined = clusterAvgZ(clusterA.concat(clusterB), false);

    for (let c = 0; c < allClusters.length; c++) {
      const other = allClusters[c];
      if (other === clusterA || other === clusterB) continue;
      if (isPoolJoin) {
        if (!clustersOverlap(floatCluster, other, aspect)) continue;
      } else {
        if (!clustersOverlap(clusterA, other, aspect) && !clustersOverlap(clusterB, other, aspect)) continue;
      }

      const avgOther = clusterAvgZ(other, false);
      const crossesA = (avgA - avgOther) * (avgJoined - avgOther) <= 0;
      const crossesB = (avgB - avgOther) * (avgJoined - avgOther) <= 0;
      if (crossesA || crossesB || Math.abs(avgJoined - avgOther) < 0.095) {
        return false;
      }
    }
    return true;
  }

  function shiftClusterZ(cluster, deltaZ) {
    if (Math.abs(deltaZ) < 1e-6) return 0;
    let minZ = 1;
    let maxZ = 0;
    for (let i = 0; i < cluster.length; i++) {
      if (cluster[i].z < minZ) minZ = cluster[i].z;
      if (cluster[i].z > maxZ) maxZ = cluster[i].z;
    }
    const allowed = deltaZ < 0
      ? Math.max(deltaZ, 0.05 - minZ)
      : Math.min(deltaZ, 0.95 - maxZ);
    for (let i = 0; i < cluster.length; i++) {
      cluster[i].z = clamp(cluster[i].z + allowed, 0.05, 0.95);
      cluster[i].zBase = clamp(cluster[i].zBase + allowed * 0.35, 0.08, 0.92);
    }
    return allowed;
  }

  // Rigidly keeps overlapping clusters separated in Z so their draw order never strobes or swaps
  function enforceClusterDepthGap(clusterA, clusterB, dt) {
    const prevSign = (clusterAvgZ(clusterB, true) - clusterAvgZ(clusterA, true)) >= 0 ? 1 : -1;
    const curAvgA = clusterAvgZ(clusterA, false);
    const curAvgB = clusterAvgZ(clusterB, false);
    const signedGap = (curAvgB - curAvgA) * prevSign;
    const minGap = 0.095;
    if (signedGap >= minGap) return;

    const needed = minGap - signedGap;
    const maxStep = signedGap <= 0.002
      ? Math.min(needed, (0.003 - signedGap) + dt * 0.25)
      : Math.min(needed, dt * 0.25);

    // Keep the anchored bottom pool cluster steady in depth; push floating clusters around it
    const aIsPool = clusterHasPool(clusterA);
    const bIsPool = clusterHasPool(clusterB);

    if (aIsPool && !bIsPool) {
      const movedB = shiftClusterZ(clusterB, prevSign * maxStep) * prevSign;
      const rem = maxStep - movedB;
      if (rem > 1e-5) shiftClusterZ(clusterA, -prevSign * rem);
      return;
    }
    if (bIsPool && !aIsPool) {
      const movedA = -shiftClusterZ(clusterA, -prevSign * maxStep) * prevSign;
      const rem = maxStep - movedA;
      if (rem > 1e-5) shiftClusterZ(clusterB, prevSign * rem);
      return;
    }

    const movedA = -shiftClusterZ(clusterA, -prevSign * maxStep * 0.5) * prevSign;
    const movedB = shiftClusterZ(clusterB, prevSign * maxStep * 0.5) * prevSign;
    const rem = maxStep - (movedA + movedB);
    if (rem > 1e-5) {
      const extraA = -shiftClusterZ(clusterA, -prevSign * rem) * prevSign;
      if (rem - extraA > 1e-5) {
        shiftClusterZ(clusterB, prevSign * (rem - extraA));
      }
    }
  }

  // ===========================================================================
  // 4. WEBGL 1.0 LAYER-FREE METABALL RENDERER
  // Renders all drops in a single fullscreen pass at scaled internal resolution.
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
        // Flip clip Y so vUv.y = 0 at the top of the screen and 1 at the bottom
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
      uniform float uScrollVel;
      uniform float uTheme;
      uniform float uPoolGroup;
      uniform float uPoolZ;
      uniform vec4 uBubbles[${MAX_BUBBLES}];
      uniform vec4 uBubbleMeta[${MAX_BUBBLES}];

      // Exact palette stops matching style.css
      const vec3 DARK_TOP     = vec3(0.0314, 0.0510, 0.0941);
      const vec3 DARK_MID     = vec3(0.0980, 0.1216, 0.2118);
      const vec3 DARK_BOT     = vec3(0.2902, 0.1294, 0.2000);
      const vec3 DARK_ACCENT  = vec3(0.9922, 0.6431, 0.6863);

      const vec3 LIGHT_TOP    = vec3(0.9569, 0.9647, 0.9843);
      const vec3 LIGHT_MID    = vec3(0.9882, 0.9333, 0.9529);
      const vec3 LIGHT_BOT    = vec3(0.9804, 0.8353, 0.8863);
      const vec3 LIGHT_ACCENT = vec3(0.7451, 0.0706, 0.2353);

      float scrollBlendPos(float y, float scr) {
        float yc = clamp(y, 0.0, 1.0);
        float pageTop = pow(yc, 2.05);
        float pageBot = mix(0.42, 1.0, pow(yc, 0.58));
        return clamp(mix(pageTop, pageBot, smoothstep(0.0, 1.0, scr)), 0.0, 1.0);
      }

      vec3 evalRamp(vec3 cTop, vec3 cMid, vec3 cBot, float t) {
        return t < 0.5
          ? mix(cTop, cMid, t * 2.0)
          : mix(cMid, cBot, (t - 0.5) * 2.0);
      }

      vec3 evalLavaColor(float t, float coreGlow, float theme) {
        vec3 dBody = evalRamp(vec3(0.078, 0.112, 0.215), vec3(0.210, 0.145, 0.285), vec3(0.365, 0.148, 0.245), t);
        vec3 dCore = evalRamp(vec3(0.165, 0.228, 0.395), vec3(0.415, 0.255, 0.445), mix(vec3(0.700, 0.295, 0.430), DARK_ACCENT, 0.34), t);
        vec3 lBody = evalRamp(vec3(0.816, 0.855, 0.941), vec3(0.922, 0.773, 0.859), vec3(0.953, 0.651, 0.761), t);
        vec3 lCore = evalRamp(vec3(0.710, 0.776, 0.910), vec3(0.875, 0.625, 0.765), mix(vec3(0.895, 0.435, 0.585), LIGHT_ACCENT, 0.25), t);
        return mix(mix(dBody, dCore, coreGlow), mix(lBody, lCore, coreGlow), theme);
      }

      // Converts accumulated metaball density into (opacity, localDepth, coreGlow)
      vec3 resolveField(float field, float zWeighted, float heatWeighted) {
        if (field <= 0.001) return vec3(0.0);
        float localZ = clamp(zWeighted / field, 0.0, 1.0);
        float localHeat = clamp(heatWeighted / field, -1.0, 1.0);
        float edgeBlur = mix(0.38, 0.034, localZ);
        float thresh = 0.518;

        // Soft compression keeps overlapping drops smooth rather than spiking bright
        float fSoft = field > thresh
          ? thresh + (field - thresh) / (1.0 + 0.95 * (field - thresh))
          : field;

        float mask = smoothstep(thresh - edgeBlur, thresh + edgeBlur * 0.78, fSoft);
        float depthOpacity = mix(0.36, 0.76, localZ) * mix(1.0, 0.86, uTheme);
        float coreGlow = smoothstep(thresh, thresh + 0.46, fSoft) * (0.68 + 0.32 * localZ) + max(0.0, localHeat) * 0.08;
        return vec3(mask * depthOpacity, localZ, clamp(coreGlow, 0.0, 1.0));
      }

      // Shades a resolved blob cluster with depth-based accent rim highlight and mixes onto baseCol
      vec3 shadeAndMix(vec3 baseCol, vec3 res, float gradPos, float theme) {
        if (res.x <= 0.001) return baseCol;
        float z = res.y;
        vec3 c = evalLavaColor(gradPos, res.z * mix(0.64, 1.0, z), theme);
        float rimFactor = smoothstep(0.55, 0.92, z);
        float rimBand = res.x * (1.0 - smoothstep(0.45, 0.85, res.z)) * rimFactor;
        vec3 rimAccent = mix(DARK_ACCENT, LIGHT_ACCENT, theme);
        c = mix(c, mix(c, rimAccent, mix(0.22, 0.14, theme)), rimBand * 0.35);
        return mix(baseCol, c, res.x);
      }

      void main() {
        float aspect = uResolution.x / max(uResolution.y, 1.0);
        vec2 uv = vUv;

        float bgT = scrollBlendPos(uv.y, uScroll);
        vec3 col = mix(evalRamp(DARK_TOP, DARK_MID, DARK_BOT, bgT), evalRamp(LIGHT_TOP, LIGHT_MID, LIGHT_BOT, bgT), uTheme);

        // Draw undulating top reservoir first, and fold bottom wave into the pool cluster pass so blobs fuse and split cleanly
        float xWave = uv.x * 6.28318;
        float slosh = clamp(uScrollVel * 0.018, -0.015, 0.015);
        float botWaveY = 0.978 + 0.012 * sin(xWave + uTime * 0.38) + 0.007 * cos(xWave * 2.0 - uTime * 0.27) + slosh;
        float topWaveY = 0.018 + 0.010 * cos(xWave - uTime * 0.32) + 0.006 * sin(xWave * 2.0 + uTime * 0.24) - slosh;

        float dTop = max(0.0, uv.y - topWaveY);
        if (dTop < 0.085) {
          float qT = dTop / 0.085;
          float kT = pow(1.0 - qT * qT, 2.8) * 0.62;
          col = shadeAndMix(col, resolveField(kT, kT * 0.42, -kT * 0.45), bgT, uTheme);
        }

        float kBot = 0.0;
        float dBot = max(0.0, botWaveY - uv.y);
        if (dBot < 0.105) {
          float qB = dBot / 0.105;
          kBot = pow(1.0 - qB * qB, 2.7) * 0.72;
        }

        // Accumulate metaball density per sorted liquid cluster, flushing whenever groupId changes
        float curGroup = -1.0;
        float f = 0.0, zW = 0.0, hW = 0.0;

        for (int i = 0; i < ${MAX_BUBBLES}; i++) {
          vec4 b = uBubbles[i];
          float r = b.z;
          if (r > 0.0001) {
            vec4 meta = uBubbleMeta[i];
            float gId = meta.w;
            if (curGroup >= -0.5 && abs(gId - curGroup) > 0.25) {
              if (abs(curGroup - uPoolGroup) < 0.25 && kBot > 0.0001) {
                f += kBot;
                zW += kBot * uPoolZ;
                hW += kBot * 0.35;
              }
              if (f > 0.001) {
                col = shadeAndMix(col, resolveField(f, zW, hW), bgT, uTheme);
              }
              f = 0.0; zW = 0.0; hW = 0.0;
            }
            curGroup = gId;

            float sy = max(0.75, 1.0 + meta.x);
            vec2 diff = vec2((uv.x - b.x) * aspect * sy, (uv.y - b.y) / sy);
            float infR = r * 2.45;
            float d2 = dot(diff, diff);
            float infR2 = infR * infR;
            if (d2 < infR2) {
              float q2 = d2 / infR2;
              float k = exp(-2.85 * q2) * (1.0 - q2) * meta.y;
              f += k;
              zW += k * b.w;
              hW += k * meta.z;
            }
          }
        }
        if (curGroup >= -0.5 && abs(curGroup - uPoolGroup) < 0.25 && kBot > 0.0001) {
          f += kBot;
          zW += kBot * uPoolZ;
          hW += kBot * 0.35;
        }
        if (f > 0.001) {
          col = shadeAndMix(col, resolveField(f, zW, hW), bgT, uTheme);
        }

        // Light triangular noise dither eliminates dark-mode 8-bit gradient banding
        float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col += dither * (1.2 / 255.0);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `;

    function compileShader(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    }

    const vs = compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;

    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

    const aPosLoc = gl.getAttribLocation(prog, 'aPos');
    const uRes = gl.getUniformLocation(prog, 'uResolution');
    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uScroll = gl.getUniformLocation(prog, 'uScroll');
    const uScrollVel = gl.getUniformLocation(prog, 'uScrollVel');
    const uTheme = gl.getUniformLocation(prog, 'uTheme');
    const uPoolGroup = gl.getUniformLocation(prog, 'uPoolGroup');
    const uPoolZ = gl.getUniformLocation(prog, 'uPoolZ');
    const uBubbles = gl.getUniformLocation(prog, 'uBubbles[0]');
    const uBubbleMeta = gl.getUniformLocation(prog, 'uBubbleMeta[0]');

    const bubbleData = new Float32Array(MAX_BUBBLES * 4);
    const metaData = new Float32Array(MAX_BUBBLES * 4);

    function resize() {
      // Scale internal WebGL resolution (0.35x-0.55x); GPU bilinear scaling keeps soft edges virtually free
      const maxDim = Math.max(state.vw, state.vh);
      const scale = Math.min(0.55, Math.max(0.35, 760 / maxDim));
      canvas.width = Math.max(1, Math.round(state.vw * scale));
      canvas.height = Math.max(1, Math.round(state.vh * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function draw() {
      bubbleData.fill(0);
      metaData.fill(0);

      const count = Math.min(state.bubbles.length, MAX_BUBBLES);
      for (let i = 0; i < count; i++) {
        const b = state.bubbles[i];
        const offset = i * 4;
        bubbleData[offset] = b.x;
        bubbleData[offset + 1] = b.y + b.bobOffset;
        bubbleData[offset + 2] = b.r;
        bubbleData[offset + 3] = b.z;
        metaData[offset] = b.stretch;
        metaData[offset + 1] = b.weight;
        metaData[offset + 2] = b.heat;
        metaData[offset + 3] = b.shaderGroup;
      }

      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(aPosLoc);
      gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, state.time);
      gl.uniform1f(uScroll, state.smoothProgress);
      gl.uniform1f(uScrollVel, state.scrollVel);
      gl.uniform1f(uTheme, state.themeCurrent);
      gl.uniform1f(uPoolGroup, state.poolGroup);
      gl.uniform1f(uPoolZ, state.poolZ);
      gl.uniform4fv(uBubbles, bubbleData);
      gl.uniform4fv(uBubbleMeta, metaData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    resize();
    return { resize, draw };
  }

  // ===========================================================================
  // 5. CANVAS 2D FALLBACK RENDERER
  // Used only on devices where WebGL is disabled or unavailable.
  // ===========================================================================

  function createCanvas2DRenderer(canvas, state) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    function toCssColor(rgb, alpha) {
      return alpha === undefined
        ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
        : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
    }

    function sampleBgColor(yNorm) {
      const pos = scrollColorPosition(yNorm, state.smoothProgress);
      const darkRgb = sampleRgbRamp(PALETTE.dark.bgTop, PALETTE.dark.bgMid, PALETTE.dark.bgBot, pos);
      const lightRgb = sampleRgbRamp(PALETTE.light.bgTop, PALETTE.light.bgMid, PALETTE.light.bgBot, pos);
      return mixRgb(darkRgb, lightRgb, state.themeCurrent);
    }

    function sampleLavaColor(yNorm) {
      const pos = scrollColorPosition(yNorm, state.smoothProgress);
      const darkRgb = sampleRgbRamp(PALETTE.dark.lavaCool, PALETTE.dark.lavaMid, PALETTE.dark.lavaWarm, pos);
      const lightRgb = sampleRgbRamp(PALETTE.light.lavaCool, PALETTE.light.lavaMid, PALETTE.light.lavaWarm, pos);
      return mixRgb(darkRgb, lightRgb, state.themeCurrent);
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(state.vw * dpr));
      canvas.height = Math.max(1, Math.round(state.vh * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawWavePool(w, h, baseFraction, waveAmp, waveSign, alpha, isTop) {
      ctx.fillStyle = toCssColor(sampleLavaColor(isTop ? 0.04 : 0.96), alpha);
      ctx.beginPath();
      ctx.moveTo(0, isTop ? 0 : h);
      const stepX = Math.max(24, w / 12);
      for (let x = 0; x <= w; x += stepX) {
        const phase = (x / w) * Math.PI * 2;
        const offset = isTop
          ? Math.cos(phase - state.time * 0.32)
          : Math.sin(phase + state.time * 0.38);
        ctx.lineTo(x, h * (baseFraction + waveAmp * offset * waveSign));
      }
      ctx.lineTo(w, isTop ? 0 : h);
      ctx.closePath();
      ctx.fill();
    }

    function draw() {
      const w = state.vw;
      const h = state.vh;

      // Scroll-reactive vertical background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0.0, toCssColor(sampleBgColor(0.0)));
      bgGrad.addColorStop(0.5, toCssColor(sampleBgColor(0.5)));
      bgGrad.addColorStop(1.0, toCssColor(sampleBgColor(1.0)));
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Soft top & bottom lava reservoirs
      drawWavePool(w, h, 0.03, 0.013, 1, 0.42, true);
      drawWavePool(w, h, 0.965, 0.015, 1, 0.48, false);

      // Draw bubbles back-to-front by continuous depth Z with blurred radial feathering
      const sorted = state.bubbles.slice().sort((a, b) => a.z - b.z);
      for (let i = 0; i < sorted.length; i++) {
        const b = sorted[i];
        if (b.weight <= 0.001) continue;
        const px = b.x * w;
        const py = (b.y + b.bobOffset) * h;
        const baseR = b.r * h;
        const blur = 1 - b.z;
        const outerR = baseR * (1 + blur * 0.45);
        const coreStop = lerp(0.84, 0.14, blur);
        const alpha = lerp(0.36, 0.72, b.z) * lerp(1.0, 0.86, state.themeCurrent) * b.weight;

        ctx.save();
        ctx.translate(px, py);
        const sy = Math.max(0.75, 1 + b.stretch);
        ctx.scale(1 / sy, sy);
        const rg = ctx.createRadialGradient(0, -outerR * 0.12, outerR * 0.08, 0, 0, outerR);
        const tint = sampleLavaColor(b.y + b.bobOffset);
        rg.addColorStop(0, toCssColor(tint, alpha));
        rg.addColorStop(coreStop, toCssColor(tint, alpha * 0.85));
        rg.addColorStop(1, toCssColor(tint, 0));
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(0, 0, outerR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    resize();
    return { resize, draw };
  }

  // ===========================================================================
  // 6. MAIN INITIALIZER & SIMULATION ORCHESTRATION
  // ===========================================================================

  function initLavaLampBackground() {
    const container = document.getElementById('dynamic-gradient-bg');
    const canvas = document.getElementById('lava-canvas');
    const fallbackBase = document.getElementById('dynamic-bg-base');
    if (!container || !canvas) return null;

    const reduceMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let isReducedMotion = Boolean(reduceMotionQuery && reduceMotionQuery.matches);
    const linkMgr = createLinkManager();

    const initialScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    const state = {
      vw: container.clientWidth || window.innerWidth || 1280,
      vh: container.clientHeight || window.innerHeight || 800,
      aspect: 1.6,
      sizeScale: 1.0,
      themeTarget: document.documentElement.getAttribute('data-theme') === 'light' ? 1 : 0,
      themeCurrent: document.documentElement.getAttribute('data-theme') === 'light' ? 1 : 0,
      scrollY: initialScrollY,
      smoothScrollY: initialScrollY,
      prevSmoothScrollY: initialScrollY,
      scrollProgress: 0,
      smoothProgress: 0,
      scrollVel: 0,
      scrollEnergy: 0,
      time: 0,
      rafId: null,
      lastTs: 0,
      isHidden: document.visibilityState === 'hidden',
      poolGroup: -1,
      poolZ: 0.54,
      bubbles: []
    };

    function updateViewportMetrics() {
      const w = container.clientWidth || window.innerWidth || 1280;
      const h = container.clientHeight || window.innerHeight || 800;
      state.vw = Math.max(1, w);
      state.vh = Math.max(1, h);
      state.aspect = state.vw / state.vh;
      state.sizeScale = Math.min(1.0, state.aspect * 1.12);
    }

    function assignSortedShaderGroups() {
      const clusters = linkMgr.buildClusters(state.bubbles);
      const grouped = clusters.map((members) => {
        members.sort((a, b) => a.z - b.z);
        return { avgZ: clusterAvgZ(members), members };
      });

      grouped.sort((a, b) => a.avgZ - b.avgZ);

      state.poolGroup = -1;
      state.poolZ = 0.54;

      const sortedBubbles = [];
      for (let gIdx = 0; gIdx < grouped.length; gIdx++) {
        const members = grouped[gIdx].members;
        if (clusterHasPool(members)) {
          state.poolGroup = gIdx;
          let sumZ = 0;
          let countZ = 0;
          for (let m = 0; m < members.length; m++) {
            if (members[m].isPool) {
              sumZ += members[m].z;
              countZ++;
            }
          }
          if (countZ > 0) state.poolZ = sumZ / countZ;
        }
        for (let m = 0; m < members.length; m++) {
          members[m].shaderGroup = gIdx;
          sortedBubbles.push(members[m]);
        }
      }
      state.bubbles = sortedBubbles;
    }

    function seedInitialBubbles() {
      const limits = getBubbleLimits(state.vw, state.sizeScale);
      const asp = Math.max(0.45, state.aspect);
      linkMgr.reset();
      state.bubbles = [];

      // 1. Seed anchored bottom pool domes fused continuously across the floor
      const isMobile = state.vw <= 768;
      const poolXs = limits.poolCount === 2 ? [0.28, 0.72] : [0.21, 0.51, 0.80];
      const poolDomes = [];
      for (let p = 0; p < poolXs.length; p++) {
        const px = clamp(poolXs[p] + randomRange(-0.035, 0.035), 0.14, 0.86);
        const py = randomRange(0.950, 0.985);
        const pr = randomRange(limits.minSplitR * 1.15, limits.maxR * 0.88);
        const dome = createBubble(linkMgr, limits, {
          isPool: true,
          x: px,
          y: py,
          poolAnchorX: px,
          poolAnchorY: py,
          r: pr,
          restR: pr,
          z: 0.54,
          zAmp: 0,
          vx: 0,
          vy: 0,
          heat: randomRange(0.25, 0.60),
          splitCooldown: randomRange(1.5, 4.5),
          mergeCooldown: 0
        });
        poolDomes.push(dome);
        state.bubbles.push(dome);
      }
      // Permanently link every pair of pool domes into one seamless molten reservoir cluster
      for (let i = 0; i < poolDomes.length; i++) {
        for (let j = i + 1; j < poolDomes.length; j++) {
          linkMgr.addLink(poolDomes[i].id, poolDomes[j].id);
        }
      }

      // Start with an active bud already stretching upward off the bottom pool
      const hostIdx = Math.min(poolDomes.length - 1, isMobile ? 0 : 1);
      const hostDome = poolDomes[hostIdx];
      const budR = randomRange(limits.minR * 1.35, limits.minSplitR * 1.05);
      const budX = clamp(hostDome.x + randomRange(-0.04, 0.04) / asp, 0.12, 0.88);
      const budY = hostDome.y - (hostDome.r + budR) * 0.58;
      const initialBud = createBubble(linkMgr, limits, {
        x: budX,
        y: budY,
        r: budR,
        z: hostDome.z,
        vx: randomRange(-0.004, 0.004),
        vy: -randomRange(0.020, 0.028),
        heat: randomRange(0.55, 0.88),
        splitCooldown: randomRange(5.0, 9.0),
        mergeCooldown: randomRange(6.0, 9.5)
      });
      initialBud.zAmp = 0;
      state.bubbles.push(initialBud);
      linkMgr.addLink(hostDome.id, initialBud.id);

      // Creates a connected multi-lobe lava cluster at shared depth so blobs start organically fused
      function addCluster(cx, cy, zDepth, baseR, lobeCount, diverging) {
        const zAmp = randomRange(0.08, 0.16);
        const zFreq = randomRange(0.08, 0.14);
        const zPhase = randomRange(0, Math.PI * 2);
        const heat = (cy > 0.5 ? 1 : -1) * randomRange(0.35, 0.78);
        const vy = -heat * randomRange(0.012, 0.020);
        const vx = randomRange(-0.004, 0.004);
        const angle = randomRange(-Math.PI * 0.45, Math.PI * 0.45) - Math.PI * 0.5;
        const mergeCd = diverging ? randomRange(6.5, 10.0) : randomRange(1.5, 3.5);

        const mainR = clamp(baseR * randomRange(0.78, 0.96), limits.minR, limits.maxR * 0.95);
        const main = createBubble(linkMgr, limits, {
          x: cx, y: cy, r: mainR, z: zDepth, vx, vy, heat,
          splitCooldown: randomRange(4.0, 9.0), mergeCooldown: mergeCd
        });
        main.zAmp = zAmp;
        main.zFreq = zFreq;
        main.zPhase = zPhase;
        state.bubbles.push(main);

        for (let k = 1; k < lobeCount; k++) {
          const lobeScale = k === 1 ? randomRange(0.55, 0.74) : randomRange(0.38, 0.56);
          const lobeR = clamp(baseR * lobeScale, limits.minR * 0.85, limits.maxR * 0.80);
          // Second shoulder angles roughly across/opposite first bud for organic 3-lobe shapes
          const lobeAngle = k === 1
            ? angle
            : angle + Math.PI * randomRange(0.65, 1.15) * (Math.random() < 0.5 ? 1 : -1);
          const dist = (mainR + lobeR) * randomRange(0.54, 0.76);
          const lx = clamp(cx + (Math.cos(lobeAngle) * dist) / asp, 0.08, 0.92);
          const ly = clamp(cy + Math.sin(lobeAngle) * dist, 0.06, 0.82);

          // Diverging clusters stretch into necks; coalescing ones curl gently together
          const drift = (diverging ? 1 : -0.4) * randomRange(0.005, 0.010);
          const lobe = createBubble(linkMgr, limits, {
            x: lx,
            y: ly,
            r: lobeR,
            z: zDepth,
            vx: vx + (Math.cos(lobeAngle) * drift) / asp,
            vy: vy + Math.sin(lobeAngle) * drift,
            heat: clamp(heat + (diverging ? randomRange(-0.25, 0.35) : 0), -1, 1),
            splitCooldown: randomRange(6.0, 11.0),
            mergeCooldown: mergeCd
          });
          lobe.zAmp = zAmp;
          lobe.zFreq = zFreq;
          lobe.zPhase = zPhase;
          state.bubbles.push(lobe);
          linkMgr.addLink(main.id, lobe.id);
        }
      }

      // 2. Seed distinct floating multi-lobe clusters well clear of pool depth (0.54)
      const baseMid = (limits.minSplitR + limits.maxR) * 0.52;
      addCluster(randomRange(0.66, 0.84), randomRange(0.40, 0.62), randomRange(0.78, 0.88), baseMid * 1.05, isMobile ? 2 : 3, true);
      addCluster(randomRange(0.18, 0.38), randomRange(0.56, 0.74), randomRange(0.66, 0.74), baseMid * 0.96, 2, false);
      addCluster(randomRange(0.22, 0.46), randomRange(0.18, 0.36), randomRange(0.20, 0.30), baseMid * 1.06, 2, true);
      if (!isMobile) {
        addCluster(randomRange(0.70, 0.86), randomRange(0.16, 0.32), randomRange(0.36, 0.44), baseMid * 0.88, 2, false);
      }

      // Add varied free droplets weaving between clusters
      state.bubbles.push(createBubble(linkMgr, limits, {
        x: randomRange(0.44, 0.58),
        y: randomRange(0.34, 0.52),
        r: randomRange(limits.minR * 1.1, limits.minR * 1.55),
        z: 0.12
      }));

      assignSortedShaderGroups();
    }

    // Moves bubbles by thermal buoyancy, gentle wander, smoothed scroll parallax, and Z oscillation
    function advanceBubbleMotion(dt, limits, aspect) {
      state.themeCurrent = lerp(state.themeCurrent, state.themeTarget, Math.min(1, dt * 5.2));
      state.smoothProgress = lerp(state.smoothProgress, state.scrollProgress, Math.min(1, dt * 6.5));

      // Low-pass filter scrollY so mouse-wheel ticks and scrollbar drags glide smoothly instead of jumping
      state.smoothScrollY = lerp(state.smoothScrollY, state.scrollY, Math.min(1, dt * 8.5));
      const smoothDeltaY = state.smoothScrollY - state.prevSmoothScrollY;
      state.prevSmoothScrollY = state.smoothScrollY;
      const vScrollNorm = clamp(smoothDeltaY / Math.max(400, state.vh), -0.025, 0.025);
      state.scrollVel = lerp(state.scrollVel, vScrollNorm / Math.max(dt, 0.008), Math.min(1, dt * 8));
      state.scrollEnergy = clamp(state.scrollEnergy * Math.exp(-dt * 2.4) + Math.abs(vScrollNorm) * 4.5, 0, 1.0);

      for (let i = 0; i < state.bubbles.length; i++) {
        const b = state.bubbles[i];
        b.splitCooldown = Math.max(0, b.splitCooldown - dt * (1 + state.scrollEnergy * 1.1));
        b.mergeCooldown = Math.max(0, b.mergeCooldown - dt);

        if (b.isPool) {
          // Bottom pool domes stay anchored to the floor while undulating, swaying, and stretching like lava
          b.desiredZ = clamp(b.zBase + Math.sin(state.time * b.zFreq + b.zPhase) * b.zAmp, 0.06, 0.94);
          b.z = lerp(b.z, b.desiredZ, Math.min(1, dt * 1.2));

          if (!b.rMorph && !b.isAbsorbing) {
            b.r = lerp(b.r, b.restR, Math.min(1, dt * 0.14));
          }

          const heave = Math.sin(state.time * b.wobbleFreq * 0.72 + b.wobblePhase) * 0.018
            + Math.cos(state.time * b.wanderFreq * 0.85 + b.wanderPhase) * 0.009;
          const sway = Math.sin(state.time * b.wanderFreq * 0.65 + b.wanderPhase) * 0.045;
          const targetX = clamp(b.poolAnchorX + sway, 0.10, 0.90);
          const targetY = clamp(b.poolAnchorY + heave, 0.92, 1.035);
          b.vx = (targetX - b.x) * 2.5;
          b.vy = (targetY - b.y) * 2.5;
          b.x = lerp(b.x, targetX, Math.min(1, dt * 1.4));
          b.y = lerp(b.y, targetY, Math.min(1, dt * 1.6));

          b.heat = clamp(0.32 + Math.sin(state.time * 0.25 + b.wanderPhase) * 0.22, 0.05, 0.85);

          // Fluid scroll slosh and vertical stretch/squash along the anchored bottom mounds
          b.bobVel += (-vScrollNorm * 0.24) - b.bobOffset * 14.0 * dt;
          b.bobVel *= Math.exp(-dt * 4.5);
          b.bobOffset = clamp(b.bobOffset + b.bobVel * dt, -0.024, 0.024);

          const targetStretch = clamp(
            Math.sin(state.time * b.wobbleFreq + b.wobblePhase) * 0.20 + Math.abs(b.bobVel) * 0.9 + 0.06,
            -0.22,
            0.34
          );
          b.stretch = lerp(b.stretch, targetStretch, Math.min(1, dt * 2.2));
          continue;
        }

        // Compute target depth oscillation and advance Z smoothly
        b.desiredZ = clamp(b.zBase + Math.sin(state.time * b.zFreq + b.zPhase) * b.zAmp, 0.06, 0.94);
        b.z += clamp((b.desiredZ - b.z) * Math.min(1, dt * 1.45), -dt * 0.35, dt * 0.35);

        // Thermal convection: warm up near bottom pool, cool down near top meniscus
        if (b.y > 0.83) {
          b.heat += dt * 0.24 * Math.min(1.5, (b.y - 0.80) * 3.5);
        } else if (b.y < 0.26) {
          b.heat -= dt * 0.24 * Math.min(1.5, (0.30 - b.y) * 3.5);
        }
        b.heat = clamp(b.heat + Math.sin(state.time * 0.13 + b.wanderPhase) * 0.02 * dt, -1.0, 1.0);

        const targetVy = -b.heat * (0.015 + 0.012 * (b.r / limits.maxR));
        b.vy = lerp(b.vy, targetVy, Math.min(1, dt * 0.65));

        const wanderAx = Math.sin(state.time * b.wanderFreq + b.wanderPhase) * 0.0045;
        const scrollEddy = Math.sin(b.wobblePhase * 1.7 + b.y * 5.0) * Math.abs(vScrollNorm) * 0.045;
        b.vx = clamp((b.vx + wanderAx * dt + scrollEddy) * Math.exp(-dt * 1.6), -0.025, 0.025);

        // Gentle parallax keeps foreground drops responsive to page scroll without sudden shifts
        const parallax = 0.06 + 0.16 * b.z;
        b.y += b.vy * dt - vScrollNorm * parallax;
        b.x += b.vx * dt;

        // Soft fluid bobbing spring driven by smoothed scroll delta
        b.bobVel += (-vScrollNorm * (0.14 + 0.18 * b.z)) - b.bobOffset * 14.0 * dt;
        b.bobVel *= Math.exp(-dt * 4.5);
        b.bobOffset = clamp(b.bobOffset + b.bobVel * dt, -0.022, 0.022);

        // Subtle squash & stretch from vertical motion and scroll bob
        const targetStretch = clamp(
          Math.abs(b.vy) * 4.5 + Math.abs(b.bobVel) * 0.75 + Math.sin(state.time * b.wobbleFreq + b.wobblePhase) * 0.07,
          -0.25,
          0.30
        );
        b.stretch = lerp(b.stretch, targetStretch, Math.min(1, dt * 2.4));

        // Soft horizontal boundary bounce
        const xPad = clamp((b.r / aspect) * 0.55, 0.03, 0.14);
        if (b.x < xPad) {
          b.x = xPad;
          b.vx = Math.abs(b.vx) * 0.65 + 0.002;
        } else if (b.x > 1 - xPad) {
          b.x = 1 - xPad;
          b.vx = -Math.abs(b.vx) * 0.65 - 0.002;
        }

        // Seamless vertical wrap outside full stretched shader reach so blobs never pop at screen edges
        const wrapPad = Math.max(0.26, b.r * 3.25);
        if (b.y < -wrapPad) {
          b.y = 1 + wrapPad;
          b.heat = randomRange(0.3, 0.85);
          linkMgr.clearForBubble(b.id);
        } else if (b.y > 1 + wrapPad) {
          b.y = -wrapPad;
          b.heat = -randomRange(0.3, 0.85);
          linkMgr.clearForBubble(b.id);
        }
      }
    }

    // Keeps liquid neck links consistent: strengthens overlaps, frees separated tails, links new approaches
    function updateNeckLinks(limits, aspect) {
      const bubbles = state.bubbles;
      const initialClusters = linkMgr.buildClusters(bubbles);
      const initialClusterOf = linkMgr.mapClustersById(initialClusters);

      // 1. Link close overlapping neighbors in the same cluster so uncoupling a third tail never splits them
      for (let i = 0; i < bubbles.length; i++) {
        const a = bubbles[i];
        for (let j = i + 1; j < bubbles.length; j++) {
          const b = bubbles[j];
          if (initialClusterOf.get(a.id) === initialClusterOf.get(b.id) && !linkMgr.hasLink(a.id, b.id)) {
            if (Math.abs(a.z - b.z) <= 0.08 && bubbleDistance(a, b, aspect) < (a.r + b.r) * 2.75) {
              linkMgr.addLink(a.id, b.id);
            }
          }
        }
      }

      // 2. Disconnect stretched tails only after outer halos have parted
      for (let i = 0; i < bubbles.length; i++) {
        const a = bubbles[i];
        for (let j = i + 1; j < bubbles.length; j++) {
          const b = bubbles[j];
          if (a.isPool && b.isPool) continue; // Anchored bottom pool domes stay permanently fused
          if (!linkMgr.hasLink(a.id, b.id)) continue;
          const stretchPad = Math.max(0, a.stretch, b.stretch);
          if (bubbleDistance(a, b, aspect) > (a.r + b.r) * (2.91 + stretchPad * 0.65)) {
            linkMgr.removeLink(a.id, b.id);
            // Once a fresh bud completely parts from every pool dome, let it wander into foreground or background
            if (a.isPool !== b.isPool) {
              const floater = a.isPool ? b : a;
              let stillOnPool = false;
              for (let k = 0; k < bubbles.length; k++) {
                if (bubbles[k].isPool && linkMgr.hasLink(floater.id, bubbles[k].id)) {
                  stillOnPool = true;
                  break;
                }
              }
              if (!stillOnPool) {
                floater.zBase = clamp(floater.z + randomRange(-0.26, 0.26), 0.16, 0.84);
                floater.zAmp = randomRange(0.09, 0.20);
              }
            }
          }
        }
      }

      // 3. Link approaching close-Z bubbles just before outer halos kiss, verifying no 3rd-cluster swap occurs
      const activeClusters = linkMgr.buildClusters(bubbles);
      const clusterOf = linkMgr.mapClustersById(activeClusters);

      for (let i = 0; i < bubbles.length; i++) {
        const a = bubbles[i];
        for (let j = i + 1; j < bubbles.length; j++) {
          const b = bubbles[j];
          const clusterA = clusterOf.get(a.id);
          const clusterB = clusterOf.get(b.id);
          if (clusterA === clusterB) continue;

          const poolClusterA = clusterHasPool(clusterA);
          const poolClusterB = clusterHasPool(clusterB);
          // Rising buds tethered to the pool should not pull passing mid-screen clusters into the pool group
          if (!(a.isPool || b.isPool) && (poolClusterA || poolClusterB)) continue;

          const touchesPool = a.isPool !== b.isPool;
          if (touchesPool) {
            const floatCluster = a.isPool ? clusterB : clusterA;
            const floater = a.isPool ? b : a;
            if (floatCluster.length !== 1 || (floater.vy < -0.008 && floater.heat >= 0.35)) continue;
          }

          const dist = bubbleDistance(a, b, aspect);
          const sumR = a.r + b.r;
          const combinedR = Math.hypot(a.r, b.r);
          const maxJoinR = touchesPool ? limits.maxR * 1.45 : limits.maxR;
          const maxJoinZ = touchesPool ? 0.09 : 0.06;
          const cooldownReady = touchesPool
            ? (a.isPool ? b.mergeCooldown : a.mergeCooldown) <= 0
            : (a.mergeCooldown <= 0 && b.mergeCooldown <= 0);

          if (
            !a.absorbing && !a.isAbsorbing && !a.fadeIn && !a.rMorph &&
            !b.absorbing && !b.isAbsorbing && !b.fadeIn && !b.rMorph &&
            dist >= sumR * 2.05 &&
            dist <= sumR * 2.48 &&
            Math.abs(a.z - b.z) <= maxJoinZ &&
            cooldownReady &&
            combinedR <= maxJoinR &&
            canClustersJoin(clusterA, clusterB, activeClusters, aspect)
          ) {
            linkMgr.addLink(a.id, b.id);
            if (touchesPool) {
              const pool = a.isPool ? a : b;
              const floater = a.isPool ? b : a;
              floater.zBase = pool.z;
              floater.zAmp = 0;
            }
            const merged = clusterA.concat(clusterB);
            const idxA = activeClusters.indexOf(clusterA);
            if (idxA >= 0) activeClusters[idxA] = merged;
            const idxB = activeClusters.indexOf(clusterB);
            if (idxB >= 0) activeClusters.splice(idxB, 1);
            for (let k = 0; k < merged.length; k++) {
              clusterOf.set(merged[k].id, merged);
            }
          }
        }
      }
    }

    function findBubbleById(id) {
      for (let i = 0; i < state.bubbles.length; i++) {
        if (state.bubbles[i].id === id) return state.bubbles[i];
      }
      return null;
    }

    // Smoothly advances split fade-ins and merge absorptions so center density never snaps
    function updateBubbleMorphs(dt, limits) {
      for (let i = state.bubbles.length - 1; i >= 0; i--) {
        const b = state.bubbles[i];

        // 1. Ease parent radius down slowly while daughter emerges
        if (b.rMorph) {
          b.rMorph.elapsed += dt;
          const t = clamp(b.rMorph.elapsed / b.rMorph.duration, 0, 1);
          const s = t * t * (3 - 2 * t);
          b.r = lerp(b.rMorph.startR, b.rMorph.endR, s);
          if (t >= 1) b.rMorph = null;
        }

        // 2. Fade daughter kernel weight smoothly from 0 -> 1 so center field doesn't jump 1 -> 2
        if (b.fadeIn) {
          b.fadeIn.elapsed += dt;
          const t = clamp(b.fadeIn.elapsed / b.fadeIn.duration, 0, 1);
          const s = t * t * (3 - 2 * t);
          b.weight = s;
          b.heat = lerp(b.fadeIn.startHeat, b.fadeIn.targetHeat, s);
          if (t >= 1) {
            b.weight = 1;
            b.fadeIn = null;
          }
        }

        // 3. Fade guest weight 1 -> 0 while easing concentrically and growing host radius seamlessly
        if (b.absorbing) {
          const target = findBubbleById(b.absorbing.targetId);
          if (!target || !linkMgr.hasLink(b.id, target.id)) {
            if (target) {
              target.r = b.absorbing.endTargetR;
              target.isAbsorbing = false;
            }
            // If interrupted while offscreen (e.g., host wrapped), remove quietly instead of flashing back in
            if (b.y < -0.22 || b.y > 1.22) {
              linkMgr.clearForBubble(b.id);
              state.bubbles.splice(i, 1);
            } else {
              b.absorbing = null;
              b.weight = 1;
            }
            continue;
          }

          b.absorbing.elapsed += dt;
          const t = clamp(b.absorbing.elapsed / b.absorbing.duration, 0, 1);
          const s = t * t * (3 - 2 * t);
          const maxHostR = target.isPool ? limits.maxR * 1.35 : limits.maxR;

          b.weight = 1 - s;
          target.r = Math.min(maxHostR, lerp(b.absorbing.startTargetR, b.absorbing.endTargetR, s));

          const pull = Math.min(1, dt * 3.0);
          b.x = lerp(b.x, target.x, pull);
          b.y = lerp(b.y, target.y, pull);
          b.z = lerp(b.z, target.z, pull);
          b.vx = target.vx;
          b.vy = target.vy;

          if (t >= 1) {
            if (!target.isPool) {
              const areaSub = b.r * b.r;
              const areaHost = target.r * target.r;
              const wSub = areaSub / Math.max(1e-6, areaSub + areaHost);
              const wHost = 1 - wSub;

              target.vx = b.vx * wSub + target.vx * wHost;
              target.vy = b.vy * wSub + target.vy * wHost;
              target.heat = b.heat * wSub + target.heat * wHost;
              target.zBase = clamp(b.zBase * wSub + target.zBase * wHost, 0.12, 0.88);
              target.splitCooldown = randomRange(4.5, 8.5);
              target.mergeCooldown = 3.0;
            } else {
              target.splitCooldown = randomRange(1.2, 3.2);
              target.mergeCooldown = 0.8;
            }
            target.r = b.absorbing.endTargetR;
            target.isAbsorbing = false;

            linkMgr.transferLinks(b.id, target.id);
            state.bubbles.splice(i, 1);
          }
        }
      }
    }

    // Attracts and blends linked drops together until close, then starts seamless weight absorption
    function mergeLinkedBubbles(dt, limits, aspect) {
      const poolSynced = new Set();
      const maxSyncStep = dt * 0.35;

      for (let i = state.bubbles.length - 1; i >= 0; i--) {
        const a = state.bubbles[i];
        if (!a || a.absorbing || a.isAbsorbing || a.fadeIn || a.rMorph) continue;

        for (let j = i - 1; j >= 0; j--) {
          const b = state.bubbles[j];
          if (!b || !linkMgr.hasLink(a.id, b.id)) continue;
          if (a.isPool && b.isPool) continue;

          const dx = (b.x - a.x) * aspect;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const sumR = a.r + b.r;
          const combinedR = Math.hypot(a.r, b.r);
          const touchesPool = a.isPool !== b.isPool;

          // Harmonize depths while attached so connecting necks stay evenly blurred and unlinking never jumps order
          const syncReach = sumR * (2.96 + Math.max(0, a.stretch, b.stretch) * 0.65);
          if (dist < syncReach) {
            if (touchesPool) {
              const pool = a.isPool ? a : b;
              const floater = a.isPool ? b : a;
              if (!poolSynced.has(floater.id)) {
                poolSynced.add(floater.id);
                const zSync = Math.min(1, dt * (floater.mergeCooldown <= 0 ? 3.2 : 2.8));
                floater.z += clamp((pool.z - floater.z) * zSync, -maxSyncStep, maxSyncStep);
                if (floater.mergeCooldown <= 0) {
                  floater.zBase = lerp(floater.zBase, pool.z, zSync * 0.5);
                }
              }
            } else {
              const avgZ = (a.z + b.z) * 0.5;
              const zRate = (a.mergeCooldown <= 0 && b.mergeCooldown <= 0) ? 3.2 : 1.8;
              const zSync = Math.min(1, dt * zRate);
              a.z += clamp((avgZ - a.z) * zSync, -maxSyncStep, maxSyncStep);
              b.z += clamp((avgZ - b.z) * zSync, -maxSyncStep, maxSyncStep);
              a.zBase = lerp(a.zBase, avgZ, zSync * 0.5);
              b.zBase = lerp(b.zBase, avgZ, zSync * 0.5);
            }
          }

          const maxCombineR = touchesPool ? limits.maxR * 1.45 : limits.maxR;
          const cooldownBlocked = touchesPool
            ? (a.isPool ? b.mergeCooldown : a.mergeCooldown) > 0
            : (a.mergeCooldown > 0 || b.mergeCooldown > 0);
          if (
            b.absorbing || b.isAbsorbing || b.fadeIn || b.rMorph ||
            dist >= sumR * 1.65 || cooldownBlocked || combinedR > maxCombineR
          ) {
            continue;
          }

          // Gentle surface-tension drift once halos overlap (keeps merging slow & glassy rather than snapping)
          if (dist > 0.0001 && (state.bubbles.length > limits.minBubbles || dist < sumR * 0.85)) {
            const overlap = clamp(1.65 - dist / Math.max(0.001, sumR), 0, 1.1);
            const pull = (0.002 + overlap * 0.007 + state.scrollEnergy * 0.004) * dt;

            if (touchesPool) {
              // Draw only the descending drop into the anchored bottom pool dome
              const pool = a.isPool ? a : b;
              const guest = a.isPool ? b : a;
              const gx = (pool.x - guest.x) * aspect;
              const gy = (pool.y - pool.r * 0.12) - guest.y;
              const gDist = Math.max(0.0001, Math.hypot(gx, gy));
              guest.vx += (gx / gDist / aspect) * pull * 1.6;
              guest.vy += (gy / gDist) * pull * 1.6;

              if (dist < sumR * 0.65) {
                const drawIn = Math.min(1, dt * 0.70);
                guest.x = lerp(guest.x, pool.x, drawIn);
                guest.y = lerp(guest.y, pool.y, drawIn);
                guest.vx = lerp(guest.vx, pool.vx, drawIn);
                guest.vy = lerp(guest.vy, pool.vy, drawIn);
              }
            } else {
              const nx = dx / dist;
              const ny = dy / dist;
              a.vx += (nx / aspect) * pull;
              a.vy += ny * pull;
              b.vx -= (nx / aspect) * pull;
              b.vy -= ny * pull;

              // Ease centers and velocities softly toward their shared area-weighted centroid
              if (dist < sumR * 0.65) {
                const drawIn = Math.min(1, dt * 0.70);
                const areaA = a.r * a.r;
                const areaB = b.r * b.r;
                const wA = areaA / (areaA + areaB);
                const cx = lerp(b.x, a.x, wA);
                const cy = lerp(b.y, a.y, wA);
                const sharedVx = lerp(b.vx, a.vx, wA);
                const sharedVy = lerp(b.vy, a.vy, wA);
                a.x = lerp(a.x, cx, drawIn);
                a.y = lerp(a.y, cy, drawIn);
                b.x = lerp(b.x, cx, drawIn);
                b.y = lerp(b.y, cy, drawIn);
                a.vx = lerp(a.vx, sharedVx, drawIn);
                a.vy = lerp(a.vy, sharedVy, drawIn);
                b.vx = lerp(b.vx, sharedVx, drawIn);
                b.vy = lerp(b.vy, sharedVy, drawIn);
              }
            }
          }

          // Once coalesced inside 0.35 * sumR and Z-aligned, smoothly absorb guest drop into host
          if (dist < sumR * 0.35 && Math.abs(a.z - b.z) < 0.03) {
            const host = a.isPool ? a : (b.isPool ? b : (a.r >= b.r ? a : b));
            const guest = host === a ? b : a;
            const maxHostR = host.isPool ? limits.maxR * 1.35 : limits.maxR;
            guest.absorbing = {
              targetId: host.id,
              startTargetR: host.r,
              endTargetR: Math.min(maxHostR, solveCombinedRadius(guest.r, host.r)),
              elapsed: 0,
              duration: 1.4
            };
            host.isAbsorbing = true;
            break;
          }
        }
      }
    }

    function splitBubble(idx, limits, aspect) {
      const b = state.bubbles[idx];
      if (
        !b || b.splitCooldown > 0 || b.r < limits.minSplitR ||
        b.absorbing || b.isAbsorbing || b.fadeIn || b.rMorph ||
        state.bubbles.length >= limits.maxBubbles
      ) {
        return false;
      }

      // Compute final daughter radii whose combined field matches parent's exact contour size
      const splitRatio = b.isPool ? randomRange(0.22, 0.32) : randomRange(0.28, 0.38);
      const origR = b.r;
      const rawR1 = origR * Math.sqrt(1 - splitRatio);
      const rawR2 = origR * Math.sqrt(splitRatio);
      const matchedR = solveCombinedRadius(rawR1, rawR2);
      const scaleFix = matchedR > 0.0001 ? (origR / matchedR) : 1.0;

      const newParentR = b.isPool
        ? Math.max(rawR1 * scaleFix, b.restR * 0.84)
        : rawR1 * scaleFix;
      const daughterR = rawR2 * scaleFix;
      if (daughterR < limits.minR * 0.75) return false;

      // Bottom pool domes always bud warm lava upward; floating blobs split along convection axis
      const dirY = b.isPool ? -1 : (b.vy <= 0 ? -1 : 1);
      const angle = b.isPool
        ? (-Math.PI * 0.5 + randomRange(-0.55, 0.55))
        : ((dirY < 0 ? -Math.PI * 0.5 : Math.PI * 0.5) + randomRange(-0.42, 0.42));
      const ux = Math.cos(angle) / Math.max(0.45, aspect);
      const uy = Math.sin(angle);
      const sepSpeed = b.isPool
        ? randomRange(0.021, 0.027)
        : randomRange(0.009, 0.013) * (1 + state.scrollEnergy * 0.25);

      b.rMorph = { startR: origR, endR: newParentR, elapsed: 0, duration: 2.0 };
      b.splitCooldown = randomRange(6.5, 11.0);
      b.mergeCooldown = b.isPool ? 0.5 : 9.5;

      const daughter = createBubble(linkMgr, limits, {
        x: b.x,
        y: b.y,
        r: daughterR,
        z: b.z,
        vx: (b.isPool ? 0 : b.vx) + ux * sepSpeed,
        vy: (b.isPool ? 0 : b.vy) + uy * sepSpeed,
        heat: b.heat,
        weight: 0,
        splitCooldown: randomRange(8.0, 13.0),
        mergeCooldown: 9.5
      });

      // Match stretch/shape & heat on frame 0 and ramp daughter weight 0 -> 1 over 2.0s to prevent flash pops
      daughter.prevZ = b.z;
      daughter.stretch = b.stretch;
      daughter.wobblePhase = b.wobblePhase;
      daughter.fadeIn = {
        elapsed: 0,
        duration: 2.0,
        startHeat: b.heat,
        targetHeat: b.isPool ? randomRange(0.50, 0.90) : clamp(b.heat - dirY * 0.55, -1, 1)
      };

      daughter.zBase = b.zBase;
      daughter.zPhase = b.zPhase;
      daughter.zFreq = b.zFreq;
      daughter.zAmp = b.zAmp;

      if (!b.isPool) {
        b.vx -= ux * sepSpeed * 0.45;
        b.vy -= uy * sepSpeed * 0.45;
      }

      state.bubbles.push(daughter);
      linkMgr.addLink(b.id, daughter.id);
      return true;
    }

    function maybeSplitOneBubble(dt, limits, aspect) {
      if (state.bubbles.length >= limits.maxBubbles) return;

      const clusters = linkMgr.buildClusters(state.bubbles);
      const clusterOf = linkMgr.mapClustersById(clusters);

      let floatingCount = 0;
      for (let i = 0; i < state.bubbles.length; i++) {
        if (!state.bubbles[i].isPool) floatingCount++;
      }

      for (let i = 0; i < state.bubbles.length; i++) {
        const b = state.bubbles[i];
        if (b.r < limits.minSplitR || b.splitCooldown > 0 || b.absorbing || b.isAbsorbing || b.fadeIn || b.rMorph) {
          continue;
        }
        // Let a fresh pool bud finish separating from the bottom reservoir before splitting on its own
        if (!b.isPool && clusterHasPool(clusterOf.get(b.id))) continue;

        const sizeFactor = (b.r - limits.minSplitR) / Math.max(0.01, limits.maxR - limits.minSplitR);
        const popNeed = state.bubbles.length < limits.minBubbles ? 0.35 : 0.08;
        const poolBonus = b.isPool ? (floatingCount < limits.minBubbles - 2 ? 0.36 : 0.16) : 0;
        const chance = (popNeed + poolBonus + sizeFactor * 0.28 + state.scrollEnergy * 0.25) * dt;
        if (Math.random() < chance && splitBubble(i, limits, aspect)) {
          break; // Limit to at most one split per frame
        }
      }
    }

    function stabilizeOverlappingDepths(dt, aspect) {
      const clusters = linkMgr.buildClusters(state.bubbles);
      if (clusters.length < 2) return;

      // Two cluster-level passes keep overlapping groups separated in Z without twisting internal necks
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < clusters.length; i++) {
          for (let j = i + 1; j < clusters.length; j++) {
            if (!clustersOverlap(clusters[i], clusters[j], aspect)) continue;
            const iPool = clusterHasPool(clusters[i]);
            const jPool = clusterHasPool(clusters[j]);
            if (iPool !== jPool && !shouldGuardPoolOverlap(iPool ? clusters[i] : clusters[j], iPool ? clusters[j] : clusters[i], aspect)) {
              continue;
            }
            enforceClusterDepthGap(clusters[i], clusters[j], dt);
          }
        }
      }
    }

    function stepPhysics(dt) {
      const limits = getBubbleLimits(state.vw, state.sizeScale);
      const aspect = Math.max(0.35, state.aspect);

      // Snapshot previous rendered Z before any morph/motion updates
      for (let i = 0; i < state.bubbles.length; i++) {
        state.bubbles[i].prevZ = state.bubbles[i].z;
      }

      updateBubbleMorphs(dt, limits);
      advanceBubbleMotion(dt, limits, aspect);
      updateNeckLinks(limits, aspect);
      mergeLinkedBubbles(dt, limits, aspect);
      maybeSplitOneBubble(dt, limits, aspect);
      stabilizeOverlappingDepths(dt, aspect);
      assignSortedShaderGroups();
    }

    // Boot state and select preferred GPU renderer (falling back to Canvas 2D)
    updateViewportMetrics();
    seedInitialBubbles();

    const renderer = createWebGLRenderer(canvas, state) || createCanvas2DRenderer(canvas, state);
    if (!renderer) return null;

    if (fallbackBase) {
      fallbackBase.style.opacity = '0';
    }

    function renderStaticThemeOrScroll() {
      state.smoothProgress = state.scrollProgress;
      state.themeCurrent = state.themeTarget;
      renderer.draw();
    }

    function frameLoop(ts) {
      if (state.isHidden) {
        state.rafId = null;
        return;
      }
      if (!state.lastTs) state.lastTs = ts;

      const elapsedMs = ts - state.lastTs;
      if (elapsedMs >= TARGET_FRAME_MS) {
        const dt = clamp(elapsedMs / 1000, 0.001, 0.05);
        state.lastTs = ts;
        state.time += dt;
        stepPhysics(dt);
        renderer.draw();
      }

      state.rafId = window.requestAnimationFrame(frameLoop);
    }

    function startLoop() {
      if (isReducedMotion) {
        renderStaticThemeOrScroll();
        return;
      }
      if (!state.rafId && !state.isHidden) {
        state.lastTs = performance.now();
        state.rafId = window.requestAnimationFrame(frameLoop);
      }
    }

    window.addEventListener('resize', () => {
      updateViewportMetrics();
      renderer.resize();
      if (isReducedMotion) renderStaticThemeOrScroll();
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      state.isHidden = document.visibilityState === 'hidden';
      if (!state.isHidden) startLoop();
    });

    if (reduceMotionQuery && reduceMotionQuery.addEventListener) {
      reduceMotionQuery.addEventListener('change', () => {
        isReducedMotion = reduceMotionQuery.matches;
        if (isReducedMotion && state.rafId) {
          window.cancelAnimationFrame(state.rafId);
          state.rafId = null;
          renderStaticThemeOrScroll();
        } else {
          startLoop();
        }
      });
    }

    startLoop();

    return {
      setScroll: function (scrollY, progress) {
        state.scrollY = scrollY;
        state.scrollProgress = clamp(progress, 0, 1);
        if (isReducedMotion) renderStaticThemeOrScroll();
      },
      setTheme: function (isLight) {
        state.themeTarget = isLight ? 1 : 0;
        if (isReducedMotion) renderStaticThemeOrScroll();
      }
    };
  }

  window.initLavaLampBackground = initLavaLampBackground;
})();
