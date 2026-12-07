/**
 * Способности скинов. Кумыс остаётся отдельной способностью у всех (пробел или двойной тап),
 * а эти включаются кнопкой ⚡ (на телефоне) или клавишей H (на ПК).
 * Время в секундах, внутри игры считается в кадрах (60 в секунду).
 */
export const ABILITIES = {
  default_gold: {
    id: 'goldLine', name: 'Золотая линия', cooldown: 35, duration: 10,
    desc: '10 секунд перед тобой тянется линия золота. Перезарядка 35 сек.',
  },
  golda: {
    id: 'highJump', name: 'Высокий прыжок', cooldown: 15, duration: 3,
    desc: 'Прыжок за экран на 3 секунды: золото собираешь, препятствия не страшны. После приземления 2 секунды иммунитета. Перезарядка 15 сек.',
  },
  golda_gold: {
    id: 'absorb', name: 'Золотой таран', cooldown: 30, duration: 10,
    desc: '10 секунд препятствия тебя не убивают, а дают +1 голды. Перезарядка 30 сек.',
  },
  man: {
    id: 'clear', name: 'Чистая дорога', cooldown: 25, duration: 15,
    desc: '15 секунд все препятствия пропадают. Перезарядка 25 сек.',
  },
  man_gold: {
    id: 'clearRows', name: 'Золотая дорога', cooldown: 35, duration: 15,
    desc: '15 секунд без препятствий, каждые 4 секунды ряды золота (15 слитков) на всех трёх дорожках. Перезарядка 35 сек.',
  },
  putin: {
    id: 'bus', name: 'Бусик ТЦК', cooldown: 35, duration: 5,
    desc: 'Приезжает бусик, ты садишься и 5 секунд едешь на двойной скорости сквозь препятствия, собирая золото со всех дорожек. Потом 2 секунды иммунитета. Перезарядка 35 сек.',
  },
  putin_gold: {
    id: 'busGold', name: 'Золотой бусик', cooldown: 45, duration: 5,
    desc: 'Как у Путина, но без иммунитета: после высадки 3 секунды без препятствий и ряды золота на трёх дорожках. Перезарядка 45 сек.',
  },
  tomperl: {
    id: 'magnet', name: 'Магнит', cooldown: 25, duration: 10,
    desc: 'Том Перл ест: 10 секунд всё золото притягивается к нему. Перезарядка 25 сек.',
  },
  tomperl_gold: {
    id: 'magnetPlus', name: 'Золотой магнит', cooldown: 30, duration: 10,
    desc: '10 секунд магнит и золота появляется вдвое больше. Перезарядка 30 сек.',
  },
};

export function abilityFor(skinId) {
  return ABILITIES[skinId] || null;
}

const FPS = 60;
const sec = (value) => Math.round(value * FPS);
const LANE_X = [-2, 0, 2];

/** Состояние, которое читает Game. Пустое состояние = способность ничего не меняет. */
function emptyState() {
  return {
    ghost: false, // препятствия не действуют (прыжок, бусик)
    immune: false, // препятствия исчезают при касании (иммунитет)
    absorb: false, // препятствия дают +1 голды вместо смерти
    goldAnyLane: false, // золото собирается со всех трёх дорожек
    speedMul: 1,
    positionY: null,
    lockActions: false, // нельзя прыгать и подкатываться
    hidePlayer: false,
    glow: false,
    suppressBlockers: false, // препятствия не появляются
    magnet: false,
    extraGold: false,
  };
}

export class AbilityController {
  constructor(game) {
    this.game = game;
    this.def = null;
    this.skinId = '';
    this.state = emptyState();
    this.reset();
  }

  setSkin(skinId) {
    this.skinId = skinId;
    this.def = abilityFor(skinId);
    this.reset();
  }

  /** Сбрасывает всё в начале забега. */
  reset() {
    this.cooldownLeft = 0;
    this.cooldownTotal = this.def ? sec(this.def.cooldown) : 0;
    this.phase = null; // null | { name, t, ... }
    this.timers = { goldLine: 0, rows: 0, immune: 0, suppress: 0 };
    this.laneX = 0;
    this.removeBus();
    this.state = emptyState();
    const player = this.game?.player?.group;
    if (player) player.visible = true;
  }

  get hasAbility() {
    return Boolean(this.def);
  }

  get isActive() {
    return this.phase !== null || this.timers.immune > 0 || this.timers.suppress > 0;
  }

  get isReady() {
    return Boolean(this.def) && this.cooldownLeft <= 0 && this.phase === null;
  }

  /** Кнопка ⚡ или клавиша H. */
  activate() {
    const g = this.game;
    if (!this.def || !this.isReady || g.mode !== 'play' || g.intro) return false;
    this.cooldownTotal = sec(this.def.cooldown);
    this.cooldownLeft = this.cooldownTotal;
    this.laneX = LANE_X[g.laneIndex];

    // Прерываем прыжок и подкат, чтобы анимации не конфликтовали.
    g.isJumping = false;
    g.isSliding = false;
    g.vy = 0;
    g.slideTimer = 0;

    const id = this.def.id;
    if (id === 'goldLine') this.phase = { name: 'goldLine', t: 0, total: sec(10) };
    else if (id === 'highJump') this.phase = { name: 'rise', t: 0, total: sec(3), rise: 25, fall: 25 };
    else if (id === 'absorb') this.phase = { name: 'absorb', t: 0, total: sec(10) };
    else if (id === 'clear' || id === 'clearRows') {
      g.obstacles.clearBlockers();
      this.phase = { name: id, t: 0, total: sec(15), nextRows: 0 };
    } else if (id === 'bus' || id === 'busGold') {
      this.phase = { name: 'arrive', t: 0, total: 40, gold: id === 'busGold' };
      this.createBus();
    } else if (id === 'magnet' || id === 'magnetPlus') {
      this.phase = { name: id, t: 0, total: sec(10) };
    }
    return true;
  }

  // ------------------------------------------------------------ шина
  createBus() {
    const g = this.game;
    this.bus = g.obstacles.createVehicle();
    this.bus.rotation.set(0, Math.PI, 0);
    this.bus.position.set(g.player.group.position.x, 0, -32);
    g.scene.add(this.bus);
  }

  removeBus() {
    if (this.bus) {
      this.game?.scene?.remove(this.bus);
      this.bus = null;
    }
  }

  // ------------------------------------------------------------ обновление каждый кадр
  update(dt) {
    const g = this.game;
    const s = emptyState();

    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    if (this.timers.immune > 0) this.timers.immune -= dt;
    if (this.timers.suppress > 0) this.timers.suppress -= dt;

    const phase = this.phase;
    if (phase) {
      phase.t += dt;
      switch (phase.name) {
        case 'goldLine': this.tickGoldLine(phase, s, dt); break;
        case 'rise': case 'hold': case 'fall': this.tickJump(phase, s); break;
        case 'absorb':
          s.absorb = true;
          s.glow = true;
          if (phase.t >= phase.total) this.phase = null;
          break;
        case 'clear': case 'clearRows': this.tickClear(phase, s, dt); break;
        case 'arrive': case 'board': case 'ride': case 'drop': this.tickBus(phase, s); break;
        case 'magnet': case 'magnetPlus': this.tickMagnet(phase, s); break;
        default: this.phase = null;
      }
    }

    if (this.timers.immune > 0) {
      s.immune = true;
      s.glow = true;
    }
    if (this.timers.suppress > 0) s.suppressBlockers = true;
    this.state = s;
    return s;
  }

  tickGoldLine(phase, s, dt) {
    const g = this.game;
    s.glow = true;
    this.timers.goldLine -= dt;
    // Одно золото каждые 4 кадра: количество не зависит от скорости забега.
    while (this.timers.goldLine <= 0) {
      g.obstacles.spawnGold(this.laneX, -60);
      this.timers.goldLine += 4;
    }
    if (phase.t >= phase.total) this.phase = null;
  }

  tickJump(phase, s) {
    const g = this.game;
    const PEAK = 14;
    s.ghost = true;
    s.lockActions = true;
    s.glow = true;
    const t = phase.t;
    const flightEnd = phase.total;
    let y;
    if (t < phase.rise) {
      const p = t / phase.rise;
      y = PEAK * (p * p * (3 - 2 * p));
      phase.name = 'rise';
    } else if (t < flightEnd - phase.fall) {
      y = PEAK;
      phase.name = 'hold';
    } else if (t < flightEnd) {
      const p = (flightEnd - t) / phase.fall;
      y = PEAK * (p * p * (3 - 2 * p));
      phase.name = 'fall';
    } else {
      y = 0;
      this.phase = null;
      this.timers.immune = sec(2); // иммунитет после приземления
      g.player.group.position.y = 0;
    }
    s.positionY = y;
  }

  tickClear(phase, s, dt) {
    const g = this.game;
    s.suppressBlockers = true;
    s.glow = true;
    if (phase.name === 'clearRows') {
      phase.nextRows -= dt;
      if (phase.nextRows <= 0) {
        g.obstacles.spawnGoldRows(15);
        phase.nextRows += sec(4);
      }
    }
    if (phase.t >= phase.total) {
      this.phase = null;
      this.timers.suppress = 0;
    }
  }

  tickBus(phase, s) {
    const g = this.game;
    const player = g.player.group;
    s.ghost = true;
    s.lockActions = true;
    s.glow = true;

    if (phase.name === 'arrive') {
      // Бусик подъезжает к игроку и тормозит перед ним.
      const p = Math.min(1, phase.t / phase.total);
      const eased = 1 - (1 - p) * (1 - p);
      this.bus.position.x = player.position.x;
      this.bus.position.z = -32 + eased * 29.2;
      if (phase.t >= phase.total) {
        phase.name = 'board';
        phase.t = 0;
        phase.total = 10;
      }
      return;
    }
    if (phase.name === 'board') {
      // Игрок садится: бусик встаёт на его место, сам игрок скрыт.
      const p = Math.min(1, phase.t / phase.total);
      this.bus.position.x = player.position.x;
      this.bus.position.z = -2.8 + p * 2.8;
      s.hidePlayer = p > 0.5;
      if (phase.t >= phase.total) {
        phase.name = 'ride';
        phase.t = 0;
        phase.total = sec(5);
      }
      return;
    }
    if (phase.name === 'ride') {
      s.hidePlayer = true;
      s.speedMul = 2;
      s.goldAnyLane = true;
      this.bus.position.x = player.position.x;
      this.bus.position.z = 0;
      if (phase.t >= phase.total) {
        phase.name = 'drop';
        phase.t = 0;
        phase.total = 25;
        this.dropPosition = player.position.x;
        // Скорость возвращается к обычной: убираем препятствия, которые стали бы непроходимыми.
        g.obstacles.revalidate(g.normalSpeed());
        if (phase.gold) {
          g.obstacles.clearBlockers();
          g.obstacles.spawnGoldRows(15);
        }
      }
      return;
    }
    // drop: игрок выходит, бусик уезжает вперёд.
    const p = Math.min(1, phase.t / phase.total);
    s.hidePlayer = false;
    this.bus.position.z = -p * 40;
    this.bus.position.x = this.dropPosition + p * 1.2;
    if (phase.t >= phase.total) {
      const gold = phase.gold;
      this.removeBus();
      this.phase = null;
      // Отсчёт иммунитета (или периода без препятствий) начинается после высадки.
      if (gold) {
        g.obstacles.clearBlockers();
        this.timers.suppress = sec(3);
      } else {
        this.timers.immune = sec(2);
      }
    }
  }

  tickMagnet(phase, s) {
    s.magnet = true;
    s.glow = true;
    s.extraGold = phase.name === 'magnetPlus';
    if (phase.t >= phase.total) this.phase = null;
  }

  /** Позы поверх обычной анимации (руки поднимает, когда ест, и в прыжке). */
  applyPose(player) {
    const phase = this.phase;
    if (!phase) return;
    if (phase.name === 'magnet' || phase.name === 'magnetPlus') {
      const eat = Math.min(1, phase.t / 15) * (phase.t < 40 ? 1 : Math.max(0, 1 - (phase.t - 40) / 15));
      player.armR.rotation.x = -2.4 * eat + player.armR.rotation.x * (1 - eat);
    } else if (phase.name === 'rise' || phase.name === 'hold' || phase.name === 'fall') {
      player.armL.rotation.x = -2.6;
      player.armR.rotation.x = -2.6;
      player.legL.rotation.x = -0.4;
      player.legR.rotation.x = 0.4;
    }
  }

  /** Для кнопки: доля готовности 0..1, секунды до готовности и признак активности. */
  uiState() {
    const total = Math.max(1, this.cooldownTotal);
    return {
      has: this.hasAbility,
      ready: this.isReady,
      active: this.isActive,
      fill: this.cooldownLeft > 0 ? 1 - this.cooldownLeft / total : 1,
      seconds: Math.ceil(this.cooldownLeft / FPS),
      name: this.def?.name || '',
    };
  }
}

export const ABILITY_KEY = 'KeyH';
