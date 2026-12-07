import { $ } from '../core/utils.js';
import { state, setProfile } from '../core/state.js';
import { API } from '../net/api.js';
import { notify } from './notifications.js';

let active = false;
let pending = null;

const MIN_PASSWORD = 6;

/**
 * Blocking first-run password setup. Called after login when profile.hasPassword
 * is false. The overlay cannot be closed until the password is set.
 */
export function ensurePassword() {
  if (state.profile && state.profile.hasPassword) return Promise.resolve();
  if (pending) return pending;

  const overlay = $('#passwordOverlay');
  const input = $('#passwordInput');
  const confirm = $('#passwordConfirm');
  const error = $('#passwordError');
  const button = $('#passwordSave');
  if (!overlay || !input || !confirm || !error || !button) return Promise.resolve();

  active = true;
  overlay.classList.remove('hidden');
  error.textContent = '';
  input.value = '';
  confirm.value = '';
  input.placeholder = `Пароль (минимум ${MIN_PASSWORD} символов)`;
  input.focus();

  const submit = async () => {
    if (button.disabled) return;
    const password = input.value;
    const again = confirm.value;
    if (password.length < MIN_PASSWORD) {
      error.textContent = `Пароль должен быть не короче ${MIN_PASSWORD} символов.`;
      input.focus();
      return;
    }
    if (password !== again) {
      error.textContent = 'Пароли не совпадают.';
      confirm.focus();
      return;
    }
    button.disabled = true;
    button.textContent = 'Сохраняем…';
    error.textContent = '';
    try {
      const result = await API.setPassword(password);
      setProfile(result.profile);
      overlay.classList.add('hidden');
      active = false;
      pending = null;
      button.disabled = false;
      button.textContent = 'Сохранить пароль';
      notify('Пароль установлен. Теперь вход по HVID — с паролем.', 'success', 6000);
      resolvePending();
    } catch (requestError) {
      if (requestError && requestError.status === 404) {
        // Старый сервер без /api/auth/set-password: не блокируем вход.
        overlay.classList.add('hidden');
        active = false;
        pending = null;
        button.disabled = false;
        button.textContent = 'Сохранить пароль';
        notify('Сервер старой версии: пароли включатся после обновления server.js.', 'error', 9000);
        resolvePending();
        return;
      }
      error.textContent = requestError.message || 'Не удалось сохранить пароль.';
      button.disabled = false;
      button.textContent = 'Сохранить пароль';
    }
  };

  button.onclick = submit;
  input.onkeydown = (event) => { if (event.key === 'Enter') submit(); };
  confirm.onkeydown = (event) => { if (event.key === 'Enter') submit(); };

  pending = new Promise((resolve) => {
    // Stored on a closure-level function so submit can resolve it.
    resolvePending = resolve;
  });
  return pending;
}

let resolvePending = () => {};
