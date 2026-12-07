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
let statsTimer = null;
let statsBusy = false;
let statsHistory = { rtt: [], cpu: [], rpm: [] };

/** Подключает дополнительные стили и вкладку «Статистика» (index.html менять не нужно). */
function ensureExtras() {
  if (!document.getElementById('adminExtraCss')) {
    const link = document.createElement('link');
    link.id = 'adminExtraCss';
    link.rel = 'stylesheet';
    link.href = 'css/admin-extra.css';
    document.head.appendChild(link);
  }
  const tabs = $('#adminTabs');
  if (tabs && !tabs.querySelector('[data-tab="stats"]')) {
    const button = document.createElement('button');
    button.className = 'tab hidden';
    button.dataset.tab = 'stats';
    button.textContent = 'Статистика';
    tabs.appendChild(button);
  }
}

export function initAdmin(options = {}) {
  handlers = options;
  ensureExtras();

  $('#adminTabs')?.addEventListener('click', (event) => {
    const button = event.target.closest('.tab');
    if (!button) return;
    stopStats();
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
  ensureExtras();
  stopStats();
  activeTab = 'packs';
  playerDetail = null;
  playerTempPassword = '';
  for (const tab of $('#adminTabs')?.querySelectorAll('.tab') || []) {
    const adminOnly = tab.dataset.tab === 'players' || tab.dataset.tab === 'stats';
    tab.classList.toggle('hidden', adminOnly && getRank() !== 'admin');
    tab.classList.toggle('active', tab.dataset.tab === 'packs');
  }
  $('#adminRank').textContent = CONFIG.ranks[getRank()]?.label || '—';
  renderAdmin();
  showScreen('adminScreen');
}

export function renderAdmin() {
  const body = $('#adminBody');
  if (!body) return;
  if (activeTab !== 'stats') stopStats();
  if (activeTab === 'packs') renderPacks(body);
  else if (activeTab === 'events') renderEvents(body);
  else if (activeTab === 'players') renderPlayers(body);
  else if (activeTab === 'stats') renderStats(body);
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
        <p class="console-hint">Подсказка: event start gold2 client 123456 10 · ban 123456 2h читы · banip 123456 7d причина · deleteaccount 123456 спам · hideboard 123456 · audit 10 · announcement "Привет"</p>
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

// ---------------------------------------------------------------- серверная статистика
function fmtBytes(value) {
  const n = Number(value) || 0;
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} ГБ`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} МБ`;
  if (n >= 1024) return `${Math.round(n / 1024)} КБ`;
  return `${n} Б`;
}

function fmtUptime(sec) {
  const total = Math.max(0, Math.trunc(Number(sec) || 0));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d > 0) return `${d} д ${h} ч ${m} мин`;
  if (h > 0) return `${h} ч ${m} мин`;
  return `${m} мин ${total % 60} с`;
}

function sparkline(values) {
  if (!values || values.length < 2) return '';
  const w = 100;
  const h = 26;
  const max = Math.max(...values, 1);
  const points = values
    .map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 1 - (v / max) * (h - 2)).toFixed(1)}`)
    .join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${points}"/></svg>`;
}

function level(percent) {
  return percent >= 90 ? 'bad' : percent >= 70 ? 'warn' : '';
}

function statCard(label, value, sub = '', cls = '', extra = '') {
  return `
    <div class="stat-card ${cls}">
      <span class="sc-label">${escapeHtml(label)}</span>
      <span class="sc-value">${value}</span>
      ${sub ? `<span class="sc-sub">${sub}</span>` : ''}
      ${extra}
    </div>`;
}

function bar(percent) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return `<div class="sc-bar ${level(p)}"><div style="width:${p}%"></div></div>`;
}

function renderStats(body) {
  if (getRank() !== 'admin') {
    body.innerHTML = '<section class="admin-section"><h3 class="admin-section-title">Статистика</h3><p class="admin-section-sub">Раздел доступен только администратору.</p></section>';
    return;
  }
  body.innerHTML = `
    <section class="admin-section">
      <h3 class="admin-section-title">Серверная статистика</h3>
      <p class="admin-section-sub">Обновляется каждые 2 секунды, пока открыта эта вкладка.</p>
      <div class="stats-head"><span class="stats-live" id="statsLive"><i></i> подключение…</span></div>
      <div class="stats-grid" id="statsGrid"><div class="players-empty">Загрузка…</div></div>
    </section>`;
  startStats();
}

function stopStats() {
  if (statsTimer) clearInterval(statsTimer);
  statsTimer = null;
}

function startStats() {
  stopStats();
  statsHistory = { rtt: [], cpu: [], rpm: [] };
  const tick = async () => {
    if (activeTab !== 'stats' || $('#adminScreen')?.classList.contains('hidden') || !$('#statsGrid')) {
      stopStats();
      return;
    }
    if (statsBusy) return;
    statsBusy = true;
    const startedAt = performance.now();
    try {
      const data = await API.adminServerStats();
      const rtt = Math.round(performance.now() - startedAt);
      paintStats(data, rtt);
    } catch (error) {
      const live = $('#statsLive');
      if (live) {
        live.classList.add('off');
        live.innerHTML = `<i></i> ${escapeHtml(error.message || 'нет связи')}`;
      }
    } finally {
      statsBusy = false;
    }
  };
  tick();
  statsTimer = setInterval(tick, 2000);
}

function paintStats(data, rtt) {
  const grid = $('#statsGrid');
  if (!grid) return;
  const push = (list, value) => {
    list.push(value);
    if (list.length > 60) list.shift();
  };
  push(statsHistory.rtt, rtt);
  push(statsHistory.cpu, Number(data.cpuPercent) || 0);
  push(statsHistory.rpm, Number(data.requestsPerMinute) || 0);

  const live = $('#statsLive');
  if (live) {
    live.classList.remove('off');
    live.innerHTML = `<i></i> в реальном времени · ${new Date(data.now).toLocaleTimeString('ru-RU')}`;
  }

  const mem = data.memory || {};
  const heapPct = mem.heapTotal ? (mem.heapUsed / mem.heapTotal) * 100 : 0;
  const sysUsed = (mem.systemTotal || 0) - (mem.systemFree || 0);
  const sysPct = mem.systemTotal ? (sysUsed / mem.systemTotal) * 100 : 0;
  const cpu = Number(data.cpuPercent) || 0;
  const lag = Number(data.eventLoopLagMs) || 0;
  const rttClass = rtt < 120 ? 'good' : rtt < 300 ? 'warn' : 'bad';
  const load = Array.isArray(data.loadAvg) ? data.loadAvg : [0, 0, 0];
  const dbInfo = data.db || {};

  grid.innerHTML = [
    statCard('Пинг до сервера', `${rtt} мс`, 'браузер → сервер → браузер', rttClass, sparkline(statsHistory.rtt)),
    statCard('Нагрузка CPU', `${cpu.toFixed(1)}%`, `${data.cpuCores || '?'} ядер`, level(cpu), bar(cpu) + sparkline(statsHistory.cpu)),
    statCard('Память процесса', fmtBytes(mem.rss), `куча ${fmtBytes(mem.heapUsed)} / ${fmtBytes(mem.heapTotal)}`, level(heapPct), bar(heapPct)),
    statCard('Память системы', `${Math.round(sysPct)}%`, `${fmtBytes(sysUsed)} из ${fmtBytes(mem.systemTotal)}`, level(sysPct), bar(sysPct)),
    statCard('Задержка цикла', `${lag} мс`, 'event loop lag', lag > 200 ? 'bad' : lag > 50 ? 'warn' : 'good'),
    statCard('Запросов в минуту', formatNumber(data.requestsPerMinute), '', '', sparkline(statsHistory.rpm)),
    statCard('Онлайн', formatNumber(data.online), `всего игроков: ${formatNumber(data.users)}`),
    statCard('Сессий', formatNumber(data.sessions), 'активных токенов'),
    statCard('Эвентов', formatNumber(data.activeEvents), 'запущено сейчас'),
    statCard('Банов по IP', formatNumber(data.ipBans), 'активных'),
    statCard('Аптайм', fmtUptime(data.uptimeSec), `Node ${escapeHtml(data.node || '')}`),
    statCard('Load average', `${load[0]}`, `5 мин: ${load[1]} · 15 мин: ${load[2]}`),
    statCard('База данных', fmtBytes(dbInfo.size), `бэкапов: ${formatNumber(dbInfo.backups)} · диск ${dbInfo.persistent ? 'постоянный' : 'временный'}`, dbInfo.persistent ? 'good' : 'warn'),
  ].join('');
}

// ---------------------------------------------------------------- игроки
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
      <p class="admin-section-sub">Сначала онлайн, потом оффлайн. Нажми на строку — откроется полная карточка с кнопками. ⚠ рядом со страной: страна входа не совпадает со страной регистрации.</p>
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

function pingText(player) {
  return player.lastPing ? `${player.lastPing} мс` : '';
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
    const ping = pingText(player);
    const last = player.online
      ? `<span class="online-dot"></span> онлайн${ping ? ` · ${ping}` : ''}`
      : `оффлайн · ${formatStamp(player.lastSeen)}${ping ? ` · последний пинг ${ping}` : ''}`;
    const warn = player.countryMismatch ? ' <span class="geo-warn" title="Страна входа не совпадает со страной регистрации">⚠</span>' : '';
    return `
      <button class="player-row ${player.online ? 'online' : ''}" data-player-open="${escapeHtml(player.hvid)}">
        <span class="player-hvid"><b>${escapeHtml(player.hvid)}</b><small>${last}${player.lbHidden ? ' · 🙈 скрыт в рейтинге' : ''}</small></span>
        <span class="player-gold">${goldIcon(14)}${formatNumber(player.gold)}</span>
        <span>${formatStamp(player.createdAt)}</span>
        <span>${passwordCell(player)}</span>
        <span>${formatNumber(player.runs)}</span>
        <span class="player-geo">${countryFlag(player.country)} ${escapeHtml(player.country || '—')}${warn}<small>рег: ${escapeHtml(player.regCountry || '—')} · ${escapeHtml(player.ip || 'IP нет')}</small></span>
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
  const loginLog = (p.loginLog || []).map((entry) => `
    <div class="login-log-row ${entry.ok ? 'ok' : 'fail'}">
      <span>${formatStamp(entry.at)}</span>
      <span>${escapeHtml(entry.ip || '—')}</span>
      <span>${countryFlag(entry.country)} ${escapeHtml(entry.country || '—')}</span>
      <span>${entry.ok ? 'вход' : 'ошибка'}</span>
    </div>`).join('');
  const mismatch = p.countryMismatch
    ? `<div class="geo-mismatch-note">⚠ Страна входа (${escapeHtml(p.country)}) не совпадает со страной регистрации (${escapeHtml(p.regCountry)}). Возможен взлом или VPN.</div>`
    : '';
  const ping = p.lastPing ? `${formatNumber(p.lastPing)} мс${p.pingAt ? ` · ${formatStamp(p.pingAt)}` : ''}` : '—';
  const id = escapeHtml(p.hvid);

  body.innerHTML = `
    <section class="admin-section player-detail">
      <button class="player-back" data-player-back>← К списку игроков</button>
      <div class="player-detail-head">
        <div>
          <h3 class="admin-section-title">#${id}</h3>
          <p class="admin-section-sub">${escapeHtml(p.rank)} · создан ${formatStamp(p.createdAt)} · ${p.online ? 'онлайн' : 'оффлайн'}</p>
        </div>
        <div class="player-detail-status">${statusCell(p)}</div>
      </div>

      ${mismatch}

      <div class="detail-grid">
        <div><span>Голда</span><b>${goldIcon(14)}${formatNumber(p.gold)}</b></div>
        <div><span>Рекорд</span><b>${formatNumber(p.best)}</b></div>
        <div><span>Игр</span><b>${formatNumber(p.runs)}</b></div>
        <div><span>Скинов</span><b>${formatNumber(p.skinsCount)}</b></div>
        <div><span>Последняя активность</span><b>${formatStamp(p.lastSeen)}</b></div>
        <div><span>Последний вход</span><b>${formatStamp(p.lastLoginAt)}</b></div>
        <div><span>IP</span><b>${escapeHtml(p.ip || '—')}</b></div>
        <div><span>Страна регистрации</span><b>${countryFlag(p.regCountry)} ${escapeHtml(p.regCountry || '—')}</b></div>
        <div><span>Текущая страна</span><b>${countryFlag(p.country)} ${escapeHtml(p.country || '—')}</b></div>
        <div><span>Последний пинг</span><b>${ping}</b></div>
        <div><span>Банов</span><b>${formatNumber(p.banCount)}</b></div>
        <div><span>Пароль</span><b>${p.hasPassword ? 'задан' : 'нет'}</b></div>
        <div><span>Пароль изменён</span><b>${formatStamp(p.passwordChangedAt)}</b></div>
        <div><span>Сессии</span><b>${formatNumber(p.sessionCount)}</b></div>
        <div><span>KickSeq</span><b>${formatNumber(p.kickSeq)}</b></div>
        <div><span>Лидерборд</span><b>${p.lbHidden ? '🙈 скрыт' : 'виден'}</b></div>
        <div><span>Подозрения (накрутка)</span><b>${formatNumber(p.suspicion)}</b></div>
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
          <button class="player-action" data-player-action="copy-password" data-hvid="${id}">Копировать пароль</button>
          <button class="player-action danger" data-player-action="reset-password" data-hvid="${id}">Сбросить пароль</button>
        </div>
      </div>

      <div class="player-actions">
        <button class="player-action" data-player-action="copy-hvid" data-hvid="${id}">Копировать HVID</button>
        <button class="player-action" data-player-action="copy-ip" data-hvid="${id}">Копировать IP</button>
        <button class="player-action" data-player-action="add-gold" data-hvid="${id}">+ Голда</button>
        <button class="player-action" data-player-action="remove-gold" data-hvid="${id}">− Голда</button>
        <button class="player-action" data-player-action="clean-gold" data-hvid="${id}">Обнулить голду</button>
        <button class="player-action" data-player-action="set-record" data-hvid="${id}">Поставить рекорд</button>
        <button class="player-action" data-player-action="ban" data-hvid="${id}">Бан</button>
        <button class="player-action" data-player-action="unban" data-hvid="${id}">Разбан</button>
        <button class="player-action" data-player-action="kick" data-hvid="${id}">Кик</button>
        <button class="player-action danger" data-player-action="wipe" data-hvid="${id}">Вайп</button>
        <button class="player-action danger-strong" data-player-action="ban-ip" data-hvid="${id}">Бан по IP</button>
        <button class="player-action danger-strong" data-player-action="delete-account" data-hvid="${id}">Удалить аккаунт</button>
        <button class="player-action" data-player-action="${p.lbHidden ? 'lb-show' : 'lb-hide'}" data-hvid="${id}">${p.lbHidden ? 'Показать в лидерборде' : 'Скрыть из лидерборда'}</button>
        <button class="player-action" data-player-action="rank-player" data-hvid="${id}">Player</button>
        <button class="player-action" data-player-action="rank-moderator" data-hvid="${id}">Moderator</button>
        <button class="player-action" data-player-action="rank-admin" data-hvid="${id}">Admin</button>
        <button class="player-action" data-player-action="refresh" data-hvid="${id}">Обновить</button>
      </div>

      <div class="player-event-panel">
        <label class="detail-label" for="playerEvent">Локальный эвент игроку</label>
        <select id="playerEvent">${eventOptions || '<option value="">Эвенты не загрузились</option>'}</select>
        <button class="player-action" data-player-action="event" data-hvid="${id}">Запустить эвент</button>
      </div>

      <div class="player-subsection">
        <h4>Активные эвенты</h4>
        <div class="player-event-chips">${activeEvents}</div>
      </div>

      <div class="player-subsection">
        <h4>Журнал входов (последние 20)</h4>
        ${loginLog ? `<div class="login-log">${loginLog}</div>` : '<p class="player-muted">Входов ещё не было.</p>'}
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
  if (action === 'lb-hide') return runPlayerCommand(`hideboard ${hvid}`, hvid);
  if (action === 'lb-show') return runPlayerCommand(`showboard ${hvid}`, hvid);
  if (action === 'ban-ip') {
    if (!player.ip) {
      notify('IP игрока неизвестен', 'error');
      return;
    }
    const duration = window.prompt(`Время бана IP ${player.ip}: 30m, 2h, 7d, perm`, '7d');
    if (!duration) return;
    const reason = (window.prompt('Причина бана по IP:', 'нарушение правил') || '').trim() || 'без причины';
    if (!window.confirm(`Забанить IP ${player.ip} на ${duration}? Под этим адресом не смогут играть и другие люди.`)) return;
    return runPlayerCommand(`banip ${hvid} ${duration} ${reason}`, hvid);
  }
  if (action === 'delete-account') {
    const reason = (window.prompt('Причина удаления (игрок увидит её при входе):', 'спам') || '').trim();
    if (!reason) return;
    if (!window.confirm(`Удалить аккаунт ${hvid} НАВСЕГДА из базы?\nПричина: ${reason}`)) return;
    busy = true;
    try {
      const result = await API.command(`deleteaccount ${hvid} ${reason}`);
      notify(result.output || 'Аккаунт удалён', 'success');
      playerDetail = null;
      playerTempPassword = '';
      playerRows = [];
      renderAdmin();
    } catch (error) {
      notify(error.message || 'Не удалось удалить аккаунт', 'error');
    } finally {
      busy = false;
    }
    return;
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
