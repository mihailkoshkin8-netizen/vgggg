/**
 * Loads Three.js (r128) in this order:
 *   1. /vendor/three.min.js  — cached proxy on our own game server
 *   2. assets/three.min.js   — drop a local copy here for a fully offline build
 *   3. CDN fallbacks
 *
 * main.js awaits window.__threeReady before creating the WebGL renderer.
 */
(function () {
  var apiBase = String(window.__GOLDA_API_BASE__ || '').replace(/\/+$/, '');
  const sources = [
    apiBase ? apiBase + '/vendor/three.min.js' : '/vendor/three.min.js',
    'assets/three.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js',
    'https://unpkg.com/three@0.128.0/build/three.min.js',
  ];

  const SOURCE_TIMEOUT = 5000;
  let index = 0;
  let settled = false;
  let resolveReady;
  let rejectReady;

  window.__threeReady = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  function finishOk() {
    if (settled) return;
    settled = true;
    resolveReady(window.THREE);
  }

  function finishError() {
    if (settled) return;
    settled = true;
    rejectReady(new Error('Не удалось загрузить Three.js'));
  }

  function next() {
    if (settled) return;
    if (window.THREE) return finishOk();
    if (index >= sources.length) return finishError();

    const script = document.createElement('script');
    script.src = sources[index++];
    script.async = true;

    const timer = setTimeout(() => {
      if (settled) return;
      script.onload = null;
      script.onerror = null;
      script.remove();
      next();
    }, SOURCE_TIMEOUT);

    script.onload = () => {
      clearTimeout(timer);
      if (window.THREE) finishOk();
      else next();
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      next();
    };
    document.head.appendChild(script);
  }

  if (window.THREE) finishOk();
  else next();
})();
