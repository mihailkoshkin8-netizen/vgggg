import { API } from './api.js';
import { CONFIG, APP_VERSION } from '../core/config.js';
import { deepMerge, safeStorageGet, safeStorageSet } from '../core/utils.js';
import { notify } from '../ui/notifications.js';
import { hooks } from '../core/hooks.js';

const APPLIED_KEY = 'golda.appliedPatches';

function appliedVersions() {
  try {
    return new Set(JSON.parse(safeStorageGet(APPLIED_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function rememberApplied(version) {
  const applied = appliedVersions();
  applied.add(version);
  safeStorageSet(APPLIED_KEY, JSON.stringify(Array.from(applied).slice(-50)));
}

/**
 * «Обновления по воздуху»: сервер отдаёт JSON-правки конфига и (опционально)
 * JS-хотфикс. Всё применяется на лету, новый APK/переустановка не нужны.
 */
export async function checkForUpdates() {
  if (!CONFIG.features.ota) return;
  let data;
  try {
    data = await API.updates(APP_VERSION);
  } catch (error) {
    console.warn('[ota] check failed:', error.message);
    return;
  }
  if (!data || !Array.isArray(data.patches) || !data.patches.length) return;

  if (data.mustUpdate) {
    notify('Версия приложения устарела. Обнови игру.', 'error', 9000);
  }

  const applied = appliedVersions();
  for (const patch of data.patches) {
    if (applied.has(patch.version)) continue;
    try {
      if (patch.content && typeof patch.content === 'object') {
        deepMerge(CONFIG, patch.content);
      }
      if (patch.hotfix) {
        const base = CONFIG.api.base || location.origin;
        const hotfixUrl = new URL(patch.hotfix, base).href;
        const module = await import(/* @vite-ignore */ `${hotfixUrl}${hotfixUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(patch.hash || patch.version)}`);
        if (typeof module.apply === 'function') {
          await module.apply({
            config: CONFIG,
            version: APP_VERSION,
            notify,
            hooks,
          });
        }
      }
      rememberApplied(patch.version);
      notify(`Обновление ${patch.version} применено`, 'success', 5000);
    } catch (error) {
      console.warn('[ota] patch failed:', patch.version, error);
    }
  }
}
