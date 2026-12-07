let cssAdded = false;

/** Подключает стили кнопки способности (index.html менять не нужно). */
export function ensureAbilityCss() {
  if (cssAdded || typeof document === 'undefined') return;
  cssAdded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'css/ability.css';
  document.head.appendChild(link);
}

/**
 * Кнопка способности с молнией в правом нижнем углу.
 * update() вызывается каждый кадр и трогает DOM только при изменениях.
 */
export function createAbilityUi({ onPress }) {
  ensureAbilityCss();
  const button = document.createElement('button');
  button.id = 'abilityBtn';
  button.type = 'button';
  button.className = 'ability-btn hidden';
  button.setAttribute('aria-label', 'Способность');
  button.innerHTML = '<span class="ab-icon">⚡</span><span class="ab-sec"></span><span class="ab-key">H</span><span class="ab-name"></span>';
  (document.getElementById('app') || document.body).appendChild(button);

  const secNode = button.querySelector('.ab-sec');
  const iconNode = button.querySelector('.ab-icon');
  const nameNode = button.querySelector('.ab-name');

  // Нажатие по кнопке не должно считаться свайпом или двойным тапом (кумыс) в игре.
  const stop = (event) => event.stopPropagation();
  button.addEventListener('touchstart', stop, { passive: true });
  button.addEventListener('touchend', stop, { passive: true });
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onPress?.();
  });
  button.addEventListener('contextmenu', (event) => event.preventDefault());

  const cache = { visible: false, fill: -1, seconds: -1, cooling: null, active: null, name: '' };

  return {
    update(abilities, mode, intro) {
      const visible = Boolean(abilities?.hasAbility) && mode === 'play';
      if (visible !== cache.visible) {
        cache.visible = visible;
        button.classList.toggle('hidden', !visible);
      }
      if (!visible) return;
      const ui = abilities.uiState();
      const fill = Math.round(ui.fill * 100) / 100;
      if (fill !== cache.fill) {
        cache.fill = fill;
        button.style.setProperty('--fill', String(fill));
      }
      const cooling = !ui.ready || Boolean(intro);
      if (cooling !== cache.cooling) {
        cache.cooling = cooling;
        button.classList.toggle('cooling', cooling && !ui.active);
      }
      if (ui.active !== cache.active) {
        cache.active = ui.active;
        button.classList.toggle('active', ui.active);
        if (ui.active) button.classList.remove('cooling');
      }
      const seconds = ui.ready || ui.active ? 0 : ui.seconds;
      if (seconds !== cache.seconds) {
        cache.seconds = seconds;
        secNode.textContent = seconds > 0 ? String(seconds) : '';
        iconNode.style.visibility = seconds > 0 ? 'hidden' : 'visible';
      }
      if (ui.name !== cache.name) {
        cache.name = ui.name;
        nameNode.textContent = ui.name;
      }
    },
    hide() {
      cache.visible = false;
      button.classList.add('hidden');
    },
  };
}
