import { $, formatNumber } from '../core/utils.js';

export function setHudVisible(visible) {
  $('#hud')?.classList.toggle('hidden', !visible);
}

export function setScore(value) {
  const node = $('#score');
  if (node) node.textContent = formatNumber(value);
}

export function setGold(value) {
  const node = $('#golda');
  if (node) node.textContent = formatNumber(value);
}

export function setKumys({ pct = 100, status = 'готов', active = false } = {}) {
  const card = $('#kumys');
  const fill = $('#kumysFill');
  const label = $('#kumysStatus');
  if (card) card.classList.toggle('active', Boolean(active));
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (label) label.textContent = status;
}

export function setPauseVisible(visible) {
  $('#pauseBtn')?.classList.toggle('hidden', !visible);
}
