import { $, clamp, formatNumber, goldIcon, sleep } from '../core/utils.js';
import { CONFIG } from '../core/config.js';
import { state, setProfile, goldBalance, eventModifiers } from '../core/state.js';
import { API } from '../net/api.js';
import { notify } from './notifications.js';
import { showScreen } from './screens.js';

const WHEEL_COLORS = ['#ff5f6f', '#ff9d1f', '#ffe066', '#4be08d', '#58c7ff', '#b58cff', '#ff7ad1'];

let game = 'roulette';
let spinning = false;
let wheelRotation = 0;
let wheelSignature = '';
let handlers = {};

export function initCasino(options = {}) {
  handlers = options;

  $('#casinoGames')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-game]');
    if (!button || spinning) return;
    game = button.dataset.game;
    for (const chip of $('#casinoGames').querySelectorAll('[data-game]')) {
      chip.classList.toggle('active', chip === button);
    }
    $('#reels').classList.toggle('hidden', game !== 'roulette');
    $('#wheelWrap').classList.toggle('hidden', game !== 'wheel');
    $('#casinoResult').className = 'casino-result';
    $('#casinoResult').textContent = game === 'roulette' ? 'Три символа. Два в ряд — x2, три — x3.' : 'Колесо фортуны. Крути и забирай множитель.';
    if (game === 'wheel') buildWheel();
  });

  $('#casinoScreen')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-bet]');
    if (chip) {
      const input = $('#betInput');
      if (chip.dataset.bet === 'max') input.value = Math.min(CONFIG.casino.maxBet, goldBalance());
      else input.value = Number(chip.dataset.bet);
      return;
    }
    const step = event.target.closest('[data-step]');
    if (step) {
      const input = $('#betInput');
      input.value = Math.max(1, Number(input.value || 0) + Number(step.dataset.step || 0));
    }
  });

  $('#btnSpin')?.addEventListener('click', spin);
  $('#betInput')?.addEventListener('input', (event) => {
    event.target.value = event.target.value.replace(/[^\d]/g, '');
  });

  buildWheel();
}

export function openCasino() {
  game = 'roulette';
  for (const chip of $('#casinoGames')?.querySelectorAll('[data-game]') || []) {
    chip.classList.toggle('active', chip.dataset.game === 'roulette');
  }
  $('#reels')?.classList.remove('hidden');
  $('#wheelWrap')?.classList.add('hidden');

  showScreen('casinoScreen');
  updateCasinoBalance();
  const input = $('#betInput');
  if (!input) return;
  const balance = goldBalance();
  input.value = String(clamp(10, CONFIG.casino.minBet, Math.max(CONFIG.casino.minBet, balance)));
  $('#casinoResult').className = 'casino-result';
  $('#casinoResult').textContent = 'Выбери ставку и крути.';
  buildWheel();
}

export function updateCasinoBalance() {
  $('#casinoGolda').textContent = formatNumber(goldBalance());
  const mods = eventModifiers();
  $('#casinoLuck').textContent = `x${mods.luck}`;
  const wheel = $('#wheel');
  if (wheel) wheel.style.opacity = goldBalance() <= 0 ? '0.55' : '1';
}

function buildWheel() {
  const wheel = $('#wheel');
  if (!wheel) return;
  const sectors = CONFIG.casino.wheel.sectors || [];
  const step = 360 / sectors.length;
  const stops = sectors.map((sector, index) => {
    const color = WHEEL_COLORS[index % WHEEL_COLORS.length];
    return `${color} ${index * step}deg ${(index + 1) * step}deg`;
  });
  wheel.style.background = `conic-gradient(${stops.join(',')})`;

  const signature = sectors.map((sector) => sector.label).join('|');
  if (signature !== wheelSignature) {
    wheelSignature = signature;
    wheel.innerHTML = '';
    const labels = document.createElement('div');
    labels.className = 'wheel-labels';
    sectors.forEach((sector, index) => {
      const label = document.createElement('span');
      label.textContent = sector.label;
      label.style.transform = `rotate(${index * step + step / 2}deg) translateY(-76px)`;
      labels.appendChild(label);
    });
    wheel.appendChild(labels);
  }
}

async function spin() {
  if (spinning) return;
  const input = $('#betInput');
  const bet = Math.trunc(Number(input?.value || 0));
  const min = CONFIG.casino.minBet;
  const max = Math.min(CONFIG.casino.maxBet, goldBalance());

  if (!Number.isFinite(bet) || bet < min) {
    setResult(`Минимальная ставка — ${formatNumber(min)}`, 'lose');
    return;
  }
  if (bet > max) {
    setResult(`Недостаточно голды. На балансе ${formatNumber(goldBalance())}`, 'lose');
    return;
  }

  spinning = true;
  $('#btnSpin').disabled = true;
  setResult('Крутим…');

  const reels = Array.from(document.querySelectorAll('#reels .reel'));
  reels.forEach((reel) => {
    reel.classList.remove('win');
    reel.classList.add('spinning');
  });

  let result;
  try {
    result = await API.casino(game, bet);
  } catch (error) {
    reels.forEach((reel) => reel.classList.remove('spinning'));
    spinning = false;
    $('#btnSpin').disabled = false;
    setResult(error.message || 'Ставка не принята', 'lose');
    return;
  }

  if (game === 'roulette') {
    await animateReels(result.symbols || []);
    const ids = result.symbolIds || [];
    const triple = ids.length === 3 && ids[0] === ids[1] && ids[1] === ids[2];
    const pair = ids.length === 3 && (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]);
    reels.forEach((reel) => reel.classList.toggle('win', triple || pair));
  } else {
    await animateWheel(Number(result.index) || 0);
  }

  setProfile(result.profile);
  updateCasinoBalance();
  handlers.onProfile?.();

  if (result.win) {
    const mult = result.label || `x${result.payoutMult}`;
    setResult(`${goldIcon()} Выигрыш: ${formatNumber(result.payout)} (${mult}${result.luck > 1 ? `, удача x${result.luck}` : ''})`, 'win');
    notify(`+${formatNumber(result.payout)} голды`, 'gold');
  } else if (result.payout > 0) {
    const mult = result.label || `x${result.payoutMult}`;
    setResult(`${goldIcon()} Возврат: ${formatNumber(result.payout)} (${mult})`, '');
  } else {
    setResult(`Проигрыш. Ставка ${formatNumber(result.bet)} ушла казино.`, 'lose');
  }

  spinning = false;
  $('#btnSpin').disabled = false;
}

function setResult(html, type = '') {
  const node = $('#casinoResult');
  if (!node) return;
  node.className = `casino-result ${type}`.trim();
  node.innerHTML = html;
}

async function animateReels(finalSymbols) {
  const reels = Array.from(document.querySelectorAll('#reels .reel'));
  const symbols = (CONFIG.casino.roulette.symbols || []).map((s) => s.emoji);
  if (!symbols.length) symbols.push('🍒', '🍋', '🔔');

  for (let tick = 0; tick < 9; tick++) {
    reels.forEach((reel) => {
      reel.textContent = symbols[Math.floor(Math.random() * symbols.length)];
    });
    await sleep(80);
  }

  for (let i = 0; i < reels.length; i++) {
    reels[i].textContent = finalSymbols[i] || '❔';
    reels[i].classList.remove('spinning');
    await sleep(110);
  }
}

function animateWheel(index) {
  return new Promise((resolve) => {
    const wheel = $('#wheel');
    const sectors = CONFIG.casino.wheel.sectors || [];
    const step = 360 / Math.max(1, sectors.length);
    const target = 360 * 6 - (index * step + step / 2);
    // keep increasing so CSS always spins forward
    const current = wheelRotation % 360;
    wheelRotation += 360 * 6 + ((target - current + 360) % 360);
    wheel.style.transform = `rotate(${wheelRotation}deg)`;
    setTimeout(resolve, 3250);
  });
}
