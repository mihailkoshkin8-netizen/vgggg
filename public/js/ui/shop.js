import { $, escapeHtml, formatNumber, goldIcon } from '../core/utils.js';
import { CONFIG } from '../core/config.js';
import { state, setProfile, goldBalance } from '../core/state.js';
import { API } from '../net/api.js';
import { notify } from './notifications.js';
import { showScreen } from './screens.js';
import { ABILITIES } from '../game/abilities.js';
import { ensureAbilityCss } from './ability.js';

let activeTab = 'skins';
let busy = false;
let handlers = {};

export function initShop(options = {}) {
  handlers = options;
  ensureAbilityCss();
  $('#shopTabs')?.addEventListener('click', (event) => {
    const button = event.target.closest('.tab');
    if (!button) return;
    activeTab = button.dataset.tab;
    for (const tab of $('#shopTabs').querySelectorAll('.tab')) tab.classList.toggle('active', tab === button);
    renderShop();
  });

  $('#shopBody')?.addEventListener('click', async (event) => {
    const card = event.target.closest('[data-skin-id]');
    if (!card || busy) return;
    await handleSkin(Number(card.dataset.price), card.dataset.skinId);
  });

  $('#shopBody')?.addEventListener('submit', async (event) => {
    const form = event.target.closest('.promo-form');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('.promo-input');
    const status = form.querySelector('.promo-status');
    const code = input.value.trim();
    if (!code) {
      status.textContent = 'Введи промокод';
      return;
    }
    status.className = 'promo-status';
    status.textContent = 'Проверяем…';
    try {
      const result = await API.promo(code);
      if (result.ok) {
        setProfile(result.profile);
        status.className = 'promo-status success';
        status.textContent = '+' + formatNumber(result.reward) + ' голды зачислено';
        input.value = '';
        notify('Промокод активирован: +' + formatNumber(result.reward) + ' голды', 'gold');
        updateShopBalance();
      } else {
        status.textContent = result.message || 'Промокод не подошёл';
      }
    } catch (error) {
      status.textContent = error.message || 'Промокод не подошёл';
    }
  });
}

export function openShop() {
  activeTab = 'skins';
  for (const tab of $('#shopTabs')?.querySelectorAll('.tab') || []) {
    tab.classList.toggle('active', tab.dataset.tab === 'skins');
  }
  renderShop();
  showScreen('shopScreen');
}

export function updateShopBalance() {
  const node = $('#shopGolda');
  if (node) node.textContent = formatNumber(goldBalance());
}

/** Light refresh on profile updates: never touches the promo input. */
export function refreshShop() {
  updateShopBalance();
  if (activeTab === 'skins') {
    const body = $('#shopBody');
    if (body) renderSkins(body);
  } else if (activeTab === 'abilities') {
    const body = $('#shopBody');
    if (body) renderAbilities(body);
  }
}

export function renderShop() {
  const body = $('#shopBody');
  if (!body) return;
  updateShopBalance();

  if (activeTab === 'skins') renderSkins(body);
  else if (activeTab === 'promo') renderPromo(body);
  else if (activeTab === 'abilities') renderAbilities(body);
  else {
    body.innerHTML = `
      <div class="coming-soon">
        <span class="emoji">${goldIcon(52)}</span>
        <h3>COMING SOON</h3>
        <p>Паки голды уже есть в админке. Отдельный магазин голды появится позже.</p>
      </div>`;
  }
}

function renderAbilities(body) {
  const owned = new Set(state.profile?.skins || []);
  const skins = CONFIG.skins || [];
  const rows = skins.map((skin) => {
    const ability = ABILITIES[skin.id];
    const isOwned = owned.has(skin.id);
    const title = ability ? escapeHtml(ability.name) : 'Без способности';
    const desc = ability ? escapeHtml(ability.desc) : 'Обычный бегун: только кумыс.';
    return `
      <div class="ability-card ${isOwned ? '' : 'locked'}">
        <div class="ab-card-icon">${ability ? '⚡' : '—'}</div>
        <div>
          <div class="ab-card-name">${title}</div>
          <div class="ab-card-skin">${escapeHtml(skin.name)}${isOwned ? '' : ' · скин не куплен'}</div>
          <div class="ab-card-desc">${desc}</div>
        </div>
      </div>`;
  }).join('');

  body.innerHTML = `
    <div class="ability-list">
      <div class="ability-card">
        <div class="ab-card-icon">🥛</div>
        <div>
          <div class="ab-card-name">Кумыс (у всех скинов)</div>
          <div class="ab-card-skin">Пробел на ПК или двойной тап</div>
          <div class="ab-card-desc">Работает у каждого скина отдельно от способности скина.</div>
        </div>
      </div>
      ${rows || '<div class="coming-soon"><h3>Скины не загрузились</h3><p>Нет связи с сервером.</p></div>'}
      <p class="settings-note">Способность скина включается кнопкой ⚡ справа внизу или клавишей H.</p>
    </div>`;
}

function renderSkins(body) {
  const skins = CONFIG.skins.length ? CONFIG.skins : [];
  if (!skins.length) {
    body.innerHTML = '<div class="coming-soon"><h3>Скины не загрузились</h3><p>Нет связи с сервером.</p></div>';
    return;
  }

  const profile = state.profile;
  const owned = new Set(profile?.skins || []);

  body.innerHTML = `<div class="skin-list">${skins.map((skin) => {
    const isOwned = owned.has(skin.id);
    const isEquipped = profile?.skin === skin.id;
    const cls = ['skin-card', isEquipped ? 'equipped' : isOwned ? 'owned' : 'locked'].join(' ');
    const background = skin.id.includes('gold') ? '#ffd700' : skin.id.includes('man') ? '#1a1a1a' : skin.id === 'golda' ? '#6b4a3a' : '#e0ac8a';
    const ability = ABILITIES[skin.id];
    const action = isEquipped
      ? '<span class="skin-action equipped">Надето ✓</span>'
      : isOwned
        ? '<span class="skin-action owned">Надеть</span>'
        : `<span class="skin-action">${goldIcon()} ${formatNumber(skin.price)}</span>`;

    return `
      <div class="${cls}" data-skin-id="${escapeHtml(skin.id)}" data-price="${skin.price}">
        <div class="skin-preview" style="background:${background}">${skin.preview || '🧍'}</div>
        <div class="skin-info">
          <div class="skin-name">${escapeHtml(skin.name)}</div>
          <div class="skin-desc">${escapeHtml(skin.desc || '')}</div>
          ${ability ? `<div class="skin-desc ability-line">⚡ ${escapeHtml(ability.name)}</div>` : ''}
        </div>
        ${action}
      </div>`;
  }).join('')}</div>`;
}

function renderPromo(body) {
  body.innerHTML = `
    <div class="promo-box">
      <h3>Промокод</h3>
      <p>Введи код и нажми «Применить». Награда зачислится на аккаунт.</p>
      <form class="promo-form">
        <input class="promo-input" name="code" placeholder="GOLDA2026" maxlength="32" autocomplete="off">
        <button class="btn btn-primary" type="submit">Применить</button>
        <div class="promo-status"></div>
      </form>
    </div>`;
}

async function handleSkin(price, skinId) {
  if (!skinId || busy) return;
  const profile = state.profile;
  const owned = profile?.skins?.includes(skinId);
  if (!owned && price > goldBalance()) {
    notify('Недостаточно голды', 'error');
    return;
  }
  busy = true;
  try {
    const result = owned ? await API.equipSkin(skinId) : await API.buySkin(skinId);
    setProfile(result.profile);
    notify(owned ? 'Скин надет' : `Куплен скин: ${result.skin?.name || skinId}`, 'success');
    renderShop();
    handlers.onProfile?.();
  } catch (error) {
    notify(error.message || 'Не удалось', 'error');
  } finally {
    busy = false;
  }
}
