import { $ } from '../core/utils.js';
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { Connection } from '../net/connection.js';
import { App } from '../core/app.js';

let banInterval = null;
let fatalShown = false;
let banShown = false;

function hideAll() {
  document.querySelectorAll('.screen').forEach((screen) => screen.classList.add('hidden'));
  $('#hud')?.classList.add('hidden');
  $('#notifications')?.replaceChildren();
  $('#eventIcons')?.replaceChildren();
}

function stopEverything() {
  try { Connection.stop(); } catch { /* ignore */ }
  try { App.game?.halt?.(); } catch { /* ignore */ }
  bus.emit('app:fatal');
}

export function showBan(info) {
  if (banShown) return;
  banShown = true;
  state.connection = 'banned';
  stopEverything();
  hideAll();

  const overlay = $('#banOverlay');
  const reason = $('#banReason');
  const timer = $('#banTimer');
  if (!overlay) return;

  reason.textContent = info.reason || 'без причины';
  overlay.classList.remove('hidden');
  document.body.classList.add('crashed');

  const tick = () => {
    const left = Math.max(0, Number(info.until) - Date.now());
    timer.textContent = left > 0 ? formatLeft(left) : 'срок истёк — перезапусти игру';
  };
  tick();
  if (banInterval) clearInterval(banInterval);
  banInterval = setInterval(tick, 1000);
}

function formatLeft(ms) {
  const total = Math.ceil(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days} д ${hours} ч ${minutes} мин`;
  if (hours > 0) return `${hours} ч ${minutes} мин ${seconds} сек`;
  return `${minutes} мин ${seconds} сек`;
}

export function fatal(title, text, code = '') {
  if (fatalShown) return;
  fatalShown = true;
  state.connection = 'kicked';
  stopEverything();
  hideAll();

  const overlay = $('#fatalOverlay');
  if (!overlay) return;
  $('#fatalTitle').textContent = title || 'Приложение закрыто';
  $('#fatalText').textContent = text || '';
  $('#fatalCode').textContent = code ? `code: ${code}` : '';
  overlay.classList.remove('hidden');
  document.body.classList.add('crashed');
}

export function isFatal() {
  return fatalShown || banShown;
}

export function bindBanButton() {
  const button = $('#banOk');
  if (!button) return;
  button.addEventListener('click', () => {
    if (banInterval) clearInterval(banInterval);
    banInterval = null;
    $('#banOverlay')?.classList.add('hidden');
    fatal('Приложение закрыто', 'Аккаунт забанен. Игра завершена.', 'banned');
    // Best effort on Android WebView / Capacitor.
    try { window.navigator.app?.exitApp?.(); } catch { /* ignore */ }
  });
}
