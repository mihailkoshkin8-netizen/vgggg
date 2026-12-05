import { $, formatTime } from '../core/utils.js';
import { state, activeEvents } from '../core/state.js';
import { bus } from '../core/bus.js';

let timer = null;
let lastSignature = '';

function signature(list) {
  return list.map((event) => `${event.id}:${event.endsAt}`).join('|');
}

function render() {
  const container = $('#eventIcons');
  if (!container) return;
  const events = activeEvents().sort((a, b) => a.endsAt - b.endsAt);

  const sig = signature(events);
  if (sig !== lastSignature) {
    lastSignature = sig;
    container.replaceChildren();
    for (const event of events) {
      const icon = document.createElement('div');
      icon.className = `event-icon ${event.kind}`;
      icon.dataset.eventId = event.id;
      icon.innerHTML = `<span class="ico">${event.emoji || '✨'}</span><span class="lbl"></span><span class="timer"></span>`;
      icon.querySelector('.lbl').textContent = event.label || event.name;
      container.appendChild(icon);
    }
  }

  const now = Date.now();
  for (const icon of container.children) {
    const event = events.find((e) => e.id === icon.dataset.eventId);
    const time = icon.querySelector('.timer');
    if (!event || !time) continue;
    const left = Number(event.endsAt) - now;
    time.textContent = left > 0 ? formatTime(left) : '0:00';
  }
}

export function initEventIcons() {
  if (timer) clearInterval(timer);
  render();
  timer = setInterval(render, 1000);
  bus.on('events', render);
  bus.on('profile', render);
}

export function stopEventIcons() {
  if (timer) clearInterval(timer);
  timer = null;
}
