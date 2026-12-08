import { CONFIG } from './core/config.js';
import { App } from './core/app.js';
import { bus } from './core/bus.js';
import { state, saveSession, setProfile, clearSession, isStaff } from './core/state.js';
import { $, deepMerge, escapeHtml, formatTime } from './core/utils.js';
import { API, ApiError, AuthError, BanError } from './net/api.js';
import { Connection } from './net/connection.js';
import { startSync, stopSync, pollOnce } from './net/sync.js';
import { checkForUpdates } from './net/updates.js';
import { Game } from './game/game.js';
import { setHudVisible, setScore, setGold, setKumys, setPauseVisible } from './ui/hud.js';
import {
  initScreens, showScreen, hideAllScreens, showBoot, renderMenu, renderSettings,
  showOver, showPause, hidePause, setOnline,
} from './ui/screens.js';
import { initShop, openShop, refreshShop } from './ui/shop.js';
import { initCasino, openCasino, updateCasinoBalance } from './ui/casino.js';
import { initAdmin, openAdmin } from './ui/admin.js';
import { initEventIcons } from './ui/event-icons.js';
import { initGoldIcons } from './ui/gold-icon.js';
import { ensurePassword } from './ui/password.js';
import { notify } from './ui/notifications.js';
import { bindBanButton, showBan, fatal, isFatal } from './ui/fatal.js'
import './ui/features-ext.js';;

let booted = false;

// ---------------------------------------------------------------- helpers
function waitForThree(timeout = 30000) {
  if (window.THREE) return Promise.resolve();
  if (!window.__threeReady) return Promise.reject(new Error('3D-движок не загружен'));
  return Promise.race([
    window.__threeReady,
    new Promise((_, reject) => setTimeout(() => reject(new Error('3D-движок не загрузился за 30 секунд')), timeout)),
  ]).then(() => {
    if (!window.THREE) throw new Error('3D-движок не загружен');
  });
}

function isMenuVisible() {
  return !$('#menuScreen')?.classList.contains('hidden');
}

function isOverVisible() {
  return !$('#overScreen')?.classList.contains('hidden');
}

// ---------------------------------------------------------------- screens
function showMenu() {
  if (!booted) return;
  hideAllScreens();
  showScreen('menuScreen');
  setHudVisible(false);
  setPauseVisible(false);
  renderMenu(state.profile);
  setOnline(state.online);
  App.game?.enterMenu();
}

function startGame() {
  if (!App.game) return;
  if (!state.online) {
    notify('Нет соединения с сервером. Игра не запущена.', 'error');
    return;
  }
  hideAllScreens();
  setHudVisible(true);
  setPauseVisible(true);
  App.game.startRun();
  if (!document.fullscreenElement && window.innerWidth < 900) {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});
  }
}

function togglePause() {
  const game = App.game;
  if (!game) return;
  if (game.mode === 'play') {
    game.pause();
    showPause();
    setPauseVisible(false);
  } else if (game.mode === 'pause') {
    game.resume();
    hidePause();
    setPauseVisible(true);
  }
}

function quitToMenu() {
  hidePause();
  showMenu();
}

async function handleRunEnd({ score, gold }) {
  const previousBest = state.profile?.best || 0;
  const record = score > previousBest;
  setHudVisible(false);
  setPauseVisible(false);
  showOver({ score, gold, best: Math.max(previousBest, score), record });

  try {
    const result = await API.finishRun({ distance: score, gold });
    setProfile(result.profile);
    showOver({ score, gold, best: result.profile.best, record: record || result.recordBroken });
  } catch (error) {
    notify(`Рекорд не сохранён: ${error.message}`, 'error', 7000);
    if (error instanceof AuthError) bus.emit('server:auth-lost');
  }
}

async function openSettings() {
  renderSettings(state.profile);
  showScreen('settingsScreen');
}

async function loginByHvid(hvid, password) {
  const result = await API.login(hvid, password);
  state.token = result.token;
  state.kickSeq = result.kickSeq;
  saveSession();
  setProfile(result.profile);
  await pollOnce();
  renderMenu(state.profile);
  renderSettings(state.profile);
  notify('Вход выполнен', 'success');
}

// ---------------------------------------------------------------- boot
async function loadConfig() {
  const remote = await API.config();
  if (remote.skins?.length) CONFIG.skins = remote.skins;
  if (remote.packs?.length) CONFIG.packs = remote.packs;
  if (remote.events?.length) CONFIG.events = remote.events;
  if (remote.casino) deepMerge(CONFIG.casino, remote.casino);
  if (remote.ranks) deepMerge(CONFIG.ranks, remote.ranks);
  if (remote.limits) deepMerge(CONFIG.limits, remote.limits);
  if (remote.version) state.serverVersion = remote.version;
}

async function authenticate() {
  if (state.token) {
    try {
      const me = await API.me();
      state.kickSeq = Number(me.kickSeq) || 0;
      setProfile(me.profile);
      return;
    } catch (error) {
      if (error instanceof AuthError) {
        clearSession();
      } else {
        throw error;
      }
    }
  }

  const result = await API.authStart(state.deviceId);
  state.token = result.token;
  state.kickSeq = Number(result.kickSeq) || 0;
  state.serverVersion = result.serverVersion || state.serverVersion;
  setProfile(result.profile);
  saveSession();
}

async function initGame() {
  await waitForThree();
  const game = new Game({ skin: state.profile?.skin || 'default' });
  game.onScore = (value) => setScore(value);
  game.onGold = (value) => setGold(value);
  game.onKumys = (payload) => setKumys(payload);
  game.onStart = () => {
    setHudVisible(true);
    setPauseVisible(true);
  };
  game.onEnd = (result) => { handleRunEnd(result); };
  game.onPauseRequest = () => togglePause();
  game.init($('#game'));
  App.game = game;
}

function bindUi() {
  initScreens({
    onPlay: startGame,
    onShop: openShop,
    onCasino: openCasino,
    onSettings: openSettings,
    onAdmin: openAdmin,
    onResume: () => {
      App.game?.resume();
      hidePause();
      setPauseVisible(true);
    },
    onQuit: quitToMenu,
    onPause: togglePause,
    onRetry: () => {
      if (isOverVisible()) startGame();
    },
    onMenu: showMenu,
    onShopBack: showMenu,
    onCasinoBack: showMenu,
    onSettingsBack: showMenu,
    onAdminClose: showMenu,
    onBack: () => {
      if (!isMenuVisible()) showMenu();
    },
    onLogin: loginByHvid,
    onToast: notify,
  });

  initShop({ onProfile: () => renderMenu(state.profile) });
  initCasino({ onProfile: () => renderMenu(state.profile) });
  initAdmin({ onProfile: () => renderMenu(state.profile) });
  bindBanButton();

  $('#bootRetry')?.addEventListener('click', () => window.location.reload());

  document.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.code === 'Enter' && (isMenuVisible() || isOverVisible())) {
      event.preventDefault();
      startGame();
    }
    if (event.code === 'Escape') {
      const admin = !$('#adminScreen')?.classList.contains('hidden');
      const shop = !$('#shopScreen')?.classList.contains('hidden');
      const casino = !$('#casinoScreen')?.classList.contains('hidden');
      const settings = !$('#settingsScreen')?.classList.contains('hidden');
      if (admin || shop || casino || settings) {
        event.preventDefault();
        showMenu();
      }
    }
  });

  document.addEventListener('contextmenu', (event) => {
    if (!event.target.closest('input')) event.preventDefault();
  });
}

function bindEvents() {
  bus.on('profile', (profile) => {
    renderMenu(profile);
    App.game?.setSkin(profile.skin);
    if (!$('#shopScreen')?.classList.contains('hidden')) refreshShop();
    if (!$('#casinoScreen')?.classList.contains('hidden')) updateCasinoBalance();
    if (!$('#settingsScreen')?.classList.contains('hidden')) renderSettings(profile);
    if (!$('#adminScreen')?.classList.contains('hidden')) {
      $('#adminRank').textContent = CONFIG.ranks[profile.rank]?.label || '—';
    }
  });

  bus.on('events', () => {
    if ($('#adminScreen')?.classList.contains('hidden')) return;
    refreshActiveEvents();
  });

  bus.on('rank', () => {
    $('#btnAdmin')?.classList.toggle('hidden', !isStaff());
  });

  bus.on('server:ban', ({ until, reason }) => showBan({ until, reason }));
  bus.on('server:kick', () => fatal('Кикнут с сервера', 'Модератор выкинул тебя из игры. После перезахода всё будет как прежде.', 'kicked'));
  bus.on('server:offline', () => fatal('Связь потеряна', 'Интернет или сервер пропали во время игры. Приложение аварийно закрыто.', 'offline'));
  bus.on('server:auth-lost', () => fatal('Сессия истекла', 'Перезапусти игру и войди снова.', 'auth'));
  bus.on('app:fatal', () => {
    stopSync();
    setHudVisible(false);
    document.querySelectorAll('.screen').forEach((screen) => screen.classList.add('hidden'));
  });

  Connection.onLost((reason) => {
    fatal('Связь потеряна', `${reason}. Приложение аварийно закрыто.`, 'connection');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && App.game?.mode === 'play') togglePause();
  });

  window.addEventListener('online', () => {
    setOnline(true);
    if (booted) pollOnce();
  });
  window.addEventListener('offline', () => setOnline(false));
}

function refreshActiveEvents() {
  const container = $('#activeEvents');
  if (!container) return;
  const events = state.events || [];
  if (!events.length) {
    container.innerHTML = '<p class="admin-section-sub" style="margin:0">Активных эвентов нет.</p>';
    return;
  }
  const rank = state.profile?.rank || 'player';
  container.innerHTML = events.map((event) => {
    const canStop = rank === 'admin' || (event.scope !== 'global' && event.hvid === state.profile?.hvid);
    return `
    <div class="active-event">
      <span>${event.emoji} <b>${escapeHtml(event.label)}</b> · ${event.scope === 'global' ? 'сервер' : 'HVID ' + escapeHtml(event.hvid)} · ${formatTime(event.endsAt - Date.now())}</span>
      ${canStop ? `<button class="stop-btn" data-stop-event="${event.id}">Стоп</button>` : ''}
    </div>`;
  }).join('');
}

async function boot() {
  bindUi();
  bindEvents();
  showBoot('Подключение к серверу…');
  initGoldIcons();

  if (!navigator.onLine) {
    showBoot('Нет интернета. Игра не запустится без сети.', { error: true, retry: true });
    return;
  }

  const reachable = await Connection.boot();
  if (!reachable) {
    showBoot('Сервер недоступен. Проверь интернет и адрес сервера.', { error: true, retry: true });
    return;
  }

  try {
    showBoot('Загрузка конфигурации…');
    await loadConfig();

    showBoot('Вход в аккаунт…');
    await authenticate();

    if (!state.profile || !state.profile.hasPassword) {
      showBoot('Пароль…');
      await ensurePassword();
    }

    showBoot('Загрузка 3D…');
    await initGame();

    await pollOnce();
    if (isFatal()) return;
    renderMenu(state.profile);
    renderSettings(state.profile);
    setOnline(true);
    initEventIcons();

    booted = true;
    state.booted = true;
    App.bootedAt = Date.now();
    showMenu();
    startSync();
    checkForUpdates();

    if (!window.__GOLDA_IS_APP__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  } catch (error) {
    console.error('[boot]', error);
    if (error instanceof BanError) {
      showBan({ until: error.until, reason: error.reason });
      return;
    }
    const message = error instanceof ApiError ? error.message : error.message || 'Не удалось запустить игру';
    showBoot(message, { error: true, retry: true });
  }
}

boot();
