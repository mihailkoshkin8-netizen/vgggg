import { $, escapeHtml, formatNumber, goldIcon } from '../core/utils.js';
import { CONFIG } from '../core/config.js';
import { API } from '../net/api.js';

let cssAdded = false;
let activeTab = 'gold';
let show = null;
let goBack = null;
let timer = null;
let loading = false;

export function ensureFeaturesCss() {
  if (cssAdded || typeof document === 'undefined') return;
  cssAdded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'css/features.css';
  document.head.appendChild(link);
}

function isOpen() {
  const screen = document.getElementById('leaderboardScreen');
  return Boolean(screen) && !screen.classList.contains('hidden');
}

/** Создаёт кнопку «Лидерборд» в меню и сам экран. index.html менять не нужно. */
export function initLeaderboard({ show: showScreenFn, onBack } = {}) {
  ensureFeaturesCss();
  show = showScreenFn;
  goBack = onBack;
  if (document.getElementById('leaderboardScreen')) return;

  const section = document.createElement('section');
  section.id = 'leaderboardScreen';
  section.className = 'screen screen-page hidden';
  section.innerHTML = `
    <header class="page-head">
      <button class="back-btn" id="btnLeaderboardBack" aria-label="Назад">←</button>
      <h2>Лидерборд</h2>
      <div class="lb-head-me" id="lbHeadMe"></div>
    </header>
    <nav class="tabs" id="lbTabs">
      <button class="tab active" data-tab="gold">Голда</button>
      <button class="tab" data-tab="distance">Дистанция</button>
      <button class="tab" data-tab="boss">Босс</button>
    </nav>
    <div class="page-body" id="lbBody"></div>`;
  (document.getElementById('app') || document.body).appendChild(section);

  const adminButton = document.getElementById('btnAdmin');
  const button = document.createElement('button');
  button.id = 'btnLeaderboard';
  button.type = 'button';
  button.className = 'btn btn-leader';
  button.textContent = '🏆 Лидерборд';
  if (adminButton && adminButton.parentNode) adminButton.parentNode.insertBefore(button, adminButton);
  else document.querySelector('#menuScreen .menu-card')?.appendChild(button);
  button.addEventListener('click', openLeaderboard);

  document.getElementById('btnLeaderboardBack')?.addEventListener('click', () => goBack?.());
  document.getElementById('lbTabs')?.addEventListener('click', (event) => {
    const tab = event.target.closest('.tab');
    if (!tab) return;
    activeTab = tab.dataset.tab;
    for (const node of document.getElementById('lbTabs').querySelectorAll('.tab')) node.classList.toggle('active', node === tab);
    load();
  });
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && isOpen()) {
      event.preventDefault();
      goBack?.();
    }
  });
}

export function openLeaderboard() {
  show?.('leaderboardScreen');
  load();
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    if (!isOpen()) {
      clearInterval(timer);
      timer = null;
      return;
    }
    load(true);
  }, 15000);
}

function skinEmoji(id) {
  return (CONFIG.skins || []).find((skin) => skin.id === id)?.preview || '🧍';
}

function valueHtml(type, value) {
  if (type === 'gold') return `${goldIcon(14)}${formatNumber(value)}`;
  if (type === 'boss') return `${formatNumber(value)} <small>поб.</small>`;
  return `${formatNumber(value)} <small>м</small>`;
}

async function load(silent = false) {
  const body = $('#lbBody');
  if (!body || loading) return;
  loading = true;
  const type = activeTab;
  if (!silent) body.innerHTML = '<div class="players-empty">Загрузка…</div>';
  try {
    const data = await API.leaderboard(type);
    if (type !== activeTab) return;
    render(body, data);
  } catch (error) {
    if (!silent) body.innerHTML = `<div class="players-empty error">${escapeHtml(error.message || 'Не удалось загрузить лидерборд')}</div>`;
  } finally {
    loading = false;
  }
}

function render(body, data) {
  const { type, entries, me, total } = data;
  const head = $('#lbHeadMe');
  if (head) head.textContent = me.rank ? `Вы: #${me.rank}` : '';

  const rows = entries.map((entry) => {
    const medal = entry.rank <= 3 ? ` medal-${entry.rank}` : '';
    const label = entry.hvid && !entry.isMe ? `${escapeHtml(entry.name)} · ${escapeHtml(entry.hvid)}` : escapeHtml(entry.name);
    return `
      <div class="lb-row${medal}${entry.isMe ? ' me' : ''}">
        <span class="lb-rank">${entry.rank <= 3 ? ['🥇', '🥈', '🥉'][entry.rank - 1] : entry.rank}</span>
        <span class="lb-skin">${skinEmoji(entry.skin)}</span>
        <span class="lb-name">${label}</span>
        <span class="lb-value">${valueHtml(type, entry.value)}</span>
      </div>`;
  }).join('');

  const hint = type === 'gold' ? 'накопите голду' : type === 'boss' ? 'победите Тимофея' : 'пробегите дистанцию';
  let footer;
  if (me.hidden) footer = '<p class="lb-note">🙈 Вы скрыты из лидерборда администратором.</p>';
  else if (me.rank) footer = `<p class="lb-note">Ваше место: <b>${me.rank}</b> из ${formatNumber(total)} · ${valueHtml(type, me.value)}</p>`;
  else footer = `<p class="lb-note">Вас пока нет в рейтинге: ${hint}.</p>`;

  body.innerHTML = `
    <div class="lb-list">${rows || '<div class="players-empty">Пока никого нет.</div>'}</div>
    ${footer}
    <p class="lb-note small">Имена скрыты: вместо HVID у каждого игрока случайный код или его ник. Обновляется каждые 15 секунд.</p>`;
}
