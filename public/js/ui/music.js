import { $, safeStorageGet, safeStorageSet } from '../core/utils.js';
import { CONFIG } from '../core/config.js';
import { bus } from '../core/bus.js';
import { API } from '../net/api.js';
import { ensureFeaturesCss } from './leaderboard.js';

const KEY_OFF = 'golda.music.off.v1';
const KEY_TRACK = 'golda.music.track.v1';
const KEY_VOLUME = 'golda.music.volume.v1';

let audio = null;
let songs = [];
let off = false;
let track = '';
let volume = 0.6;
let gestureBound = false;
let loaded = false;

function songUrl(file) {
  return `${CONFIG.api.base}/assets/songs/${encodeURIComponent(file)}`;
}

function currentSong() {
  return songs.find((song) => song.file === track) || null;
}

function setStatus() {
  const node = $('#musicStatus');
  if (!node) return;
  if (!songs.length) node.textContent = 'Песен пока нет: положи файлы в папку assets/songs.';
  else if (off) node.textContent = 'Музыка выключена.';
  else node.textContent = currentSong() ? `Играет по кругу: ${currentSong().name}` : '';
}

function ensureAudio() {
  if (audio) return audio;
  audio = new Audio();
  audio.loop = true; // песня играет бесконечно
  audio.preload = 'auto';
  audio.volume = volume;
  return audio;
}

/** Запускает или останавливает музыку по текущим настройкам. */
function apply() {
  setStatus();
  const song = currentSong();
  if (off || !song) {
    audio?.pause();
    return;
  }
  const player = ensureAudio();
  const url = songUrl(song.file);
  if (player.dataset.file !== song.file) {
    player.src = url;
    player.dataset.file = song.file;
    player.currentTime = 0;
  }
  player.volume = volume;
  player.loop = true;
  const attempt = player.play();
  if (attempt && typeof attempt.catch === 'function') attempt.catch(() => waitForGesture());
}

/** Браузеры не дают включить звук до первого касания: ждём его и запускаем. */
function waitForGesture() {
  if (gestureBound) return;
  gestureBound = true;
  const resume = () => {
    gestureBound = false;
    for (const type of ['pointerdown', 'keydown', 'touchend']) window.removeEventListener(type, resume, true);
    if (!off && currentSong()) apply();
  };
  for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, resume, true);
}

function renderBox() {
  const box = $('#musicBox');
  if (!box) return;
  const options = songs.map((song) => `<option value="${escapeAttr(song.file)}" ${song.file === track ? 'selected' : ''}>${escapeText(song.name)}</option>`).join('');
  box.innerHTML = `
    <h3>🎵 Музыка</h3>
    <select id="musicSelect" class="music-select" ${songs.length ? '' : 'disabled'}>${options || '<option>Нет песен</option>'}</select>
    <label class="music-check"><input type="checkbox" id="musicOff" ${off ? 'checked' : ''}> Без музыки</label>
    <label class="music-volume">Громкость <input type="range" id="musicVolume" min="0" max="100" value="${Math.round(volume * 100)}"></label>
    <p class="music-status" id="musicStatus"></p>`;
  setStatus();
}

function escapeText(value) {
  return String(value).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}
function escapeAttr(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadSongs() {
  try {
    const data = await API.music();
    songs = Array.isArray(data.songs) ? data.songs : [];
    loaded = true;
  } catch {
    if (loaded) return;
    songs = [];
  }
  if (!songs.some((song) => song.file === track)) track = songs[0]?.file || '';
  renderBox();
  apply();
}

/** Список песен берётся с сервера из папки assets/songs, выбор хранится на устройстве. */
export function initMusic() {
  ensureFeaturesCss();
  off = safeStorageGet(KEY_OFF) === '1';
  track = safeStorageGet(KEY_TRACK) || '';
  const savedVolume = Number(safeStorageGet(KEY_VOLUME));
  if (Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1 && safeStorageGet(KEY_VOLUME) !== null) volume = savedVolume;

  const body = document.querySelector('#settingsScreen .settings-body');
  if (body && !document.getElementById('musicBox')) {
    const box = document.createElement('div');
    box.id = 'musicBox';
    box.className = 'music-box';
    body.insertBefore(box, body.querySelector('.settings-actions') || null);
  }
  renderBox();

  const box = $('#musicBox');
  box?.addEventListener('change', (event) => {
    if (event.target.id === 'musicSelect') {
      track = event.target.value;
      safeStorageSet(KEY_TRACK, track);
      apply();
    } else if (event.target.id === 'musicOff') {
      off = event.target.checked;
      safeStorageSet(KEY_OFF, off ? '1' : '0');
      apply();
    }
  });
  box?.addEventListener('input', (event) => {
    if (event.target.id !== 'musicVolume') return;
    volume = Math.max(0, Math.min(1, Number(event.target.value) / 100));
    safeStorageSet(KEY_VOLUME, String(volume));
    if (audio) audio.volume = volume;
  });

  // Список обновляется при каждом открытии настроек: новые файлы подхватываются без перезапуска.
  document.getElementById('btnSettings')?.addEventListener('click', () => loadSongs());
  document.addEventListener('visibilitychange', () => {
    if (!audio) return;
    if (document.hidden) audio.pause();
    else if (!off && currentSong()) apply();
  });
  bus.on('app:fatal', () => audio?.pause());

  loadSongs();
  waitForGesture();
}
