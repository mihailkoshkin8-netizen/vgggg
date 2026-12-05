/**
 * Адрес игрового сервера для приложения.
 *
 * - Обычный веб на этом же сервере (Suga/Netrun) — API берётся с того же origin.
 * - APK / file:// / Capacitor — используется абсолютный адрес ниже.
 *
 * Файл подключён как обычный <script> ДО three-loader и main.js, чтобы адрес
 * был доступен и загрузчику Three.js, и модулям.
 */
(function () {
  var PRODUCTION_API = 'https://3d6eyih2bw6a-production-gyl8d4of.us-central1.suga.run';
  var isPackagedApp = location.protocol === 'file:'
    || location.hostname === 'appassets.androidplatform.net'
    || Boolean(window.Capacitor);

  window.__GOLDA_API_BASE__ = isPackagedApp ? PRODUCTION_API : '';
  window.__GOLDA_IS_APP__ = isPackagedApp;
  window.__GOLDA_SERVER_PORT__ = 3000; // внутренний порт сервера на хостинге
})();
