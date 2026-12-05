import { $ } from '../core/utils.js';

const MAX_TOASTS = 4;

export function notify(text, type = '', duration = 5000) {
  const container = $('#notifications');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`.trim();
  toast.textContent = String(text);
  container.appendChild(toast);

  while (container.children.length > MAX_TOASTS) container.firstElementChild.remove();

  const remove = () => {
    toast.classList.add('out');
    setTimeout(() => toast.remove(), 260);
  };
  const timer = setTimeout(remove, duration);
  toast.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  }, { once: true });
}
