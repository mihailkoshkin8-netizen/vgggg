import { $ } from '../core/utils.js';
import { bus } from '../core/bus.js';
import { state, clearSession } from '../core/state.js';
import { Connection } from '../net/connection.js';
import { App } from '../core/app.js';

let banInterval = null;
let fatalShown = false;
let banShown = false;
let deletedShown = false;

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

/** Табличка «Ваш аккаунт удалён»: дата, причина, HVID. После ОК старая сессия стирается, игра создаёт новый аккаунт. */
export function showDeleted(info = {}) {
  if (deletedShown) return;
  deletedShown = true;
  fatalShown = true;
  state.connection = 'kicked';
  stopEverything();
  hideAll();

  let overlay = document.getElementById('deletedOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'deletedOverlay';
    overlay.className = 'overlay';
    overlay.innerHTML = `
      <div class="ban-card">
        <div class="ban-icon">🗑️</div>
        <h2>АККАУНТ УДАЛЁН</h2>
        <p class="ban-reason">Причина: <b id="deletedReason">—</b></p>
        <p class="ban-timer">Дата удаления: <b id="deletedDate">—</b></p>
        <p class="ban-timer">HVID: <b id="deletedHvid">—</b></p>
        <p class="ban-timer">Аккаунт полностью удалён с сервера. После нажатия ОК можно начать заново с новым аккаунтом.</p>
        <button id="deletedOk" class="btn btn-danger">ОК</button>
      </div>`;
    (document.getElementById('app') || document.body).appendChild(overlay);
  }
  const at = Number(info.deletedAt) || Date.now();
  overlay.querySelector('#deletedReason').textContent = info.reason || 'без причины';
  overlay.querySelector('#deletedDate').textContent = new Date(at).toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  overlay.querySelector('#deletedHvid').textContent = info.hvid || '—';
  overlay.classList.remove('hidden');
  document.body.classList.add('crashed');
  overlay.querySelector('#deletedOk').onclick = () => {
    clearSession();
    window.location.reload();
  };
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

bus.on('server:deleted', (info) => showDeleted(info));
bus.on('server:ipban', (info) => showBan({
  until: Number(info?.until) || 0,
  reason: `IP-адрес заблокирован: ${info?.reason || 'без причины'}`,
}));
