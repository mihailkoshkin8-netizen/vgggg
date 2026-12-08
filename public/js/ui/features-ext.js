import { $, escapeHtml, formatTime } from '../core/utils.js';
import { state } from '../core/state.js';
import { bus } from '../core/bus.js';
import { App } from '../core/app.js';
import { API, appDownloadUrl } from '../net/api.js';
import { Connection } from '../net/connection.js';
import { getClientInfo } from '../core/appinfo.js';
import { notify } from './notifications.js';

/**
 * Новые функции:
 *  - ник в настройках
 *  - кнопка «Скачать приложение» в лобби (только в браузере) и выбор Android / Windows
 *  - окно «Вход ограничен» для устаревшего приложения
 *  - админка: устройства, ник и локальные эвенты в карточке игрока
 */

const PLATFORM_NAMES = { android: 'android', windows: 'windows', ios: 'ios', macos: 'macos', linux: 'linux', unknown: '?' };

function ensureCss() {
  if (document.getElementById('features2Css')) return;
  const link = document.createElement('link');
  link.id = 'features2Css';
  link.rel = 'stylesheet';
  link.href = 'css/features2.css';
  document.head.appendChild(link);
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} МБ`;
  if (n >= 1024) return `${Math.round(n / 1024)} КБ`;
  return `${n} Б`;
}

function appRoot() {
  return document.getElementById('app') || document.body;
}

// ------------------------------------------------------------------ скачивание приложения
async function fillChooser(box) {
  box.innerHTML = '<p class="fx-muted">Загрузка…</p>';
  let data = {};
  try {
    data = await API.appDownloads();
  } catch (error) {
    box.innerHTML = `<p class="fx-error">${escapeHtml(error.message || 'Не удалось получить список файлов')}</p>`;
    return;
  }
  const items = [
    ['android', '🤖', 'Android', '.apk'],
    ['windows', '🪟', 'Windows', '.exe'],
  ];
  box.innerHTML = items.map(([key, icon, title, ext]) => {
    const file = data[key];
    if (!file) return `<span class="fx-dl disabled"><b>${icon} ${title}</b><small>файл ${ext} пока не загружен</small></span>`;
    return `<a class="fx-dl" href="${escapeHtml(appDownloadUrl(key))}" download><b>${icon} ${title}</b><small>${escapeHtml(file.name)} · ${fmtSize(file.size)}</small></a>`;
  }).join('');
}

function closeChooser() {
  document.getElementById('fxChooser')?.remove();
}

function openChooser() {
  closeChooser();
  const overlay = document.createElement('div');
  overlay.id = 'fxChooser';
  overlay.className = 'fx-overlay';
  overlay.innerHTML = `
    <div class="fx-card">
      <h2>Скачать приложение</h2>
      <p class="fx-muted">Выбери свою систему:</p>
      <div class="fx-choices" id="fxChoices"></div>
      <button class="btn fx-close" type="button">Закрыть</button>
    </div>`;
  appRoot().appendChild(overlay);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target.closest('.fx-close')) closeChooser();
  });
  fillChooser(overlay.querySelector('#fxChoices'));
}

function initDownloadButton() {
  if (getClientInfo().client === 'app') return; // в самом приложении кнопка не нужна
  const menu = $('#menuScreen');
  if (!menu || $('#btnDownloadApp')) return;
  const button = document.createElement('button');
  button.id = 'btnDownloadApp';
  button.type = 'button';
  button.className = 'fx-download-btn';
  button.textContent = '⬇ Скачать приложение';
  button.addEventListener('click', openChooser);
  menu.appendChild(button);
}

// ------------------------------------------------------------------ устаревшее приложение
let outdatedShown = false;

function showOutdated(data = {}) {
  if (outdatedShown) return;
  outdatedShown = true;
  try { Connection.stop(); } catch { /* ignore */ }
  try { App.game?.halt?.(); } catch { /* ignore */ }
  bus.emit('app:fatal');
  document.querySelectorAll('.screen').forEach((screen) => screen.classList.add('hidden'));
  $('#hud')?.classList.add('hidden');

  const since = data.since
    ? new Date(data.since).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
  const yours = data.yourVersion && data.yourVersion !== '0.0.0' ? data.yourVersion : 'неизвестна';
  const overlay = document.createElement('div');
  overlay.id = 'fxOutdated';
  overlay.className = 'fx-overlay fx-solid';
  overlay.innerHTML = `
    <div class="fx-card">
      <div class="fx-icon">🚫</div>
      <h2>ВХОД ОГРАНИЧЕН</h2>
      <p>Поддержка версии вашего приложения (<b>${escapeHtml(yours)}</b>) прекращена.</p>
      <p class="fx-muted">Дата ограничения: <b>${escapeHtml(since)}</b>${data.requiredVersion ? `<br>Нужная версия: <b>${escapeHtml(data.requiredVersion)}</b>` : ''}</p>
      <p><b>Обновите приложение для входа.</b></p>
      <button class="btn btn-primary fx-open" type="button">⬇ Скачать приложение</button>
      <div class="fx-choices hidden" id="fxOutdatedChoices"></div>
    </div>`;
  appRoot().appendChild(overlay);
  overlay.querySelector('.fx-open').addEventListener('click', () => {
    const box = overlay.querySelector('#fxOutdatedChoices');
    box.classList.remove('hidden');
    fillChooser(box);
  });
}

// ------------------------------------------------------------------ ник
function initNick() {
  const actions = document.querySelector('#settingsScreen .settings-actions');
  if (!actions || document.getElementById('nickBox')) return;
  const form = document.createElement('form');
  form.id = 'nickBox';
  form.className = 'nick-box';
  form.innerHTML = `
    <label for="nickInput">Ник (для лидерборда и будущего мультиплеера)</label>
    <div class="nick-row">
      <input id="nickInput" maxlength="16" placeholder="Придумай ник, 3–16 символов" autocomplete="off" spellcheck="false">
      <button class="btn btn-primary" type="submit">Сохранить</button>
    </div>
    <p class="nick-note" id="nickNote">Вход в игру по-прежнему по HVID. Ник нужен только для рейтинга и мультиплеера.</p>`;
  actions.prepend(form);

  const input = form.querySelector('#nickInput');
  const note = form.querySelector('#nickNote');
  const button = form.querySelector('button');
  const fill = () => {
    if (document.activeElement !== input) input.value = state.profile?.nick || '';
  };
  fill();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    note.className = 'nick-note';
    note.textContent = 'Сохраняем…';
    try {
      const result = await API.setNick(input.value);
      if (state.profile) state.profile.nick = result.nick || '';
      input.value = result.nick || '';
      note.className = 'nick-note ok';
      note.textContent = result.nick ? `Ник сохранён: ${result.nick}` : 'Ник удалён';
      notify(result.nick ? 'Ник сохранён' : 'Ник удалён', 'success');
    } catch (error) {
      note.className = 'nick-note err';
      note.textContent = error.message || 'Не удалось сохранить ник';
    } finally {
      button.disabled = false;
    }
  });

  const screen = $('#settingsScreen');
  if (screen) {
    new MutationObserver(() => {
      if (!screen.classList.contains('hidden')) fill();
    }).observe(screen, { attributes: true, attributeFilter: ['class'] });
  }
}

// ------------------------------------------------------------------ админка: карточка игрока
function deviceLabel(info) {
  if (!info || !info.client) return '—';
  const platform = PLATFORM_NAMES[info.platform] || info.platform || '?';
  const kind = info.client === 'app'
    ? `app${info.appVersion && info.appVersion !== '0.0.0' ? ' ' + info.appVersion : ''}`
    : 'browser';
  return `"${platform}" (${kind})`;
}

function renderExtra(box, data) {
  const events = (data.localEvents || []).map((event) => `
    <div class="fx-event">
      <span>${escapeHtml(event.emoji || '✨')} <b>${escapeHtml(event.label || event.name)}</b> · ещё ${formatTime(event.endsAt - Date.now())}</span>
      <button class="stop-btn" type="button" data-fx-stop="${escapeHtml(event.id)}">Стоп</button>
    </div>`).join('');
  box.innerHTML = `
    <div class="fx-grid">
      <div><span>Ник</span><b>${escapeHtml(data.nick || '—')}</b></div>
      <div><span>Устройство регистрации</span><b>${escapeHtml(deviceLabel(data.regClient))}</b></div>
      <div><span>Устройство последнего захода</span><b>${escapeHtml(deviceLabel(data.lastClient))}</b></div>
    </div>
    <h4>Локальные эвенты игрока</h4>
    ${events || '<p class="fx-muted">Локальных эвентов нет.</p>'}`;
}

async function loadExtra(box, hvid) {
  try {
    const data = await API.adminPlayerExtra(hvid);
    if (box.isConnected) renderExtra(box, data);
  } catch (error) {
    if (box.isConnected) box.innerHTML = `<p class="fx-error">${escapeHtml(error.message || 'Не удалось загрузить данные')}</p>`;
  }
}

function injectPlayerExtra(body) {
  const detail = body.querySelector('.player-detail');
  if (!detail || detail.querySelector('#fxPlayerExtra')) return;
  const hvid = detail.querySelector('[data-hvid]')?.dataset.hvid;
  if (!hvid) return;
  const box = document.createElement('div');
  box.id = 'fxPlayerExtra';
  box.className = 'fx-extra';
  box.innerHTML = '<p class="fx-muted">Загрузка…</p>';
  const anchor = detail.querySelector('.detail-grid');
  if (anchor) anchor.after(box);
  else detail.prepend(box);

  box.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-fx-stop]');
    if (!button) return;
    button.disabled = true;
    try {
      const result = await API.adminStopPlayerEvent(hvid, button.dataset.fxStop);
      notify(result.removed ? 'Эвент остановлен' : 'Эвент уже закончился', 'success');
      await loadExtra(box, hvid);
    } catch (error) {
      button.disabled = false;
      notify(error.message || 'Не удалось остановить эвент', 'error');
    }
  });
  loadExtra(box, hvid);
}

function initAdminExtras() {
  const body = $('#adminBody');
  if (!body) return;
  new MutationObserver(() => injectPlayerExtra(body)).observe(body, { childList: true });
}

// ------------------------------------------------------------------ запуск
function init() {
  ensureCss();
  initNick();
  initDownloadButton();
  initAdminExtras();
}

bus.on('server:app-outdated', showOutdated);
init();
