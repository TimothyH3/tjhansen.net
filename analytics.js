(function () {
  'use strict';

  var ENDPOINT = 'https://starlink-surcharge-worker.starlink-surcharge-map.workers.dev/api/track';

  function getDeviceCategory() {
    var w = window.innerWidth || document.documentElement.clientWidth || 1024;
    if (w <= 768) return 'mobile';
    if (w <= 1024) return 'tablet';
    return 'desktop';
  }

  function dispatch(payload) {
    try {
      var json = JSON.stringify(payload);
      if (navigator.sendBeacon) {
        var blob = new Blob([json], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(ENDPOINT, blob)) return;
      }
      if (window.fetch) {
        window.fetch(ENDPOINT, {
          method: 'POST',
          body: json,
          keepalive: true,
          mode: 'cors'
        }).catch(function () {});
      }
    } catch (e) {}
  }

  function track(eventName, metric) {
    dispatch({
      site: 'portfolio',
      events: [{
        event: eventName,
        metric: metric || 'default',
        ref: document.referrer || ''
      }]
    });
  }

  track('page_view', getDeviceCategory());

  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!target || !target.closest) return;

    if (target.closest('#starlink-mini-demo')) {
      track('demo_open', 'starlink-preview');
      return;
    }

    var inspectBtn = target.closest('.inspect-btn');
    if (inspectBtn) {
      var projKey = inspectBtn.getAttribute('data-project') || 'unknown';
      track('project_inspect', projKey);
      return;
    }

    var resumeLink = target.closest('a.resume-btn, a[href*="resume.pdf"]');
    if (resumeLink) {
      track('resume_click', 'resume.pdf');
      return;
    }

    var copyBtn = target.closest('#copy-email-btn, .copy-btn, [data-copy-email]');
    if (copyBtn) {
      track('contact_copy', 'email');
      return;
    }

    var anchor = target.closest('a[href]');
    if (!anchor) return;
    var href = anchor.getAttribute('href') || '';
    if (href.indexOf('/starlink-map') !== -1) {
      track('starlink_map_click', anchor.classList.contains('demo-modal-link') ? 'demo-modal' : 'card-link');
      return;
    }

    if (/^https?:\/\//i.test(href)) {
      try {
        var parsed = new URL(href);
        if (parsed.hostname && parsed.hostname !== window.location.hostname) {
          track('outbound_click', parsed.hostname.replace(/^www\./, ''));
        }
      } catch (err) {}
    }
  }, true);
})();
