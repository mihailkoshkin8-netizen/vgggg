import { $, escapeHtml, formatNumber, goldIcon, formatTime } from '../core/utils.js';
import { CONFIG } from '../core/config.js';
import { state, setProfile, setEvents, isStaff, getRank } from '../core/state.js';
import { API } from '../net/api.js';
import { notify } from './notifications.js';
import { showScreen } from './screens.js';
import { pollOnce } from '../net/sync.js';

let activeTab = 'packs';
let busy = false;
let handlers = {};
let consoleLines = [];
let playerSearch = '';
let playerRows = [];
let playerDetail = null;
let playerTempPassword = '';
let playerLoading = false;
let playerSearchTimer = null;

export function initAdmin(options = {}) {
  handlers = options;

  $('#adminTabs')?.addEventListener('click', (event) => {
    const button = event.target.closest('.tab');
    if (!button) return;
    activeTab = button.dataset.tab;
    for (const tab of $('#adminTabs').querySelectorAll('.tab')) tab.classList.toggle('active', tab === button);
    renderAdmin();
  });

  $('#adminBody')?.addEventListener('click', async (event) => {
    const download = event.target.closest('[data-storage-download]');
    if (download) {
      await downloadDb();
      return;
    }
    const backup = event.target.closest('[data-storage-backup]');
    if (backup) {
      await backupDb();
      return;
    }
    const open = event.target.closest('[data-player-open]');
    if (open) {
      await openPlayer(open.dataset.playerOpen);
      return;
    }
    const back = event.target.closest('[data-player-back]');
    if (back) {
      playerDetail = null;
      playerTempPassword = '';
      renderAdmin();
      return;
    }
    const refresh = event.target.closest('[data-player-refresh]');
    if (refresh) {
      await loadPlayers();
      return;
    }
    const action = event.target.closest('[data-player-action]');
    if (action) {
      await playerAction(action.dataset.playerAction, action.dataset.hvid || playerDetail?.hvid || '');
      return;
    }
    const pack = event.target.closest('[data-pack]');
    if (pack && !pack.disabled) {
      await grantPack(Number(pack.dataset.pack));
      return;
    }
    const stop = event.target.closest('[data-stop-event]');
    if (stop) await stopEvent(stop.dataset.stopEvent);
  });

  $('#adminBody')?.addEventListener('input', (event) => {
    if (event.target.id !== 'playerSearch') return;
    playerSearch = event.target.value;
    clearTimeout(playerSearchTimer);
    playerSearchTimer = setTimeout(() => loadPlayers(), 260);
  });

  $('#adminBody')?.addEventListener('submit', async (event) => {
    if (event.target.id === 'eventForm') {
      event.preventDefault();
      await startEvent(new FormData(event.target));
    } else if (event.target.id === 'consoleForm') {
      event.preventDefault();
      const input = event.target.querySelector('input[name="line"]');
      const line = input.value.trim();
      if (!line) return;
      input.value = '';
      await runCommand(line);
    }
  });
}

export function openAdmin() {
  if (!isStaff()) {
    notify('Админка доступна только модераторам и админам', 'error');
    return;
  }
  activeTab = 'packs';
  playerDetail = null;
  playerTempPassword = '';
  for (const tab of $('#adminTabs')?.querySelectorAll('.tab') || []) {
    tab.classList.toggle('hidden', tab.dataset.tab === 'players' && getRank() !== 'admin');
    tab.classList.toggle('active', tab.dataset.tab === 'packs');
  }
  $('#adminRank').textContent = CONFIG.ranks[getRank()]?.label || '—';
  renderAdmin();
  showScreen('adminScreen');
}

export function renderAdmin() {
  const body = $('#adminBody');
  if (!body) return;
  if (activeTab === 'packs') renderPacks(body);
  else if (activeTab === 'events') renderEvents(body);
  else if (activeTab === 'players') renderPlayers(body);
  else renderConsole(body);
}

function packLimitText(pack, rank) {
  if (rank === 'admin') return 'без лимита';
  if (pack.locked) return '🔒 только админ';
  if (pack.remaining === null || pack.remaining === undefined) return '';
  const period = pack.period === 'week' ? 'в неделю' : 'в день';
  return `осталось ${pack.remaining}/${pack.limit} ${period}`;
}

function renderPacks(body) {
  const rank = getRank();
  const packs = state.packs || [];
  const cards = packs.map((pack) => {
    const locked = rank !== 'admin' && !pack.allowed;
    const classes = ['pack-card', locked ? 'locked' : '', pack.remaining === 0 ? 'disabled' : ''].join(' ');
    return `
      <button class="${classes}" data-pack="${pack.amount}" ${locked ? 'disabled' : ''}>
        ${locked ? '<span class="pack-lock">🔒</span>' : ''}
        <span class="pack-amount">${goldIcon(20)}${escapeHtml(pack.label || formatNumber(pack.amount))}</span>
        <span class="pack-label">голды</span>
        <span class="pack-limit">${packLimitText(pack, rank)}</span>
      </button>`;
  }).join('');

  body.innerHTML = `
    <section class="admin-section">
      <h3 class="admin-section-title">Паки голды</h3>
      <p class="admin-section-sub">${rank === 'admin'
        ? 'Админ может выдавать паки без ограничений.'
        : 'Модератор: 100 голды — 5 раз в день, 1.000 голды — 1 раз в неделю. Остальные паки заблокированы.'}</p>
      <div class="pack-grid">${cards || '<p class="admin-section-sub">Паки не загрузились с сервера.</p>'}</div>
    </section>`;
}

function renderEvents(body) {
  const rank = getRank();
  const events = CONFIG.events || [];
  const active = state.events || [];
  const options = events.map((event) => `<option value="${escapeHtml(event.id)}">${event.emoji} ${escapeHtml(event.name)}</option>`).join('');

  body.innerHTML = `
    <section class="admin-section">
      <h3 class="admin-section-title">Эвенты</h3>
      <p class="admin-section-sub">${rank === 'admin'
        ? 'Админ: любой эвент, локально или на весь сервер, любая длительность (без практического лимита).'
        : 'Модератор: только локально себе, 10 минут, 1 раз в день.'}</p>

      <form id="eventForm" class="event-controls">
        <h4>Запустить эвент</h4>
        <div class="field">
          <label>Эвент</label>
          <select name="event">${options}</select>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Куда</label>
            <select name="scope" ${rank === 'moderator' ? 'disabled' : ''}>
              <option value="server" ${rank === 'moderator' ? 'disabled' : ''}>Весь сервер</option>
              <option value="client" ${rank === 'moderator' ? 'selected' : ''}>Один игрок</option>
            </select>
          </div>
          <div class="field">
            <label>HVID игрока</label>
            <input name="hvid" inputmode="numeric" maxlength="6" value="${escapeHtml(state.profile?.hvid || '')}" ${rank === 'moderator' ? 'readonly' : ''}>
          </div>
        </div>
        <div class="field">
          <label>Минуты</label>
          <input name="minutes" type="number" min="1" max="${rank === 'admin' ? 525600 : 10}" value="${rank === 'admin' ? 30 : 10}" ${rank === 'moderator' ? 'readonly' : ''}>
        </div>
        <button class="btn btn-primary" type="submit">Запустить</button>
      </form>

      <div class="active-events" id="activeEvents">
        ${renderActiveEvents(active)}
      </div>
    </section>`;
}

function renderActiveEvents(active) {
  if (!active.length) return '<p class="admin-section-sub" style="margin:0">Активных эвентов нет.</p>';
  const rank = getRank();
  return active.map((event) => {
    const canStop = rank === 'admin' || (event.scope !== 'global' && event.hvid === state.profile?.hvid);
    return `
    <div class="active-event">
      <span>${event.emoji} <b>${escapeHtml(event.label)}</b> · ${event.scope === 'global' ? 'сервер' : 'HVID ' + escapeHtml(event.hvid)} · ${formatTime(event.endsAt - Date.now())}</span>
      ${canStop ? `<button class="stop-btn" data-stop-event="${escapeHtml(event.id)}">Стоп</button>` : ''}
    </div>`;
  }).join('');
}

function renderConsole(body) {
  body.innerHTML = `
    <section class="admin-section">
      <h3 class="admin-section-title">Консоль команд</h3>
      <p class="admin-section-sub">Команды выполняются на сервере от твоего имени. Введи help для списка.</p>
      <div class="console-box">
        <div class="console-log" id="consoleLog"></div>
        <form id="consoleForm" class="console-input-row">
          <input class="console-input" name="line" placeholder="addvalue 123456 1000 gold" autocomplete="off" spellcheck="false">
          <button class="console-send" type="submit">▶</button>
        </form>
        <p class="console-hint">Подсказка: event start gold2 client 123456 10 · ban 123456 2h читы · announcement "Привет"</p>
      </div>
    </section>`;

  const log = $('#consoleLog');
  if (!log) return;
  if (!consoleLines.length) {
    addConsoleLine('> help — список команд', 'sys');
    addConsoleLine('> event list — активные эвенты', 'sys');
  } else {
    for (const line of consoleLines) addConsoleLine(line.text, line.cls, false);
  }
  log.scrollTop = log.scrollHeight;
}

function addConsoleLine(text, cls = '', store = true) {
  const log = $('#consoleLog');
  if (!log) return;
  const node = document.createElement('div');
  node.className = cls;
  node.textContent = text;
  log.appendChild(node);
  log.scrollTop = log.scrollHeight;
  if (store) {
    consoleLines.push({ text, cls });
    if (consoleLines.length > 120) consoleLines.shift();
  }
}

async function grantPack(amount) {
  if (busy) return;
  busy = true;
  try {
    const result = await API.grantPack(amount);
    setProfile(result.profile);
    state.packs = result.packs || state.packs;
    notify(`+${formatNumber(result.amount)} голды`, 'gold');
    renderAdmin();
    handlers.onProfile?.();
  } catch (error) {
    notify(error.message || 'Не удалось выдать пак', 'error');
  } finally {
    busy = false;
  }
}

async function startEvent(formData) {
  if (busy) return;
  busy = true;
  try {
    const name = formData.get('event');
    const scope = formData.get('scope') === 'server' ? 'global' : 'local';
    const hvid = String(formData.get('hvid') || '').trim();
    const minutes = Math.max(1, Number(formData.get('minutes') || 10));
    const result = await API.adminEvent({ action: 'start', name, scope, hvid, minutes });
    setProfile(result.profile);
    setEvents(result.events || []);
    notify(`Эвент запущен: ${result.event?.label || name}`, 'success');
    renderAdmin();
    handlers.onProfile?.();
  } catch (error) {
    notify(error.message || 'Не удалось запустить эвент', 'error');
  } finally {
    busy = false;
  }
}

async function stopEvent(eventId) {
  if (busy) return;
  const event = (state.events || []).find((e) => e.id === eventId);
  if (!event) return;
  busy = true;
  try {
    const result = await API.adminEvent({
      action: 'stop',
      name: event.name,
      scope: event.scope === 'global' ? 'global' : 'local',
      hvid: event.hvid || '',
    });
    setEvents(result.events || []);
    notify('Эвент остановлен', 'success');
    renderAdmin();
  } catch (error) {
    notify(error.message || 'Не удалось остановить эвент', 'error');
  } finally {
    busy = false;
  }
}

async function runCommand(line) {
  addConsoleLine(`> ${line}`, 'cmd');
  if (line === 'clear' || line === 'cls') {
    consoleLines = [];
    renderAdmin();
    return;
  }
  try {
    const result = await API.command(line);
    addConsoleLine(result.output || 'OK');
    if (result.profile) setProfile(result.profile);
    setTimeout(() => pollOnce(), 300);
  } catch (error) {
    addConsoleLine(error.message || 'Ошибка команды', 'err');
  }
}

function formatStamp(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function countryFlag(code) {
  const value = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(value)) return '🌐';
  return String.fromCodePoint(...[...value].map((char) => 127397 + char.charCodeAt(0)));
}

function passwordCell(player) {
  return player.hasPassword
    ? '<span class="player-blur" title="Пароль хранится хэшем. Нажми на игрока → Сбросить пароль.">••••••••</span>'
    : '<span class="player-muted">не задан</span>';
}

function statusCell(player) {
  return player.banned
    ? '<span class="player-badge banned">🔴 БАН</span>'
    : '<span class="player-badge alive">🟢 живой</span>';
}

function renderPlayers(body) {
  if (getRank() !== 'admin') {
    body.innerHTML = '<section class="admin-section"><h3 class="admin-section-title">Сервер</h3><p class="admin-section-sub">Раздел доступен только администратору.</p></section>';
    return;
  }

  if (playerDetail) {
    renderPlayerDetail(body);
    return;
  }

  body.innerHTML = `
    <section class="admin-section">
      <h3 class="admin-section-title">Сервер · игроки</h3>
      <p class="admin-section-sub">Сначала онлайн, потом оффлайн. Нажми на строку — откроется полная карточка с кнопками.</p>
      <div class="storage-status" id="storageStatus">Проверяем диск…</div>
      <div class="players-toolbar">
        <input id="playerSearch" class="players-search" value="${escapeHtml(playerSearch)}" placeholder="Поиск по HVID..." inputmode="numeric" autocomplete="off">
        <button class="players-refresh" data-player-refresh>Обновить</button>
        <span class="players-count" id="playersCount">—</span>
      </div>
      <div class="players-list" id="playersList"><div class="players-empty">Загрузка…</div></div>
    </section>`;
  loadStorage();
  loadPlayers();
}

async function loadStorage() {
  const node = $('#storageStatus');
  if (!node) return;
  try {
    const storage = await API.adminStorage();
    if (storage.persistent) {
      node.className = 'storage-status ok';
      node.innerHTML = `<b>Постоянный диск подключён</b> · ${escapeHtml(storage.dataDir)} · бэкапов: ${formatNumber(storage.backupCount)} <button class="storage-mini" data-storage-backup>Сделать бэкап</button> <button class="storage-mini" data-storage-download>Скачать базу</button>`;
    } else {
      node.className = 'storage-status warn';
      node.innerHTML = `<b>База на временном диске — при деплое сотрётся!</b> Подключи Railway Volume на <code>/data</code> и переменную <code>DATA_DIR=/data</code>. <button class="storage-mini" data-storage-download>Скачать базу</button>`;
    }
  } catch (error) {
    node.className = 'storage-status warn';
    node.textContent = error.message || 'Не удалось проверить диск';
  }
}

async function downloadDb() {
  try {
    const payload = await API.adminExportDb();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `golda-db-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    notify('База скачана', 'success');
  } catch (error) {
    notify(error.message || 'Не удалось скачать базу', 'error');
  }
}

async function backupDb() {
  try {
    await API.adminBackup();
    await loadStorage();
    notify('Бэкап создан', 'success');
  } catch (error) {
    notify(error.message || 'Не удалось сделать бэкап', 'error');
  }
}

async function loadPlayers() {
  if (playerLoading || !$('#playersList')) return;
  playerLoading = true;
  const list = $('#playersList');
  if (list && !playerRows.length) list.innerHTML = '<div class="players-empty">Загрузка…</div>';
  try {
    const result = await API.adminPlayers(playerSearch);
    playerRows = result.players || [];
    renderPlayerRows(result.now || Date.now());
  } catch (error) {
    if (list) list.innerHTML = `<div class="players-empty error">${escapeHtml(error.message || 'Не удалось загрузить игроков')}</div>`;
  } finally {
    playerLoading = false;
  }
}

function renderPlayerRows(now) {
  const list = $('#playersList');
  const count = $('#playersCount');
  if (!list) return;
  if (count) count.textContent = `${playerRows.length} игроков · онлайн ${playerRows.filter((p) => p.online).length}`;
  if (!playerRows.length) {
    list.innerHTML = '<div class="players-empty">Игроков не найдено.</div>';
    return;
  }

  const head = `
    <div class="player-row player-head">
      <span>HVID</span><span>Голда</span><span>Регистрация</span><span>Пароль</span>
      <span>Игры</span><span>Страна / IP</span><span>Статус</span><span>Баны</span>
    </div>`;

  list.innerHTML = head + playerRows.map((player) => {
    const last = player.online ? '<span class="online-dot"></span> онлайн' : `оффлайн · ${formatStamp(player.lastSeen)}`;
    return `
      <button class="player-row ${player.online ? 'online' : ''}" data-player-open="${escapeHtml(player.hvid)}">
        <span class="player-hvid"><b>${escapeHtml(player.hvid)}</b><small>${last}</small></span>
        <span class="player-gold">${goldIcon(14)}${formatNumber(player.gold)}</span>
        <span>${formatStamp(player.createdAt)}</span>
        <span>${passwordCell(player)}</span>
        <span>${formatNumber(player.runs)}</span>
        <span class="player-geo">${countryFlag(player.country)} ${escapeHtml(player.country || '—')}<small>${escapeHtml(player.ip || 'IP нет')}</small></span>
        <span>${statusCell(player)}</span>
        <span>${formatNumber(player.banCount)}</span>
      </button>`;
  }).join('');
}

async function openPlayer(hvid) {
  if (!hvid) return;
  playerDetail = null;
  playerTempPassword = '';
  const body = $('#adminBody');
  if (body) body.innerHTML = '<section class="admin-section"><div class="players-empty">Загрузка карточки…</div></section>';
  try {
    const result = await API.adminPlayer(hvid);
    playerDetail = result.player;
    renderAdmin();
  } catch (error) {
    notify(error.message || 'Не удалось открыть игрока', 'error');
    renderAdmin();
  }
}

function renderPlayerDetail(body) {
  const p = playerDetail;
  const events = CONFIG.events || [];
  const eventOptions = events.map((event) => `<option value="${escapeHtml(event.id)}">${event.emoji || '✨'} ${escapeHtml(event.name || event.id)}</option>`).join('');
  const history = (p.banHistory || []).map((ban) => `
    <div class="ban-history-row">
      <span>${formatStamp(ban.at)}</span>
      <span>${escapeHtml(ban.reason || 'без причины')}</span>
      <span>до ${formatStamp(ban.until)}</span>
      <span>${escapeHtml(ban.by || '—')}</span>
    </div>`).join('');
  const activeEvents = (p.events || []).map((event) => `<span class="player-event-chip">${event.emoji || '✨'} ${escapeHtml(event.label || event.name)}</span>`).join('') || '<span class="player-muted">нет</span>';

  body.innerHTML = `
    <section class="admin-section player-detail">
      <button class="player-back" data-player-back>← К списку игроков</button>
      <div class="player-detail-head">
        <div>
          <h3 class="admin-section-title">#${escapeHtml(p.hvid)}</h3>
          <p class="admin-section-sub">${escapeHtml(p.rank)} · создан ${formatStamp(p.createdAt)} · ${p.online ? 'онлайн' : 'оффлайн'}</p>
        </div>
        <div class="player-detail-status">${statusCell(p)}</div>
      </div>

      <div class="detail-grid">
        <div><span>Голда</span><b>${goldIcon(14)}${formatNumber(p.gold)}</b></div>
        <div><span>Рекорд</span><b>${formatNumber(p.best)}</b></div>
        <div><span>Игр</span><b>${formatNumber(p.runs)}</b></div>
        <div><span>Скинов</span><b>${formatNumber(p.skinsCount)}</b></div>
        <div><span>Последний вход</span><b>${formatStamp(p.lastSeen)}</b></div>
        <div><span>IP</span><b>${escapeHtml(p.ip || '—')}</b></div>
        <div><span>Страна</span><b>${countryFlag(p.country)} ${escapeHtml(p.country || '—')}</b></div>
        <div><span>Банов</span><b>${formatNumber(p.banCount)}</b></div>
        <div><span>Пароль</span><b>${p.hasPassword ? 'задан' : 'нет'}</b></div>
        <div><span>Пароль изменён</span><b>${formatStamp(p.passwordChangedAt)}</b></div>
        <div><span>Сессии</span><b>${formatNumber(p.sessionCount)}</b></div>
        <div><span>KickSeq</span><b>${formatNumber(p.kickSeq)}</b></div>
      </div>

      <div class="password-panel">
        <div>
          <span class="detail-label">Пароль</span>
          <div class="password-line">
            <span class="player-blur" id="playerPasswordValue">${p.hasPassword ? '••••••••' : 'не задан'}</span>
            ${playerTempPassword ? `<code class="player-temp-pass">${escapeHtml(playerTempPassword)}</code>` : ''}
          </div>
          <small>Пароль хранится только как scrypt-хэш. Кнопка «Сбросить» создаст новый временный пароль и покажет его здесь.</small>
        </div>
        <div class="password-actions">
          <button class="player-action" data-player-action="copy-password" data-hvid="${escapeHtml(p.hvid)}">Копировать пароль</button>
          <button class="player-action danger" data-player-action="reset-password" data-hvid="${escapeHtml(p.hvid)}">Сбросить пароль</button>
        </div>
      </div>

      <div class="player-actions">
        <button class="player-action" data-player-action="copy-hvid" data-hvid="${escapeHtml(p.hvid)}">Копировать HVID</button>
        <button class="player-action" data-player-action="copy-ip" data-hvid="${escapeHtml(p.hvid)}">Копировать IP</button>
        <button class="player-action" data-player-action="add-gold" data-hvid="${escapeHtml(p.hvid)}">+ Голда</button>
        <button class="player-action" data-player-action="remove-gold" data-hvid="${escapeHtml(p.hvid)}">− Голда</button>
        <button class="player-action" data-player-action="clean-gold" data-hvid="${escapeHtml(p.hvid)}">Обнулить голду</button>
        <button class="player-action" data-player-action="set-record" data-hvid="${escapeHtml(p.hvid)}">Поставить рекорд</button>
        <button class="player-action" data-player-action="ban" data-hvid="${escapeHtml(p.hvid)}">Бан</button>
        <button class="player-action" data-player-action="unban" data-hvid="${escapeHtml(p.hvid)}">Разбан</button>
        <button class="player-action" data-player-action="kick" data-hvid="${escapeHtml(p.hvid)}">Кик</button>
        <button class="player-action danger" data-player-action="wipe" data-hvid="${escapeHtml(p.hvid)}">Вайп</button>
        <button class="player-action" data-player-action="rank-player" data-hvid="${escapeHtml(p.hvid)}">Player</button>
        <button class="player-action" data-player-action="rank-moderator" data-hvid="${escapeHtml(p.hvid)}">Moderator</button>
        <button class="player-action" data-player-action="rank-admin" data-hvid="${escapeHtml(p.hvid)}">Admin</button>
        <button class="player-action" data-player-action="refresh" data-hvid="${escapeHtml(p.hvid)}">Обновить</button>
      </div>

      <div class="player-event-panel">
        <label class="detail-label" for="playerEvent">Локальный эвент игроку</label>
        <select id="playerEvent">${eventOptions || '<option value="">Эвенты не загрузились</option>'}</select>
        <button class="player-action" data-player-action="event" data-hvid="${escapeHtml(p.hvid)}">Запустить эвент</button>
      </div>

      <div class="player-subsection">
        <h4>Активные эвенты</h4>
        <div class="player-event-chips">${activeEvents}</div>
      </div>

      <div class="player-subsection">
        <h4>История банов</h4>
        ${history ? `<div class="ban-history">${history}</div>` : '<p class="player-muted">Банов не было.</p>'}
      </div>
    </section>`;
}

async function copyText(text, label) {
  if (!text) {
    notify(`${label} нет`, 'error');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    notify(`${label} скопирован`, 'success');
  } catch {
    window.prompt(label, text);
  }
}

async function reloadPlayer(hvid = playerDetail?.hvid) {
  if (!hvid) return;
  try {
    const result = await API.adminPlayer(hvid);
    playerDetail = result.player;
    renderAdmin();
  } catch (error) {
    notify(error.message || 'Не удалось обновить игрока', 'error');
  }
}

async function runPlayerCommand(line, hvid) {
  try {
    const result = await API.command(line);
    notify(result.output || 'Готово', 'success');
    await reloadPlayer(hvid);
    if (!playerDetail) await loadPlayers();
  } catch (error) {
    notify(error.message || 'Ошибка команды', 'error');
  }
}

async function playerAction(action, hvid) {
  if (!hvid || busy) return;
  const player = playerDetail;
  if (!player) return;

  if (action === 'copy-hvid') return copyText(hvid, 'HVID');
  if (action === 'copy-ip') return copyText(player.ip, 'IP');
  if (action === 'copy-password') {
    if (!playerTempPassword) {
      notify('Пароль не хранится в открытом виде. Нажми «Сбросить пароль».', 'error');
      return;
    }
    return copyText(playerTempPassword, 'Временный пароль');
  }
  if (action === 'refresh') return reloadPlayer(hvid);
  if (action === 'reset-password') {
    if (hvid === state.profile?.hvid) {
      notify('Свой пароль через эту кнопку не сбрасывай — потеряешь текущую сессию.', 'error');
      return;
    }
    if (!window.confirm(`Сбросить пароль игроку ${hvid}? Текущий пароль перестанет работать.`)) return;
    busy = true;
    try {
      const result = await API.adminResetPassword(hvid);
      playerTempPassword = result.password;
      playerDetail = result.player;
      notify(`Новый пароль для ${hvid}: ${result.password}`, 'success', 12000);
      renderAdmin();
    } catch (error) {
      notify(error.message || 'Не удалось сбросить пароль', 'error');
    } finally {
      busy = false;
    }
    return;
  }
  if (action === 'add-gold' || action === 'remove-gold') {
    const amount = Math.trunc(Number(window.prompt(action === 'add-gold' ? 'Сколько голды выдать?' : 'Сколько голды забрать?', '100')));
    if (!Number.isFinite(amount) || amount <= 0) return;
    return runPlayerCommand(`${action === 'add-gold' ? 'addvalue' : 'removevalue'} ${hvid} ${amount} gold`, hvid);
  }
  if (action === 'clean-gold') {
    if (!window.confirm(`Обнулить голду игроку ${hvid}?`)) return;
    return runPlayerCommand(`cleanvalue ${hvid} gold`, hvid);
  }
  if (action === 'set-record') {
    const value = Math.trunc(Number(window.prompt('Новый рекорд (дистанция):', String(player.best || 0))));
    if (!Number.isFinite(value) || value < 0) return;
    return runPlayerCommand(`setrecord ${hvid} ${value}`, hvid);
  }
  if (action === 'ban') {
    const duration = window.prompt('Время бана: 30m, 2h, 7d, perm', '2h');
    if (!duration) return;
    const reason = window.prompt('Причина бана:', 'нарушение правил') || 'без причины';
    return runPlayerCommand(`ban ${hvid} ${duration} ${reason}`, hvid);
  }
  if (action === 'unban') return runPlayerCommand(`unban ${hvid}`, hvid);
  if (action === 'kick') return runPlayerCommand(`kick ${hvid}`, hvid);
  if (action === 'wipe') {
    if (!window.confirm(`Полный вайп ${hvid}? Голда, рекорд, скины, ранг и пароль сбросятся.`)) return;
    return runPlayerCommand(`vipeaccount ${hvid}`, hvid);
  }
  if (action.startsWith('rank-')) {
    const rank = action.slice(5);
    if (!window.confirm(`Выдать ${hvid} ранг ${rank}?`)) return;
    return runPlayerCommand(`setrank ${hvid} ${rank}`, hvid);
  }
  if (action === 'event') {
    const name = $('#playerEvent')?.value;
    if (!name) return;
    const minutes = Math.trunc(Number(window.prompt('Минут эвента:', '30')));
    if (!Number.isFinite(minutes) || minutes < 1) return;
    return runPlayerCommand(`event start ${name} client ${hvid} ${minutes}`, hvid);
  }
}
