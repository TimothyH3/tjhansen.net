/**
 * =============================================================================
 * Timothy Hansen — Portfolio Engine (tjhansen.net)
 * =============================================================================
 * Architecture:
 * 1. THEME MANAGER: Auto system preference detection + manual dark/light toggle
 * 2. 3-STAGE OPTICAL ENGINE:
 *    - Act 0 (Overview & Profile): Continuous vertical scroll with hero docking
 *    - Transition (Act 0 -> Act 1): Smooth fade & cascade into projects
 *    - Act 1 (Work & Stack): Direct vertical scroll through projects and tech stack
 *    - Transition (Act 1 -> Act 2): Hardware-accelerated optical zoom
 *    - Act 2 (Contact): Centered connection card with direct action links
 * 3. 3-STAGE NAVIGATION HUD: Live dot indicators and theme mode switcher
 * 4. PROJECT DEMO MODALS: Full-screen interactive demo views with escape triggers
 * 5. ARCHITECTURAL SPEC DRAWER: Technical deep dives, concurrency specs & metrics
 * 6. INTERACTIVE SIMULATION TOYS:
 *    - Come Together Compass (Census Geocoder & 988 Crisis Wipe)
 *    - Starlink Tracker (Ray-Casting Intersect Query & Surcharge Overlay)
 * 7. UTILITIES: One-click clipboard copy with animated toast notification
 * 8. TERMINAL ENTRANCE: Graceful in-place typing morph for hero title
 * =============================================================================
 */

(function () {
  'use strict';

  // Force browser to always restore scroll to top on reload/refresh
  if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
  }
  window.addEventListener('beforeunload', function () {
    window.scrollTo(0, 0);
  });
  window.scrollTo(0, 0);

  // ===========================================================================
  // 1. SAFE STORAGE HELPER
  // Prevents SecurityError on restricted origins (e.g., file:// or private sandbox)
  // ===========================================================================
  const safeStorage = {
    get: function (key, fallback) {
      try {
        return localStorage.getItem(key) || fallback;
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, val) {
      try {
        localStorage.setItem(key, val);
      } catch (e) { }
    }
  };

  // ===========================================================================
  // 2. THEME CONTROLLER (System Auto-Detect + Manual Switcher)
  // ===========================================================================
  function initTheme() {
    const themeToggleBtn = document.getElementById('theme-toggle-btn');
    const themeModeText = document.getElementById('theme-mode-text');
    const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    let savedTheme = safeStorage.get('portfolio-theme-mode', 'auto');

    function applyTheme(mode) {
      let resolvedTheme = mode;
      if (mode === 'auto') {
        resolvedTheme = (mediaQuery && mediaQuery.matches) ? 'dark' : 'light';
      }

      document.documentElement.setAttribute('data-theme', resolvedTheme);
      safeStorage.set('portfolio-theme-mode', mode);

      const metaTheme = document.getElementById('meta-theme-color');
      if (metaTheme) {
        metaTheme.setAttribute('content', resolvedTheme === 'light' ? '#F0F8FF' : '#000000');
      }
      if (lavaController && typeof lavaController.setTheme === 'function') {
        lavaController.setTheme(resolvedTheme === 'light' ? 1 : 0);
      }

      if (themeModeText) {
        themeModeText.textContent = resolvedTheme.toUpperCase();
      }

      if (themeToggleBtn) {
        themeToggleBtn.setAttribute('aria-checked', resolvedTheme === 'dark' ? 'true' : 'false');
        themeToggleBtn.setAttribute('title', `Switch to ${resolvedTheme === 'dark' ? 'Light' : 'Dark'} Mode`);
      }
    }

    applyTheme(savedTheme);

    if (mediaQuery) {
      try {
        mediaQuery.addEventListener('change', function () {
          if (safeStorage.get('portfolio-theme-mode', 'auto') === 'auto') {
            applyTheme('auto');
          }
        });
      } catch (e) {
        if (mediaQuery.addListener) {
          mediaQuery.addListener(function () {
            if (safeStorage.get('portfolio-theme-mode', 'auto') === 'auto') {
              applyTheme('auto');
            }
          });
        }
      }
    }

    if (themeToggleBtn) {
      themeToggleBtn.addEventListener('click', function () {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        themeToggleBtn.blur();
      });
    }
  }

  // External water backdrop controller (initialized from water-backdrop.js during boot)
  let lavaController = null;

  // ===========================================================================
  // 3. NATIVE SCROLL ENGINE & HUD SCROLL-SPY
  // Standard default webpage scrolling: 100% native browser wheel & touch momentum
  // ===========================================================================
  let globalEngine = null;

  function initScrollAndZoomEngine() {
    const hudDots = Array.from(document.querySelectorAll('.hud-dot'));

    const act0 = document.getElementById('act-0');
    const act0Wrapper = document.getElementById('act0-viewport-wrapper');
    const sectionHero = document.getElementById('section-hero');
    const act1 = document.getElementById('act-1');
    const act2 = document.getElementById('act-2');
    const sectionProjects = document.getElementById('section-projects');
    const sectionStack = document.getElementById('section-stack');
    const stackCard = sectionStack ? sectionStack.querySelector('.content-block') : null;

    // Bento Cards Direct Controller
    const bentoCards = Array.from(document.querySelectorAll('#section-projects .project-bento-card'));
    let bentoCardsVisible = false;

    function setBentoCardsVisible(visible) {
      if (bentoCardsVisible === visible) return;
      bentoCardsVisible = visible;
      bentoCards.forEach(card => {
        if (visible) {
          card.classList.add('is-visible');
        } else {
          card.classList.remove('is-visible');
        }
      });
    }

    // Act 0 & Layout Metrics Precalculation (Computed strictly on load and resize to eliminate scroll reflows)
    let cachedMetrics = {
      vh: typeof window !== 'undefined' ? window.innerHeight : 800,
      vw: typeof window !== 'undefined' ? window.innerWidth : 1280,
      docHeight: 1,
      act0Top: 0,
      act0Scrollable: 0,
      act1Top: 0,
      act2Top: 0,
      stackTop: 0
    };

    function measureLayoutGeometry() {
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const scrollHeight = document.documentElement.scrollHeight;
      const docHeight = Math.max(1, scrollHeight - vh);

      const act0Top = act0 ? act0.offsetTop : 0;
      const act0Height = act0 ? act0.offsetHeight : vh * 1.58;
      const act0Scrollable = Math.max(vh * 0.25, act0Height - vh);

      const act1Top = act1 ? act1.offsetTop : 0;
      const act2Top = act2 ? act2.offsetTop : 0;

      // Absolute position of Skills section
      let stackTop = 0;
      if (sectionStack) {
        stackTop = act1Top + sectionStack.offsetTop;
      }

      cachedMetrics = {
        vh,
        vw,
        docHeight,
        act0Top,
        act0Scrollable,
        act1Top,
        act2Top,
        stackTop
      };
    }
    measureLayoutGeometry();

    // HUD Indicator
    let currentActIndex = -1;
    function updateHUD(actIdx) {
      if (currentActIndex !== actIdx) {
        currentActIndex = actIdx;
        hudDots.forEach((dot, i) => {
          dot.classList.toggle('active', i === actIdx);
        });
      }
    }

    // Native Scroll Engine (Pure Calculation Frame, Zero Layout Queries)
    function onNativeScroll(scrollY) {
      const isMobile = window.innerWidth <= 768;

      const {
        vh,
        vw,
        docHeight,
        act0Top,
        act0Scrollable,
        act1Top,
        act2Top,
        stackTop
      } = cachedMetrics;

      const progress = docHeight > 0 ? Math.max(0, Math.min(1, scrollY / docHeight)) : 0;

      // Feed live scroll coordinates into the dynamic lava lamp engine
      if (lavaController && typeof lavaController.setScroll === 'function') {
        lavaController.setScroll(scrollY, progress);
      }

      // On mobile devices, skip complex scroll transforms altogether for silky-smooth 60/120fps native touch scrolling.
      if (isMobile) {
        setBentoCardsVisible(true);
        if (act0) act0.style.pointerEvents = 'auto';
        if (act0Wrapper) {
          act0Wrapper.style.transform = 'none';
          act0Wrapper.style.opacity = '1';
          act0Wrapper.style.pointerEvents = 'auto';
        }
        if (act1) {
          act1.style.opacity = '1';
          act1.style.transform = 'none';
          act1.style.pointerEvents = 'auto';
        }
        if (sectionHero) {
          sectionHero.style.transform = 'none';
          sectionHero.style.opacity = '1';
        }
        if (stackCard) {
          stackCard.style.maxWidth = '100%';
          stackCard.style.transform = 'none';
          stackCard.style.pointerEvents = 'auto';
        }

        // Keep HUD indicator accurate on mobile
        if (act2Top && scrollY + vh * 0.4 >= act2Top) {
          updateHUD(2);
        } else if (act1Top && scrollY + vh * 0.4 >= act1Top) {
          updateHUD(1);
        } else {
          updateHUD(0);
        }
        return;
      }

      // Act 0 -> Act 1 Direct Transition (Sequential Hero fade-out, clean breath, then Projects reveal)
      if (act0 && sectionHero) {
        const relativeScroll = Math.max(0, scrollY - act0Top);
        const p = Math.min(1, relativeScroll / Math.max(1, act0Scrollable));

        // Phase 1 (0.00 -> 0.40): Hero gently lifts and fades out before Projects appears
        const exitP = Math.min(1, p / 0.40);
        const exitEase = exitP * exitP * (3 - 2 * exitP);

        if (act0Wrapper) {
          act0Wrapper.style.transform = `translate3d(0, ${(-exitEase * 0.08 * vh).toFixed(1)}px, 0)`;
          act0Wrapper.style.opacity = Math.max(0, 1 - exitEase).toFixed(3);
          act0Wrapper.style.pointerEvents = exitEase > 0.5 ? 'none' : 'auto';
        }
        act0.style.pointerEvents = p >= 0.44 ? 'none' : 'auto';

        // Phase 2 (0.44 -> 1.00): Projects fades & rises cleanly with zero Hero text collision
        if (act1) {
          const enterP = p <= 0.44 ? 0 : Math.min(1, (p - 0.44) / 0.56);
          const enterEase = enterP * enterP * (3 - 2 * enterP);
          act1.style.opacity = enterEase.toFixed(3);
          act1.style.transform = `translate3d(0, ${((1 - enterEase) * 28).toFixed(1)}px, 0)`;
          act1.style.pointerEvents = enterEase > 0.2 ? 'auto' : 'none';
        }
        setBentoCardsVisible(p >= 0.41);
      }

      // Act 1 in document flow: once user scrolls into Act 1, keep it visible and interactive
      if (act1 && scrollY >= act1Top) {
        setBentoCardsVisible(true);
        act1.style.opacity = '1';
        act1.style.transform = 'translate3d(0, 0, 0)';
        act1.style.pointerEvents = 'auto';
        if (act0) {
          act0.style.pointerEvents = 'none';
        }
      }

      // Skills (Stack) Dynamic Full-Width Container Expansion (stays strictly in flow without overlapping Projects)
      if (stackCard && stackTop) {
        const sidePad = Math.max(48, Math.min(128, Math.round(vw * 0.09)));
        const fullWidthMax = Math.min(1380, Math.max(840, vw - sidePad));
        const startWidth = Math.round(fullWidthMax * 0.86);

        const stackInStart = stackTop - vh * 0.90;
        const stackInDist = vh * 0.55;

        if (scrollY < stackInStart) {
          stackCard.style.maxWidth = `${startWidth}px`;
          stackCard.style.transform = 'translate3d(0, 32px, 0)';
          stackCard.style.pointerEvents = 'none';
        } else if (scrollY < stackInStart + stackInDist) {
          const pIn = Math.min(1, Math.max(0, (scrollY - stackInStart) / stackInDist));
          const easeIn = pIn * pIn * (3 - 2 * pIn);
          const currentW = Math.round(startWidth + (fullWidthMax - startWidth) * easeIn);
          const currentY = ((1 - easeIn) * 32).toFixed(1);
          stackCard.style.maxWidth = `${currentW}px`;
          stackCard.style.transform = `translate3d(0, ${currentY}px, 0)`;
          stackCard.style.pointerEvents = easeIn > 0.5 ? 'auto' : 'none';
        } else {
          stackCard.style.maxWidth = `${fullWidthMax}px`;
          stackCard.style.transform = 'translate3d(0, 0, 0)';
          stackCard.style.pointerEvents = 'auto';
        }
      }

      // HUD Scroll-Spy Milestones
      if (act2Top && scrollY + vh * 0.45 >= act2Top) {
        updateHUD(2);
      } else if (act1Top && scrollY >= Math.max(40, act1Top * 0.6)) {
        updateHUD(1);
      } else {
        updateHUD(0);
      }
    }

    // rAF Scroll Throttle Guard (Batches Touch Deltas to Hardware Display VSYNC)
    let isScrollTicking = false;
    function requestScrollUpdate() {
      if (!isScrollTicking) {
        isScrollTicking = true;
        window.requestAnimationFrame(() => {
          const scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
          onNativeScroll(scrollY);
          isScrollTicking = false;
        });
      }
    }

    window.addEventListener('scroll', requestScrollUpdate, { passive: true });
    window.addEventListener('resize', () => {
      measureLayoutGeometry();
      const scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
      onNativeScroll(scrollY);
    }, { passive: true });

    // Initial Engine Activation
    const initialScrollY = typeof window !== 'undefined' ? (window.pageYOffset || document.documentElement.scrollTop || 0) : 0;
    onNativeScroll(initialScrollY);

    // Intersection Observers: Act & Content Transitions
    if ('IntersectionObserver' in window) {
      // Act transitions observer
      const actObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          // Act 0 remains grounded at the top
          if (entry.target.id === 'act-0') return;

          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');
          } else {
            // When scrolled back out of view, gently return to resting transition state
            entry.target.classList.remove('in-view');
          }
        });
      }, {
        threshold: 0.08,
        rootMargin: '20px 0px -40px 0px'
      });

      document.querySelectorAll('.stage-act').forEach(act => {
        actObserver.observe(act);
      });

      // Internal items reveal observer for document flow sections (Tech Stack & Contact)
      const revealObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
          } else {
            // Only un-reveal when safely far outside viewport (120px buffer prevents reverse-scroll edge bouncing)
            const rect = entry.boundingClientRect;
            if (rect.top > window.innerHeight + 120 || rect.bottom < -120) {
              entry.target.classList.remove('is-visible');
            }
          }
        });
      }, {
        threshold: 0.10,
        rootMargin: '10px 0px -30px 0px'
      });

      document.querySelectorAll('.stack-category, .contact-box').forEach(el => {
        revealObserver.observe(el);
      });
    } else {
      // Fallback for browsers without IntersectionObserver
      document.querySelectorAll('.stage-act').forEach(el => el.classList.add('in-view'));
      document.querySelectorAll('.project-bento-card, .stack-category, .contact-box').forEach(el => el.classList.add('is-visible'));
    }

    // Smooth navigation anchor clicks with precise offset calculation
    function scrollToAct(actIdx) {
      if (actIdx === 0) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (actIdx === 1) {
        // On desktop, Act 1 is pulled up via negative margin during scroll choreography.
        // Scrolling precisely to act1Top places Section 3 directly in view without cutting off the heading.
        if (window.innerWidth > 768 && cachedMetrics.act1Top) {
          window.scrollTo({ top: cachedMetrics.act1Top, behavior: 'smooth' });
        } else {
          const targetEl = document.getElementById('act1-heading') || sectionProjects || act1;
          if (targetEl) {
            const rect = targetEl.getBoundingClientRect();
            const topPos = window.pageYOffset + rect.top - 36;
            window.scrollTo({ top: topPos, behavior: 'smooth' });
          }
        }
      } else if (actIdx === 2) {
        if (act2) {
          act2.scrollIntoView({ behavior: 'smooth' });
        }
      }
    }

    // HUD Dot click navigation
    hudDots.forEach(dot => {
      dot.addEventListener('click', function (e) {
        const act = parseInt(dot.getAttribute('data-act'), 10);
        if (!isNaN(act)) {
          e.preventDefault();
          scrollToAct(act);
        }
      });
    });

    // Jump Buttons
    document.querySelectorAll('.jump-btn').forEach(btn => {
      btn.addEventListener('click', function (e) {
        const act = parseInt(btn.getAttribute('data-target-act'), 10);
        if (!isNaN(act)) {
          e.preventDefault();
          scrollToAct(act);
        }
      });
    });

    // Expose Global Engine Interface
    globalEngine = {
      scrollToAct: scrollToAct,
      getTargetScroll: () => window.pageYOffset || document.documentElement.scrollTop || 0,
      setTargetScroll: (v) => { window.scrollTo({ top: v, behavior: 'smooth' }); }
    };
  }

  // ===========================================================================
  // 5. PROJECT OVERVIEW DRAWER CONTROLLER
  // ===========================================================================
  function initProjectDrawer() {
    const projectSources = {
      'compass': {
        mdPath: 'projects/compass.md',
        repoUrl: 'https://github.com/Come-Together-Compass/Come-Together-Compass-Public'
      },
      'starlink-tracker': {
        mdPath: 'projects/starlink-tracker.md',
        repoUrl: 'https://github.com/TimothyH3/Starlink-Price-Map'
      }
    };
    const overviewCache = {};
    let activeRequestId = 0;

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function formatInlineMd(text) {
      let html = escapeHtml(text);
      html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
      html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="readme-link">$1</a>');
      return html;
    }

    function parseProjectMarkdown(raw) {
      const normalized = raw.replace(/\r\n/g, '\n');
      const meta = { highlights: [], tools: [] };
      let body = normalized;

      const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
      if (fmMatch) {
        const fmLines = fmMatch[1].split('\n');
        body = fmMatch[2];
        let currentListKey = null;
        for (const line of fmLines) {
          const itemMatch = line.match(/^\s+-\s+(.+)$/);
          if (itemMatch && currentListKey) {
            const parts = itemMatch[1].split('|').map(s => s.trim());
            if (currentListKey === 'highlights' && parts.length >= 2) {
              meta.highlights.push({ label: parts[0], value: parts.slice(1).join(' | ') });
            }
            continue;
          }
          const kvMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
          if (kvMatch) {
            const k = kvMatch[1].trim();
            const v = kvMatch[2].trim();
            if (!v) {
              currentListKey = k;
            } else {
              currentListKey = null;
              if (k === 'tools') {
                meta.tools = v.split(',').map(s => s.trim()).filter(Boolean);
              } else {
                meta[k] = v;
              }
            }
          }
        }
      }

      const sections = [];
      let currentSection = { heading: '', blocks: [] };
      let listItems = [];
      let galleryItems = [];

      function flushLists() {
        if (listItems.length) {
          currentSection.blocks.push({ type: 'list', items: listItems });
          listItems = [];
        }
        if (galleryItems.length) {
          currentSection.blocks.push({ type: 'gallery', items: galleryItems });
          galleryItems = [];
        }
      }

      for (const line of body.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) {
          flushLists();
          continue;
        }
        const hMatch = trimmed.match(/^(#{1,3})\s*(.+)$/);
        if (hMatch) {
          flushLists();
          if (currentSection.heading || currentSection.blocks.length) {
            sections.push(currentSection);
          }
          currentSection = { headingLevel: hMatch[1].length, heading: hMatch[2].trim(), blocks: [] };
          continue;
        }
        const imgMatch = trimmed.match(/^(?:-\s+)?!\[([^\]]*)\]\(([^)]+)\)(?:\s*\|\s*(.+))?$/);
        if (imgMatch) {
          if (listItems.length) flushLists();
          galleryItems.push({
            alt: imgMatch[1].trim(),
            src: imgMatch[2].trim(),
            caption: (imgMatch[3] || imgMatch[1] || '').trim()
          });
          continue;
        }
        const liMatch = trimmed.match(/^-\s+(.+)$/);
        if (liMatch) {
          if (galleryItems.length) flushLists();
          listItems.push(liMatch[1].trim());
          continue;
        }
        flushLists();
        currentSection.blocks.push({ type: 'p', text: trimmed });
      }
      flushLists();
      if (currentSection.heading || currentSection.blocks.length) {
        sections.push(currentSection);
      }

      return { meta, sections };
    }

    function renderOverviewHtml(parsed) {
      const { meta, sections } = parsed;
      const badgesHtml = meta.tools.length
        ? `<div class="readme-badges">${meta.tools.map(t => `<span class="readme-badge">${escapeHtml(t)}</span>`).join('')}</div>`
        : '';

      const highlightsHtml = meta.highlights.length
        ? `
          <div class="overview-highlights">
            ${meta.highlights.map(h => `
              <div class="overview-stat">
                <span class="overview-stat-label">${escapeHtml(h.label)}</span>
                <span class="overview-stat-val">${escapeHtml(h.value)}</span>
              </div>
            `).join('')}
          </div>
        `
        : '';

      const sectionsHtml = sections.map(sec => {
        const blocksHtml = sec.blocks.map(b => {
          if (b.type === 'p') return `<p>${formatInlineMd(b.text)}</p>`;
          if (b.type === 'list') {
            return `<ul class="readme-list">${b.items.map(it => `<li>${formatInlineMd(it)}</li>`).join('')}</ul>`;
          }
          if (b.type === 'gallery') {
            return `
              <div class="overview-gallery">
                ${b.items.map(shot => `
                  <figure class="overview-shot-card">
                    <div class="overview-shot-frame">
                      <img src="${escapeHtml(shot.src)}" alt="${escapeHtml(shot.alt)}" class="overview-shot-img" loading="lazy">
                    </div>
                    <figcaption class="overview-shot-caption">${escapeHtml(shot.caption)}</figcaption>
                  </figure>
                `).join('')}
              </div>
            `;
          }
          return '';
        }).join('');

        const tag = 'h' + (sec.headingLevel || 2);
        return `
          <div class="readme-section">
            ${sec.heading ? `<${tag} class="readme-${tag}">${formatInlineMd(sec.heading)}</${tag}>` : ''}
            ${blocksHtml}
          </div>
        `;
      }).join('');

      const bannerHtml = meta.banner
        ? `
          <figure class="overview-hero-figure">
            <div class="readme-doc-banner">
              <img src="${escapeHtml(meta.banner)}" alt="${escapeHtml(meta.title || '')}" class="readme-banner-img">
            </div>
            ${meta.bannerCaption ? `<figcaption class="overview-shot-caption">${escapeHtml(meta.bannerCaption)}</figcaption>` : ''}
          </figure>
        `
        : '';

      const footerHtml = meta.liveUrl
        ? `
          <div class="readme-footer-actions">
            <a href="${escapeHtml(meta.liveUrl)}" class="minimal-btn resume-btn"><span>Explore Live Map</span></a>
          </div>
        `
        : '';

      return `
        <div class="readme-doc-container">
          ${bannerHtml}
          <div class="readme-header">
            <h1 class="readme-h1">${escapeHtml(meta.title || '')}</h1>
            ${meta.subtitle ? `<p class="readme-subtitle">${escapeHtml(meta.subtitle)}</p>` : ''}
            ${badgesHtml}
          </div>
          ${highlightsHtml}
          ${sectionsHtml}
          ${footerHtml}
        </div>
      `;
    }

    const drawerBackdrop = document.getElementById('spec-drawer-backdrop');
    const drawerCloseBtn = document.getElementById('drawer-close-btn');
    const drawerContent = document.getElementById('drawer-content');
    const drawerFileTag = document.getElementById('drawer-file-tag');
    const drawerFloatingGithub = document.getElementById('drawer-floating-github');

    async function openDrawer(key) {
      const source = projectSources[key];
      if (!source || !drawerContent) return;

      const reqId = ++activeRequestId;
      if (drawerFileTag) drawerFileTag.textContent = 'Project Overview';
      if (drawerFloatingGithub) {
        drawerFloatingGithub.setAttribute('href', source.repoUrl || 'https://github.com/TimothyH3');
      }
      drawerContent.scrollTop = 0;

      if (drawerBackdrop) {
        drawerBackdrop.classList.add('open');
        drawerBackdrop.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
      }

      if (!overviewCache[key]) {
        drawerContent.innerHTML = `<div class="readme-doc-container"><p class="readme-subtitle">Loading overview...</p></div>`;
        try {
          const res = await fetch(source.mdPath, { cache: 'no-cache' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const mdText = await res.text();
          overviewCache[key] = parseProjectMarkdown(mdText);
        } catch (err) {
          if (reqId !== activeRequestId) return;
          drawerContent.innerHTML = `
            <div class="readme-doc-container">
              <p class="readme-subtitle">Could not load <code>${escapeHtml(source.mdPath)}</code> directly. View the project repository below.</p>
              <div class="readme-footer-actions">
                <a href="${escapeHtml(source.repoUrl)}" target="_blank" rel="noopener noreferrer" class="minimal-btn primary-btn">
                  <span>View Repository on GitHub</span>
                </a>
              </div>
            </div>
          `;
          return;
        }
      }

      if (reqId !== activeRequestId) return;
      const parsed = overviewCache[key];
      if (drawerFileTag) drawerFileTag.textContent = parsed.meta.tag || 'Project Overview';
      if (drawerFloatingGithub) {
        drawerFloatingGithub.setAttribute('href', parsed.meta.repoUrl || source.repoUrl || 'https://github.com/TimothyH3');
      }
      drawerContent.innerHTML = renderOverviewHtml(parsed);
      drawerContent.scrollTop = 0;

      const innerClose = drawerContent.querySelector('#inner-drawer-close');
      if (innerClose) innerClose.addEventListener('click', closeDrawer);
    }

    function closeDrawer() {
      if (!drawerBackdrop) return;
      drawerBackdrop.classList.remove('open');
      drawerBackdrop.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }

    document.querySelectorAll('.inspect-btn').forEach(btn => {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const key = btn.getAttribute('data-project');
        if (key) openDrawer(key);
      });
    });

    document.querySelectorAll('.project-bento-card').forEach(card => {
      card.addEventListener('click', function (e) {
        if (e.target.closest('.code-link')) return;
        if (card.dataset.suppressClick === '1') {
          card.dataset.suppressClick = '';
          return;
        }
        const key = card.getAttribute('data-project-key');
        if (key) openDrawer(key);
      });
    });

    if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', closeDrawer);
    if (drawerBackdrop) {
      drawerBackdrop.addEventListener('click', function (e) {
        if (e.target === drawerBackdrop) closeDrawer();
      });
    }

    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDrawer();
    });
  }

  // ===========================================================================
  // 6. COPY EMAIL & TOAST NOTIFICATION
  // ===========================================================================
  function initCopyEmail() {
    const copyBtn = document.getElementById('copy-email-btn');
    const copyBtnText = document.getElementById('copy-btn-text');
    const emailTextEl = document.getElementById('email-text');
    const toast = document.getElementById('toast');
    const toastText = document.getElementById('toast-text');
    let toastTimeout = null;

    function showToast(message) {
      if (!toast) return;
      if (toastText) toastText.textContent = message;
      toast.classList.add('show');
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => {
        toast.classList.remove('show');
      }, 2600);
    }

    if (copyBtn && emailTextEl) {
      copyBtn.addEventListener('click', async function () {
        const email = emailTextEl.textContent.trim();
        try {
          if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(email);
          } else {
            const temp = document.createElement('textarea');
            temp.value = email;
            document.body.appendChild(temp);
            temp.select();
            document.execCommand('copy');
            temp.remove();
          }

          const copyIcon = document.getElementById('copy-icon');
          const checkIcon = document.getElementById('copy-check-icon');
          if (copyIcon && checkIcon) {
            copyIcon.style.display = 'none';
            checkIcon.style.display = 'block';
            copyBtn.classList.add('copied');
            setTimeout(() => {
              copyIcon.style.display = 'block';
              checkIcon.style.display = 'none';
              copyBtn.classList.remove('copied');
            }, 2000);
          } else if (copyBtnText) {
            copyBtnText.textContent = 'Copied!';
            setTimeout(() => {
              copyBtnText.textContent = 'Copy Email';
            }, 2000);
          }

          showToast(`Copied ${email} to clipboard`);
        } catch (err) {
          showToast(email);
        }
      });
    }

    const yearEl = document.getElementById('year');
    if (yearEl) {
      yearEl.textContent = new Date().getFullYear();
    }
  }

  // ===========================================================================
  // 7. TERMINAL ENTRANCE INTRO ANIMATION (In-Place at Hero Name)
  // Fail-safe: reveals page even if elements are missing or reduced-motion is on
  // ===========================================================================
  function initIntroAnimation() {
    const terminalLine = document.getElementById('intro-terminal-line');
    const textEl = document.getElementById('intro-text');
    const realName = document.getElementById('hero-real-name');
    const cursorEl = document.getElementById('intro-cursor');

    // Fail-safe guard: If intro elements were removed or restructured, reveal page immediately
    if (!terminalLine || !textEl || !realName) {
      document.body.classList.remove('intro-active');
      document.body.classList.add('intro-revealed');
      return;
    }

    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      document.body.classList.remove('intro-active');
      document.body.classList.add('intro-revealed');
      return;
    }

    const command = 'python tjhansen.py';
    let charIndex = 0;
    let isDone = false;

    document.body.classList.add('intro-active');

    function completeIntro() {
      if (isDone) return;
      isDone = true;

      if (terminalLine) {
        terminalLine.style.opacity = '0';
        terminalLine.style.transform = 'translateY(14px) scale(0.96)';
      }
      if (cursorEl) {
        cursorEl.style.opacity = '0';
      }

      document.body.classList.remove('intro-active');
      document.body.classList.add('intro-revealed');

      setTimeout(() => {
        if (terminalLine) terminalLine.style.display = 'none';
      }, 420);
    }

    // Skip on user interaction
    window.addEventListener('click', completeIntro, { once: true });
    window.addEventListener('keydown', completeIntro, { once: true });

    // Typing sequence
    setTimeout(() => {
      if (isDone) return;

      const typeInterval = setInterval(() => {
        if (isDone) {
          clearInterval(typeInterval);
          return;
        }

        if (charIndex < command.length) {
          const char = command[charIndex];
          const span = document.createElement('span');
          span.className = 'intro-char';
          span.textContent = char === ' ' ? '\u00A0' : char;
          if (textEl) textEl.appendChild(span);
          charIndex++;
        } else {
          clearInterval(typeInterval);

          setTimeout(() => {
            if (isDone) return;
            if (terminalLine) terminalLine.classList.add('enter-strike');

            setTimeout(() => {
              completeIntro();
            }, 140);
          }, 180);
        }
      }, 45);

    }, 140);
  }

  // ===========================================================================
  // 7B. INTERACTIVE STARLINK TELEMETRY MINI DEMO (Portfolio Bento Card)
  // ===========================================================================
  function initStarlinkMiniDemo() {
    const container = document.getElementById('starlink-mini-demo');
    if (!container) return;

    const stage = document.getElementById('demo-stage');
    const svg = document.getElementById('demo-svg');
    const badge = document.getElementById('demo-floating-badge');
    const badgePrice = document.getElementById('badge-price');
    const badgeName = document.getElementById('badge-name');
    const viewport = document.getElementById('demo-viewport');

    // Authentic PostGIS database sampled cells (No synthetic red or purple cells)
    const DEMO_CELLS = [
      { cx: 311.2, cy: 470.6, polygon: "326.8,479.6 311.2,488.6 295.6,479.6 295.6,461.6 311.2,452.6 326.8,461.6", fee: 60.5, tier: "standard", color: "#38bdf8", price: "$60.50/mo", name: "Huntsville, AL" },
      { cx: 915.6, cy: 179.3, polygon: "931.2,188.3 915.6,197.3 900,188.3 900,170.3 915.6,161.3 931.2,170.3", fee: 55, tier: "discounted", color: "#10b981", price: "$55/mo", name: "Roanoke, VA" },
      { cx: 596.3, cy: 181.9, polygon: "611.9,190.9 596.3,199.9 580.7,190.9 580.7,172.9 596.3,161.9 611.9,172.9", fee: 143, tier: "congested", color: "#f97316", price: "$143/mo", name: "Confluence, KY" },
      { cx: 539.6, cy: 487.8, polygon: "555.2,496.8 539.6,505.8 524,496.8 524,478.8 539.6,469.8 555.2,478.8", fee: 143, tier: "congested", color: "#f97316", price: "$143/mo", name: "Dahlonega, GA" },
      { cx: 510.8, cy: 322.4, polygon: "526.4,331.4 510.8,340.4 495.2,331.4 495.2,312.4 510.8,302.4 526.4,312.4", fee: 60.5, tier: "standard", color: "#38bdf8", price: "$60.50/mo", name: "Oliver Springs, TN" },
      { cx: 426.9, cy: 430.3, polygon: "442.5,439.3 426.9,448.3 411.3,439.3 411.3,421.3 426.9,412.3 442.5,421.3", fee: 60.5, tier: "standard", color: "#38bdf8", price: "$60.50/mo", name: "Chattanooga, TN" },
      { cx: 590.7, cy: 355.6, polygon: "606.3,364.6 590.7,373.6 575.1,364.6 575.1,346.6 590.7,337.6 606.3,346.6", fee: 156, tier: "congested", color: "#f97316", price: "$156/mo", name: "Gatlinburg, TN" },
      { cx: 757.7, cy: 299.1, polygon: "773.3,308.1 757.7,317.1 742.1,308.1 742.1,290.1 757.7,281.1 773.3,290.1", fee: 60.5, tier: "standard", color: "#38bdf8", price: "$60.50/mo", name: "Boone, NC" },
      { cx: 678.0, cy: 369.0, polygon: "693.6,378 678,387 662.4,378 662.4,360 678,351 693.6,360", fee: 143, tier: "congested", color: "#f97316", price: "$143/mo", name: "Asheville, NC" },
      { cx: 144.2, cy: 612.3, polygon: "159.8,621.3 144.2,630.3 128.6,621.3 128.6,603.3 144.2,594.3 159.8,603.3", fee: 55, tier: "discounted", color: "#10b981", price: "$55/mo", name: "Columbus, MS" },
      { cx: 292.9, cy: 305.2, polygon: "308.5,314.2 292.9,323.2 277.3,314.2 277.3,296.2 292.9,287.2 308.5,296.2", fee: 55, tier: "discounted", color: "#10b981", price: "$55/mo", name: "Nashville Metro, TN" },
      { cx: 577.8, cy: 441.4, polygon: "593.4,450.4 577.8,459.4 562.2,450.4 562.2,432.4 577.8,423.4 593.4,432.4", fee: 156, tier: "congested", color: "#f97316", price: "$156/mo", name: "Blue Ridge, GA" },
      { cx: 602.7, cy: 466.3, polygon: "618.3,475.3 602.7,484.3 587.1,475.3 587.1,457.3 602.7,448.3 618.3,457.3", fee: 156, tier: "congested", color: "#f97316", price: "$156/mo", name: "Tallulah Falls, GA" },
      { cx: 627.7, cy: 441.4, polygon: "643.3,450.4 627.7,459.4 612.1,450.4 612.1,432.4 627.7,423.4 643.3,432.4", fee: 143, tier: "congested", color: "#f97316", price: "$143/mo", name: "Oconee Foothills, SC" },
      { cx: 666.3, cy: 329.5, polygon: "681.9,338.5 666.3,347.5 650.7,338.5 650.7,320.5 666.3,311.5 681.9,320.5", fee: 143, tier: "congested", color: "#f97316", price: "$143/mo", name: "Madison County, NC" },
      { cx: 707.7, cy: 456.8, polygon: "723.3,465.8 707.7,474.8 692.1,465.8 692.1,447.8 707.7,438.8 723.3,447.8", fee: 60.5, tier: "standard", color: "#38bdf8", price: "$60.50/mo", name: "Greenville, SC" },
      { cx: 860.5, cy: 410.2, polygon: "876.1,419.2 860.5,428.2 844.9,419.2 844.9,401.2 860.5,392.2 876.1,401.2", fee: 60.5, tier: "standard", color: "#38bdf8", price: "$60.50/mo", name: "Charlotte, NC" },
      { cx: 761.6, cy: 55.1, polygon: "778.9,65.1 761.6,75.1 744.3,65.1 744.3,45.1 761.6,35.1 778.9,45.1", fee: 143, tier: "congested", color: "#f97316", price: "$143/mo", name: "Charleston, WV" }
    ];

    if (!stage || !svg || !badge) return;

    // Pre-draw authentic SVG hexagons
    svg.innerHTML = DEMO_CELLS.map((c, i) => `
      <polygon points="${c.polygon}" fill="${c.color}" class="demo-hex" data-idx="${i}" />
    `).join('');

    const hexElements = svg.querySelectorAll('.demo-hex');

    // Pan Position State
    let currentX = -310;
    let currentY = -240;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let initialDragPanX = 0;
    let initialDragPanY = 0;
    let dragMoved = false;

    let isUserInteracting = false;
    let idleTimer = null;
    let panAngle = 0;
    let autopilotIdx = 0;
    let lastAutopilotTime = 0;
    let currentAutopilotHex = null;

    function showBadge(cell) {
      if (!badge || !badgePrice || !badgeName) return;
      badgePrice.textContent = cell.price;
      badgeName.textContent = cell.name;
      badge.style.left = `${cell.cx}px`;
      badge.style.top = `${cell.cy}px`;
      badge.classList.add('is-visible');
    }

    function hideBadge() {
      if (badge) badge.classList.remove('is-visible');
    }

    function highlightHex(idx) {
      currentAutopilotHex = idx;
      hexElements.forEach((el, i) => {
        if (i === idx) {
          el.classList.add('is-autopilot');
        } else {
          el.classList.remove('is-autopilot');
        }
      });
      if (idx !== null && idx >= 0 && idx < DEMO_CELLS.length) {
        showBadge(DEMO_CELLS[idx]);
      } else {
        hideBadge();
      }
    }

    function setTransform(x, y) {
      const vpWidth = viewport.clientWidth || 400;
      const vpHeight = viewport.clientHeight || 225;
      const minX = vpWidth - 1024;
      const minY = vpHeight - 768;
      currentX = Math.max(minX, Math.min(0, x));
      currentY = Math.max(minY, Math.min(0, y));
      stage.style.transform = `translate3d(${currentX}px, ${currentY}px, 0)`;
    }

    // Initial positioning centered on Appalachian corridor
    setTransform(-310, -240);

    // Calculate which cells are strictly visible inside the active viewport
    function getVisibleCellIndices() {
      const visible = [];
      const vWidth = viewport.clientWidth || 400;
      const vHeight = viewport.clientHeight || 225;
      DEMO_CELLS.forEach((c, idx) => {
        const sx = c.cx + currentX;
        const sy = c.cy + currentY;
        // Check bounds with margins for clean badge display
        if (sx >= 35 && sx <= vWidth - 35 && sy >= 45 && sy <= vHeight - 25) {
          visible.push(idx);
        }
      });
      return visible;
    }

    // Animation Loop: Smooth Autopanning & Autopilot Tour of Visible Locations Only
    function tick(timestamp) {
      if (!isUserInteracting && !isDragging) {
        // Slow cinematic orbit
        panAngle += 0.0035;
        const targetPanX = -310 + Math.sin(panAngle) * 65;
        const targetPanY = -240 + Math.cos(panAngle * 0.7) * 35;
        currentX += (targetPanX - currentX) * 0.04;
        currentY += (targetPanY - currentY) * 0.04;
        setTransform(currentX, currentY);

        // If the currently highlighted hex drifts out of viewport bounds, dismiss badge
        if (currentAutopilotHex !== null) {
          const c = DEMO_CELLS[currentAutopilotHex];
          const sx = c.cx + currentX;
          const sy = c.cy + currentY;
          const vWidth = viewport.clientWidth || 400;
          const vHeight = viewport.clientHeight || 225;
          if (sx < 20 || sx > vWidth - 20 || sy < 35 || sy > vHeight - 20) {
            highlightHex(null);
          }
        }

        // Advance autopilot highlight focusing strictly on visible on-screen locations
        if (!lastAutopilotTime || (timestamp - lastAutopilotTime) > 2700) {
          const visible = getVisibleCellIndices();
          if (visible.length > 0) {
            let targetIdx = visible[autopilotIdx % visible.length];
            if (targetIdx === currentAutopilotHex && visible.length > 1) {
              autopilotIdx++;
              targetIdx = visible[autopilotIdx % visible.length];
            }
            highlightHex(targetIdx);
            autopilotIdx++;
          } else {
            highlightHex(null);
          }
          lastAutopilotTime = timestamp;
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    // User Takeover Handlers
    function pauseAutopilot() {
      isUserInteracting = true;
      if (idleTimer) clearTimeout(idleTimer);
    }

    function resumeAutopilotLater() {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        isUserInteracting = false;
        highlightHex(null);
        lastAutopilotTime = performance.now() - 2000;
      }, 2600);
    }

    // Hex hover displays floating price badge without pausing auto-pan
    hexElements.forEach(hex => {
      hex.addEventListener('mouseenter', () => {
        const idx = Number(hex.dataset.idx);
        highlightHex(idx);
      });

      hex.addEventListener('mouseleave', () => {
        highlightHex(null);
      });

      hex.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
      });
    });

    // Drag to Pan across region: only pause auto-panning when user actually clicks and drags
    if (viewport) {
      viewport.addEventListener('pointerdown', (e) => {
        if (e.target.closest('a') || e.target.closest('button')) return;
        isDragging = true;
        dragMoved = false;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        initialDragPanX = currentX;
        initialDragPanY = currentY;
        viewport.classList.add('is-dragging');
        try { viewport.setPointerCapture(e.pointerId); } catch (_) { }
      });

      viewport.addEventListener('pointermove', (e) => {
        if (!isDragging) return;
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        if (!dragMoved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
          dragMoved = true;
          pauseAutopilot();
        }
        if (dragMoved) {
          setTransform(initialDragPanX + dx, initialDragPanY + dy);
        }
      });

      function stopDrag(e) {
        if (isDragging) {
          isDragging = false;
          viewport.classList.remove('is-dragging');
          try { viewport.releasePointerCapture(e.pointerId); } catch (_) { }
          if (dragMoved) {
            const parentCard = container.closest('.project-bento-card');
            if (parentCard) {
              parentCard.dataset.suppressClick = '1';
              setTimeout(() => { parentCard.dataset.suppressClick = ''; }, 60);
            }
            resumeAutopilotLater();
          }
        }
      }
      viewport.addEventListener('pointerup', stopDrag);
      viewport.addEventListener('pointercancel', stopDrag);
    }
  }

  // ===========================================================================
  // 7B. 3D TRADING CARD PROFILE PHOTO (Center-Anchored Tilt & Edge Color Reveal)
  // ===========================================================================
  function initContactPhotoCard() {
    const card = document.getElementById('contact-photo-card');
    if (!card) return;

    const MAX_TILT = 13;
    const reduceMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    let curRx = 0, curRy = 0;
    let targetRx = 0, targetRy = 0;
    let curMaskX = 50, curMaskY = 50;
    let targetMaskX = 50, targetMaskY = 50;
    let curReveal = 0, targetReveal = 0;
    let curSheen = 0, targetSheen = 0;
    let curSx = 0, curSy = 16;
    let targetSx = 0, targetSy = 16;
    let isHovering = false;
    let snapMaskNext = true;
    let rafId = null;

    function clampVal(v, min, max) {
      return v < min ? min : v > max ? max : v;
    }

    function applyVars() {
      card.style.setProperty('--rx', `${curRx.toFixed(2)}deg`);
      card.style.setProperty('--ry', `${curRy.toFixed(2)}deg`);
      card.style.setProperty('--reveal-x', `${curMaskX.toFixed(1)}%`);
      card.style.setProperty('--reveal-y', `${curMaskY.toFixed(1)}%`);
      card.style.setProperty('--reveal-op', curReveal.toFixed(3));
      card.style.setProperty('--sheen-op', curSheen.toFixed(3));
      card.style.setProperty('--sx', `${curSx.toFixed(1)}px`);
      card.style.setProperty('--sy', `${curSy.toFixed(1)}px`);
    }

    function tick() {
      const k = isHovering ? 0.22 : 0.14;
      curRx += (targetRx - curRx) * k;
      curRy += (targetRy - curRy) * k;
      curMaskX += (targetMaskX - curMaskX) * 0.28;
      curMaskY += (targetMaskY - curMaskY) * 0.28;
      curReveal += (targetReveal - curReveal) * k;
      curSheen += (targetSheen - curSheen) * k;
      curSx += (targetSx - curSx) * k;
      curSy += (targetSy - curSy) * k;

      applyVars();

      const settled =
        Math.abs(targetRx - curRx) < 0.02 &&
        Math.abs(targetRy - curRy) < 0.02 &&
        Math.abs(targetReveal - curReveal) < 0.004 &&
        Math.abs(targetMaskX - curMaskX) < 0.15 &&
        Math.abs(targetMaskY - curMaskY) < 0.15 &&
        Math.abs(targetSheen - curSheen) < 0.004;

      if (!isHovering && settled) {
        curRx = 0; curRy = 0;
        curReveal = 0; curSheen = 0;
        curSx = 0; curSy = 16;
        applyVars();
        rafId = null;
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    }

    function ensureRunning() {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    function updateFromPointer(clientX, clientY) {
      const rect = card.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nx = clampVal(((clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clampVal(((clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      const radial = Math.min(1, Math.hypot(nx, ny));
      const reduceMotion = !!(reduceMotionQuery && reduceMotionQuery.matches);

      // CSS perspective signs: negative rotateX lifts top edge (-ny), negative rotateY lifts right edge (+nx)
      targetRx = reduceMotion ? 0 : ny * MAX_TILT;
      targetRy = reduceMotion ? 0 : -nx * MAX_TILT;
      targetSx = reduceMotion ? 0 : -nx * 14;
      targetSy = reduceMotion ? 16 : 16 - ny * 11;

      targetMaskX = 50 + nx * 48;
      targetMaskY = 50 + ny * 48;

      if (snapMaskNext) {
        curMaskX = targetMaskX;
        curMaskY = targetMaskY;
        snapMaskNext = false;
      }

      // Reveal color spotlight wherever hovered (including center); keep specular sheen proportional to tilt
      const t = clampVal((radial - 0.16) / 0.48, 0, 1);
      const tiltEase = t * t * (3 - 2 * t);
      targetReveal = 1;
      targetSheen = reduceMotion ? 0 : tiltEase;

      ensureRunning();
    }

    card.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'touch') return;
      isHovering = true;
      snapMaskNext = true;
      card.classList.add('is-tilting');
      updateFromPointer(e.clientX, e.clientY);
    });

    card.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      if (!isHovering) {
        isHovering = true;
        snapMaskNext = true;
        card.classList.add('is-tilting');
      }
      updateFromPointer(e.clientX, e.clientY);
    });

    card.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'touch') return;
      isHovering = false;
      card.classList.remove('is-tilting');
      targetRx = 0;
      targetRy = 0;
      targetReveal = 0;
      targetSheen = 0;
      targetSx = 0;
      targetSy = 16;
      ensureRunning();
    });
  }

  // ===========================================================================
  // 8. SUBSYSTEM BOOTSTRAP
  // ===========================================================================
  function boot() {
    lavaController = typeof window.initWaterBackdrop === 'function'
      ? window.initWaterBackdrop()
      : null;
    initTheme();
    initIntroAnimation();
    initScrollAndZoomEngine();
    initProjectDrawer();
    initCopyEmail();
    initStarlinkMiniDemo();
    initContactPhotoCard();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();