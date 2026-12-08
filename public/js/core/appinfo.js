/**
 * Определяет, где запущена игра: в приложении (apk/exe) или в браузере.
 * Приложение даёт сигнал одним из способов (достаточно любого):
 *   1) в User-Agent есть метка  GoldaApp/1.4.0 (android)  или  GoldaApp/1.4.0 (windows)
 *   2) до загрузки страницы выставлен  window.GOLDA_APP = { platform: 'android', version: '1.4.0' }
 * Запасные признаки (без версии): Capacitor, Electron, window.__GOLDA_IS_APP__.
 */
const UA = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
let cached = null;

function guessPlatform() {
  if (/Android/i.test(UA)) return 'android';
  if (/iPhone|iPad|iPod/i.test(UA)) return 'ios';
  if (/Windows/i.test(UA)) return 'windows';
  if (/Mac OS X|Macintosh/i.test(UA)) return 'macos';
  if (/Linux|X11/i.test(UA)) return 'linux';
  return 'unknown';
}

export function getClientInfo() {
  if (cached) return cached;
  const w = typeof window !== 'undefined' ? window : {};
  const global = w.GOLDA_APP && typeof w.GOLDA_APP === 'object' ? w.GOLDA_APP : null;
  const mark = /GoldaApp\/([0-9A-Za-z.\-]+)\s*\(([a-z]+)\)/i.exec(UA);
  const capacitor = Boolean(w.Capacitor && typeof w.Capacitor.isNativePlatform === 'function' && w.Capacitor.isNativePlatform());
  const electron = /Electron\//i.test(UA);
  const legacy = w.__GOLDA_IS_APP__ === true;
  const isApp = Boolean(global || mark || capacitor || electron || legacy);

  let platform = guessPlatform();
  let version = '0.0.0';
  if (mark) { platform = mark[2].toLowerCase(); version = mark[1]; }
  if (global) {
    if (global.platform) platform = String(global.platform).toLowerCase();
    if (global.version) version = String(global.version);
  } else if (!mark && capacitor && typeof w.Capacitor.getPlatform === 'function') {
    platform = String(w.Capacitor.getPlatform() || platform).toLowerCase();
  }
  cached = {
    client: isApp ? 'app' : 'browser',
    platform: isApp ? platform : guessPlatform(),
    appVersion: isApp ? version : '',
  };
  return cached;
}
