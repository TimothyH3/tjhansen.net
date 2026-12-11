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
  // 4B. EXPANDABLE BENTO PROJECT CARDS
  // ===========================================================================
  function initBentoCardExpansion() {
    const cards = document.querySelectorAll('.project-bento-card');

    function collapseCard(c) {
      c.classList.remove('is-expanded');
      const btn = c.querySelector('.bento-expand-btn');
      const body = c.querySelector('.bento-expandable-body');
      if (btn) {
        btn.setAttribute('aria-expanded', 'false');
      }
      if (body) {
        body.setAttribute('aria-hidden', 'true');
      }
    }

    function expandCard(c) {
      c.classList.add('is-expanded');
      const btn = c.querySelector('.bento-expand-btn');
      const body = c.querySelector('.bento-expandable-body');
      if (btn) {
        btn.setAttribute('aria-expanded', 'true');
      }
      if (body) {
        body.setAttribute('aria-hidden', 'false');
      }
    }

    cards.forEach(card => {
      const toggleBtn = card.querySelector('.bento-expand-btn');

      function handleToggle() {
        const willExpand = !card.classList.contains('is-expanded');

        // Close any other open card so only one card is expanded at a time
        cards.forEach(otherCard => {
          if (otherCard !== card && otherCard.classList.contains('is-expanded')) {
            collapseCard(otherCard);
          }
        });

        if (willExpand) {
          expandCard(card);
        } else {
          collapseCard(card);
        }

        // Update document scroll geometry after height transition
        setTimeout(() => {
          if (typeof measureLayoutGeometry === 'function') {
            measureLayoutGeometry();
          }
        }, 300);
      }

      if (toggleBtn) {
        toggleBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          handleToggle();
        });
      }

      card.addEventListener('click', (e) => {
        // Only toggle card expansion if user didn't click links, inspect/readme button, or interactive demo
        if (e.target.closest('a') || e.target.closest('.inspect-btn') || e.target.closest('.starlink-mini-demo')) {
          return;
        }
        handleToggle();
      });
    });
  }

  // ===========================================================================
  // 5. ARCHITECTURAL SPECIFICATION DRAWER CONTROLLER
  // ===========================================================================
  function initProjectDrawer() {
    const readmeDatabase = {
      'compass': {
        title: 'Come Together Compass',
        subtitle: 'Community Aid Platform (ASU Capstone #38 - Team of 5 for Community Pay It Forward)',
        fileTag: 'README.md',
        image: 'assets/images/compass-map-preview.jpg',
        repoUrl: 'https://github.com/Come-Together-Compass/Come-Together-Compass-Public',
        contentHtml: `
          <div class="readme-header">
            <h1 class="readme-h1">Come Together Compass</h1>
            <p class="readme-subtitle">Community Pay It Forward – ASU Capstone #38 (Team of 5)</p>
            <div class="readme-badges">
              <span class="readme-badge">Vue 3</span>
              <span class="readme-badge">TypeScript</span>
              <span class="readme-badge">Pinia</span>
              <span class="readme-badge">Express 5</span>
              <span class="readme-badge">Prisma</span>
              <span class="readme-badge">PostgreSQL</span>
              <span class="readme-badge">Python ETL</span>
            </div>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Overview</h2>
            <p>A community resource discovery platform built for Arizona State University Capstone (#38) with sponsor Community Pay It Forward. Connects individuals and families with verified food, housing, healthcare, crisis, and virtual support services without requiring accounts or collecting personal data.</p>
            <p><strong>Public Hosting Notice:</strong> Hosted publicly with the explicit approval of the project sponsor as a non-commercial educational platform.</p>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Key Features</h2>
            <ul class="readme-list">
              <li><strong>Interactive Resource Map:</strong> Vue 3 and Leaflet map supporting live search, category/tag filters, proximity sorting, and preference-based ranking.</li>
              <li><strong>Privacy-First Chatbot:</strong> Local Pinia session state (with optional tab-scoped sessionStorage resume cleared on tab close) and crisis keyword detection surfacing 911/988/hotline resources immediately.</li>
              <li><strong>Automated Python ETL Pipeline:</strong> Ingests public records from IRS 990 BMF, ProPublica, HUD, SAMHSA, and OSM Overpass into an Open Referral relational schema with automated deduplication and U.S. Census Bureau geocoding.</li>
              <li><strong>Validated REST API:</strong> Express 5 backend guarded by Zod schemas and parameterized Prisma queries against <code>flattened_resources_view</code>.</li>
            </ul>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Architecture &amp; Tech Stack</h2>
            <table class="readme-table">
              <thead>
                <tr>
                  <th>Layer</th>
                  <th>Technology</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>Front-end</td><td>Vue 3 (Composition API, Vite), TypeScript</td></tr>
                <tr><td>State &amp; Privacy</td><td>Pinia (Memory-first session, zero tracking DB)</td></tr>
                <tr><td>Maps &amp; Geocoding</td><td>Leaflet, OpenStreetMap, U.S. Census Bureau API</td></tr>
                <tr><td>Backend &amp; Data</td><td>Express 5, Zod, Prisma ORM, PostgreSQL</td></tr>
                <tr><td>ETL Pipeline</td><td>Python 3.10+ (IRS 990, SAMHSA, HUD, Open Referral)</td></tr>
                <tr><td>Testing</td><td>Vitest, Cypress E2E</td></tr>
              </tbody>
            </table>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Getting Started</h2>
            <p>Prerequisites: Node.js 20+, PostgreSQL 14+, and Python 3.10+ (optional for ETL).</p>
            <pre class="readme-code"><code># Clone repository
git clone https://github.com/Come-Together-Compass/Come-Together-Compass-Public.git
cd Come-Together-Compass-Public

# Install dependencies &amp; configure environment
npm install
cp .env.template .env

# Migrate and seed database
npx prisma migrate dev
npx prisma db seed

# Run API server (4000) &amp; Vite client (5173)
npm run server
npm run dev</code></pre>
          </div>
        `
      },
      'starlink-tracker': {
        title: 'Starlink Residential Cost Map',
        subtitle: 'Nationwide Geospatial Price & Surcharge Tracker',
        fileTag: 'README.md',
        image: 'assets/images/starlink-map-preview.jpg',
        repoUrl: 'https://github.com/TimothyH3/Starlink-Price-Map',
        contentHtml: `
          <div class="readme-header">
            <h1 class="readme-h1">Starlink Price Map</h1>
            <p class="readme-subtitle">Geospatial map tracking Starlink Residential monthly service costs, regional pricing tiers, and demand surcharges across the United States.</p>
            <div class="readme-badges">
              <span class="readme-badge">Cloudflare Workers</span>
              <span class="readme-badge">TypeScript</span>
              <span class="readme-badge">Supabase PostGIS</span>
              <span class="readme-badge">Uber H3</span>
              <span class="readme-badge">Leaflet</span>
            </div>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">About The Project</h2>
            <p>This application maps Starlink Residential service pricing across the continental United States. It identifies regional price adjustments, base rates, upfront hardware surcharges, and cell capacity statuses.</p>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Why I Built This</h2>
            <p>I travel full-time and frequently change my Starlink Residential service address to stay connected. Starlink monthly rates vary depending on location:</p>
            <ul class="readme-list">
              <li><strong>Discounted regions:</strong> Cost between $27.50 and $55.00/month.</li>
              <li><strong>Standard regions:</strong> Cost $120.00/month.</li>
              <li><strong>Congested / High-Demand regions:</strong> Incur a monthly surcharge reaching $130–$170+/month plus upfront hardware adjustment fees.</li>
            </ul>
            <p>Because Starlink does not provide a public pricing map, finding low-cost service areas previously required repeatedly entering dummy addresses into their signup form. I engineered this tool to visualize and forecast internet expenses along my route.</p>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Respectful Server Traffic Methods</h2>
            <p>To respect Starlink's servers and prevent unnecessary load, the system implements polite data collection and aggressive spatial caching:</p>
            <ul class="readme-list">
              <li><strong>Conservative Edge Cron:</strong> A scheduled Cloudflare Worker runs once every 10 minutes (6 queries per hour, occasionally up to 12).</li>
              <li><strong>PostGIS Spatial Proximity Caching:</strong> When an address or cell is queried, the database first searches within a 25km radius. Existing data is reused without querying upstream servers.</li>
              <li><strong>Water Body &amp; Boundary Exclusion:</strong> Ray-casting filters skip cell coordinates over oceans and large bodies of water (such as the Great Lakes).</li>
            </ul>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Built With</h2>
            <table class="readme-table">
              <thead>
                <tr>
                  <th>Component</th>
                  <th>Technology</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>Hexagonal Indexing</td><td>Uber H3 (Resolution 5 cells, ~12.5 km circumradius)</td></tr>
                <tr><td>Spatial Database</td><td>Supabase PostgreSQL with PostGIS extension</td></tr>
                <tr><td>Edge Micro-Sampling</td><td>Cloudflare Workers (TypeScript)</td></tr>
                <tr><td>Interactive Map</td><td>Leaflet, OpenStreetMap raster tiles</td></tr>
                <tr><td>Search &amp; Geocoding</td><td>OpenStreetMap Nominatim with debounced autocomplete</td></tr>
              </tbody>
            </table>
          </div>

          <div class="readme-section">
            <h2 class="readme-h2">Explore Live</h2>
            <p>View the live full-screen interactive map: <a href="/starlink-map" class="readme-link">tjhansen.net/starlink-map</a></p>
          </div>
        `
      }
    };

    const drawerBackdrop = document.getElementById('spec-drawer-backdrop');
    const drawerCloseBtn = document.getElementById('drawer-close-btn');
    const drawerContent = document.getElementById('drawer-content');
    const drawerFileTag = document.getElementById('drawer-file-tag');

    function openDrawer(key) {
      const data = readmeDatabase[key];
      if (!data || !drawerContent) return;

      if (drawerFileTag) drawerFileTag.textContent = data.fileTag || 'README.md';

      drawerContent.innerHTML = `
        <div class="readme-doc-container">
          <div class="readme-doc-banner">
            <img src="${data.image}" alt="${data.title}" class="readme-banner-img">
          </div>
          ${data.contentHtml}
          <div class="readme-footer-actions">
            <a href="${data.repoUrl || 'https://github.com/TimothyH3'}" target="_blank" rel="noopener noreferrer" class="minimal-btn primary-btn">
              <span>View Repository on GitHub</span>
            </a>
          </div>
        </div>
      `;

      if (drawerBackdrop) {
        drawerBackdrop.classList.add('open');
        drawerBackdrop.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
      }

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

    // Modal popup elements
    const modalBackdrop = document.getElementById('demo-modal-backdrop');
    const modalSlot = document.getElementById('demo-modal-slot');
    const modalCloseBtn = document.getElementById('demo-modal-close');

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
    let isModalOpen = false;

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
            resumeAutopilotLater();
          }
        }
      }
      viewport.addEventListener('pointerup', stopDrag);
      viewport.addEventListener('pointercancel', stopDrag);
    }

    // Modal Popup Lifecycle
    function openModal() {
      if (isModalOpen || !modalBackdrop || !modalSlot || !viewport) return;
      isModalOpen = true;
      modalSlot.appendChild(viewport);
      modalBackdrop.classList.add('is-open');
      modalBackdrop.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      setTimeout(() => {
        setTransform(currentX, currentY);
      }, 40);
    }

    function closeModal() {
      if (!isModalOpen || !container || !viewport) return;
      isModalOpen = false;
      container.appendChild(viewport);
      modalBackdrop.classList.remove('is-open');
      modalBackdrop.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      setTimeout(() => {
        setTransform(currentX, currentY);
      }, 40);
    }

    // Clicking demo card expands as a popup modal (unless dragging or clicking a hex)
    container.addEventListener('click', (e) => {
      if (isModalOpen || dragMoved || e.target.closest('.demo-hex')) {
        return;
      }
      openModal();
    });

    if (modalCloseBtn) {
      modalCloseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      });
    }

    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', (e) => {
        if (e.target === modalBackdrop) {
          closeModal();
        }
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isModalOpen) {
        closeModal();
      }
    });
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
    initBentoCardExpansion();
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