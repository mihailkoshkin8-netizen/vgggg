export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** 1234567 -> "1.234.567" */
export function formatNumber(value) {
  const n = Math.trunc(Number(value) || 0);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatGold(value) {
  return formatNumber(value);
}

/** 90000 -> "1:30", 3700000 -> "1:01:40" */
export function formatTime(ms) {
  const total = Math.max(0, Math.ceil(Number(ms) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export function formatDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return '—';
  }
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function once(fn) {
  let done = false;
  return (...args) => {
    if (done) return undefined;
    done = true;
    return fn(...args);
  };
}

export function deepMerge(target, source) {
  if (!source || typeof source !== 'object') return target;
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) target[key] = {};
      deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

export function randomId(length = 16) {
  const bytes = new Uint8Array(length);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function safeStorageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore quota / private mode */ }
}

export function safeStorageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

export function goldIcon(size) {
  const src = (typeof window !== 'undefined' && window.__goldIconUrl) || 'assets/golda.png';
  const style = size ? ` style="width:${size}px;height:${size}px"` : '';
  return `<img class="gold-icon" src="${src}" alt=""${style}>`;
}

export function vibrate(pattern = 12) {
  try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
}
