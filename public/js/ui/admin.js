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
    const pack = event.target.closest('[data-pack]');
    if (pack && !pack.disabled) {
      await grantPack(Number(pack.dataset.pack));
      return;
    }
    const stop = event.target.closest('[data-stop-event]');
    if (stop) await stopEvent(stop.dataset.stopEvent);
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
  for (const tab of $('#adminTabs')?.querySelectorAll('.tab') || []) {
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
