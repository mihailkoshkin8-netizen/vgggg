import { $, $$, formatNumber, formatDate, safeStorageRemove } from '../core/utils.js';
import { CONFIG } from '../core/config.js';
import { state, rankLevel } from '../core/state.js';
import { initLeaderboard } from './leaderboard.js';
import { initMusic } from './music.js';

const SCREENS = ['bootScreen', 'menuScreen', 'overScreen', 'pauseScreen', 'shopScreen', 'casinoScreen', 'settingsScreen', 'adminScreen', 'leaderboardScreen'];

export function hideAllScreens() {
  for (const id of SCREENS) $(`#${id}`)?.classList.add('hidden');
}

export function showScreen(name) {
  hideAllScreens();
  const node = document.getElementById(name);
  if (node) node.classList.remove('hidden');
}

export function showBoot(status, { error = false, retry = false } = {}) {
  showScreen('bootScreen');
  $('#bootStatus').textContent = status;
  $('#bootStatus').style.color = error ? '#ff9aa3' : '';
  $('#bootRetry').classList.toggle('hidden', !retry);
  $('#bootSpinner').classList.toggle('hidden', error);
}

export function renderMenu(profile) {
  if (!profile) return;
  $('#menuBest').textContent = formatNumber(profile.best);
  $('#menuTotalGolda').textContent = formatNumber(profile.gold);
  $('#menuHvid').textContent = profile.hvid || '······';
  $('#menuRank').textContent = CONFIG.ranks[profile.rank]?.label || 'Игрок';
  $('#menuRank').className = `chip chip-rank rank-${profile.rank}`;
  $('#btnAdmin').classList.toggle('hidden', rankLevel(profile.rank) < 1);
  $('#btnAdmin').textContent = `${profile.rank === 'admin' ? '🛡️' : '🔧'} Админка`;
}

export function renderSettings(profile) {
  if (!profile) return;
  $('#setRank').textContent = CONFIG.ranks[profile.rank]?.label || 'Игрок';
  $('#setHvid').textContent = profile.hvid;
  $('#setGold').textContent = formatNumber(profile.gold);
  $('#setBest').textContent = formatNumber(profile.best);
  $('#setCreated').textContent = formatDate(profile.createdAt);
  $('#setServer').textContent = `${state.serverVersion}${CONFIG.api.base ? ` · ${CONFIG.api.base}` : ' · этот сервер'}`;
  $('#setOnline').innerHTML = state.online
    ? '<span style="color:#4be08d">онлайн</span>'
    : '<span style="color:#ff5f6f">нет связи</span>';
}

export function setOnline(online) {
  const chip = $('#menuOnline');
  if (!chip) return;
  chip.classList.toggle('off', !online);
  chip.innerHTML = `<i></i> ${online ? 'онлайн' : 'офлайн'}`;
}

export function showOver({ score, gold, best, record = false }) {
  $('#overScore').textContent = formatNumber(score);
  $('#overGolda').textContent = formatNumber(gold);
  $('#overBest').textContent = formatNumber(best);
  $('#overRecord').classList.toggle('hidden', !record);
  showScreen('overScreen');
}

export function showPause() {
  showScreen('pauseScreen');
}

export function hidePause() {
  $('#pauseScreen')?.classList.add('hidden');
}

/** Binds static navigation. Handlers are provided by main.js. */
export function initScreens(handlers = {}) {
  const on = (id, event, fn) => {
    const node = document.getElementById(id);
    if (node && fn) node.addEventListener(event, fn);
  };

  on('btnPlay', 'click', handlers.onPlay);
  on('btnShop', 'click', handlers.onShop);
  on('btnCasino', 'click', handlers.onCasino);
  on('btnSettings', 'click', handlers.onSettings);
  on('btnAdmin', 'click', handlers.onAdmin);

  on('btnResume', 'click', handlers.onResume);
  on('btnQuitToMenu', 'click', handlers.onQuit);
  on('pauseBtn', 'click', handlers.onPause);

  on('btnRetry', 'click', handlers.onRetry);
  on('btnMenu', 'click', handlers.onMenu);

  on('btnShopBack', 'click', handlers.onShopBack);
  on('btnCasinoBack', 'click', handlers.onCasinoBack);
  on('btnSettingsBack', 'click', handlers.onSettingsBack);
  on('btnAdminClose', 'click', handlers.onAdminClose);

  // Лидерборд (кнопка в меню и экран создаются кодом) и музыка в настройках.
  initLeaderboard({ show: showScreen, onBack: handlers.onMenu });
  initMusic();

  on('btnCopyHvid', 'click', async () => {
    const hvid = state.profile?.hvid;
    if (!hvid) return;
    try {
      await navigator.clipboard.writeText(hvid);
      handlers.onToast?.('HVID скопирован', 'success');
    } catch {
      handlers.onToast?.(`Твой HVID: ${hvid}`, 'gold', 8000);
    }
  });

  on('btnLogin', 'click', () => toggleLoginForm(handlers));
  on('btnClearLocal', 'click', () => {
    if (!window.confirm('Выйти из аккаунта на этом устройстве? Старый аккаунт останется на сервере и доступен по HVID.')) return;
    safeStorageRemove('golda.device.v1');
    safeStorageRemove('golda.session.v1');
    window.location.reload();
  });

  // Android back button (Capacitor) / browser back should not leave the app.
  if (window.Capacitor?.Plugins?.App) {
    try {
      window.Capacitor.Plugins.App.addListener('backButton', () => {
        if (document.getElementById('menuScreen')?.classList.contains('hidden')) handlers.onBack?.();
        else window.Capacitor.Plugins.App.exitApp?.();
      });
    } catch { /* ignore */ }
  }
}

function toggleLoginForm(handlers) {
  const existing = document.getElementById('loginForm');
  if (existing) {
    existing.remove();
    return;
  }
  const form = document.createElement('form');
  form.id = 'loginForm';
  form.className = 'login-form';
  form.innerHTML = `
    <input class="promo-input" id="loginHvid" inputmode="numeric" maxlength="6" placeholder="6 цифр HVID" autocomplete="off">
    <input class="promo-input" id="loginPassword" type="password" maxlength="128" placeholder="Пароль (если нет — задай новый)" autocomplete="current-password" style="text-transform:none;letter-spacing:normal">
    <div class="login-row">
      <button type="submit" class="btn btn-primary">Войти</button>
      <button type="button" class="btn" id="loginCancel">Отмена</button>
    </div>
    <p class="login-error" id="loginError"></p>
  `;
  $('#settingsScreen .settings-actions')?.appendChild(form);
  const input = form.querySelector('#loginHvid');
  input.focus();

  form.querySelector('#loginCancel').addEventListener('click', () => form.remove());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.replace(/\D/g, '');
    const password = form.querySelector('#loginPassword').value;
    const errorNode = form.querySelector('#loginError');
    if (value.length !== 6) {
      errorNode.textContent = 'HVID — ровно 6 цифр';
      return;
    }
    if (!password) {
      errorNode.textContent = 'Введи пароль';
      return;
    }
    errorNode.textContent = 'Входим…';
    try {
      await handlers.onLogin?.(value, password);
      form.remove();
    } catch (error) {
      errorNode.textContent = error.message || 'Не удалось войти';
    }
  });
}

export function updateLoginFormVisibility() {
  // no-op hook kept for future settings extensions
}
