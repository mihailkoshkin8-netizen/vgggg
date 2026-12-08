import { API } from '../net/api.js';
import { bus } from '../core/bus.js';
import { activeEvents } from '../core/state.js';
import { notify } from '../ui/notifications.js';

/**
 * Режим «Босс»: добегаешь до 2000 м, тебя телепортирует на арену, где за тобой гоняется Тимофей.
 * Управление на арене только джойстиком (на ПК стрелки или WASD). На арене появляется один золотой
 * слиток; подобрал его, и открывается мини-игра: тапни, когда полоска в нужной зоне. Чем точнее тап,
 * тем больше урона. Во время мини-игры босс стоит на месте.
 * Модуль подключается к классу Game через installBoss(Game), файл game.js менять не нужно.
 */

export const BOSS_DISTANCE = 2000;
const MODE_KEY = 'golda.mode';

export function getMode() {
  try { return localStorage.getItem(MODE_KEY) === 'boss' ? 'boss' : 'run'; } catch { return 'run'; }
}
export function setMode(mode) {
  try { localStorage.setItem(MODE_KEY, mode === 'boss' ? 'boss' : 'run'); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- баланс (меняй здесь)
const ARENA_X = 1000; // арена построена далеко от дороги и не пересекается с ней
const ARENA_R = 11; // радиус арены
const PLAYER_SPEED = 0.17; // скорость игрока (единиц за кадр при 60 fps)
const BOSS_HP = 100;
const BOSS_BASE_SPEED = 0.105; // скорость босса в начале
const BOSS_MAX_SPEED = 0.138; // скорость босса на последних процентах здоровья
const DASH_MUL = 1.7; // во сколько раз рывок быстрее обычного шага
const DASH_CAP = PLAYER_SPEED * 1.15; // рывок не быстрее игрока больше чем на 15%
const DASH_RAMP = 12; // кадров на разгон рывка (плавное ускорение)
const BOSS_SCALE = 1.5;
const CATCH_DIST = 1.25; // босс догнал игрока
const PICKUP_DIST = 1.3; // слиток подобран
const DAMAGE = { perfect: 26, great: 16, good: 10, bad: 4 };
const ZONES = [
  { id: 'perfect', max: 0.04, label: 'ИДЕАЛЬНО!' },
  { id: 'great', max: 0.10, label: 'ОТЛИЧНО!' },
  { id: 'good', max: 0.19, label: 'ХОРОШО' },
  { id: 'bad', max: 1, label: 'МИМО' },
];
const MARKER_BASE = 0.95; // скорость полоски (длин дорожки в секунду)
const MARKER_STEP = 0.07; // ускорение после каждого удара
const MARKER_MAX = 1.9;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (p) => p * p * (3 - 2 * p);

function turnToward(cur, target, fraction) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, fraction);
}

function disposeTree(root) {
  root.traverse((object) => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material?.dispose?.();
  });
}

// ---------------------------------------------------------------- модель Тимофея (простая, из кубов)
function buildTimofey(T) {
  const group = new T.Group();
  const mat = (color) => new T.MeshLambertMaterial({ color });
  const white = mat(0xf2efe4);
  const brown = mat(0x3b2a1d);
  const orange = mat(0xc98a2b);
  const black = mat(0x16181c);
  const pouch = mat(0x262a31);
  const skin = mat(0xdeb090);
  const hairMat = mat(0x241a14);
  const pants = mat(0x20242b);
  const shoe = mat(0x0f0f10);
  const eyeMat = mat(0x111111);
  const mouthMat = mat(0x6a2a2a);

  const box = (w, h, d, material, x, y, z, parent = group) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // футболка поло в полоску
  box(0.78, 0.98, 0.4, white, 0, 1.45, 0);
  for (let i = 0; i < 6; i++) box(0.8, 0.06, 0.42, i % 2 ? orange : brown, 0, 1.05 + i * 0.16, 0);
  box(0.52, 0.1, 0.42, white, 0, 1.98, 0);
  // чёрный бронежилет (простые плиты и карманы)
  box(0.72, 0.78, 0.14, black, 0, 1.42, 0.28);
  box(0.72, 0.78, 0.14, black, 0, 1.42, -0.28);
  box(0.16, 0.34, 0.5, black, -0.26, 1.9, 0);
  box(0.16, 0.34, 0.5, black, 0.26, 1.9, 0);
  box(0.82, 0.12, 0.5, black, 0, 1.0, 0);
  for (const x of [-0.26, 0, 0.26]) box(0.2, 0.24, 0.1, pouch, x, 1.1, 0.4);
  box(0.3, 0.2, 0.08, pouch, 0, 1.62, 0.37);

  // голова: тёмные кудрявые волосы
  const head = new T.Mesh(new T.SphereGeometry(0.3, 16, 16), skin);
  head.position.y = 2.22;
  group.add(head);
  const cap = new T.Mesh(new T.SphereGeometry(0.33, 16, 16, 0, Math.PI * 2, 0, Math.PI / 2.1), hairMat);
  cap.position.y = 2.27;
  group.add(cap);
  for (let i = 0; i < 18; i++) {
    const theta = 0.15 + (i % 3) * 0.32 + (i % 2) * 0.1;
    const phi = i * 2.4;
    const curl = new T.Mesh(new T.SphereGeometry(0.1, 8, 8), hairMat);
    curl.position.set(
      0.31 * Math.sin(theta) * Math.cos(phi),
      2.24 + 0.31 * Math.cos(theta),
      0.31 * Math.sin(theta) * Math.sin(phi),
    );
    group.add(curl);
  }
  const eyeGeo = new T.SphereGeometry(0.04, 8, 8);
  for (const side of [-1, 1]) {
    const eye = new T.Mesh(eyeGeo, eyeMat);
    eye.position.set(side * 0.1, 2.25, 0.27);
    group.add(eye);
    const brow = box(0.14, 0.03, 0.04, eyeMat, side * 0.1, 2.33, 0.29);
    brow.rotation.z = -side * 0.35; // сердитые брови
  }
  box(0.12, 0.025, 0.03, mouthMat, 0, 2.1, 0.29);

  const makeArm = (side) => {
    const arm = new T.Group();
    box(0.24, 0.34, 0.24, white, 0, -0.17, 0, arm);
    box(0.25, 0.05, 0.25, orange, 0, -0.12, 0, arm);
    box(0.17, 0.4, 0.17, skin, 0, -0.52, 0, arm);
    const hand = new T.Mesh(new T.SphereGeometry(0.12, 8, 8), skin);
    hand.position.y = -0.78;
    arm.add(hand);
    arm.position.set(side * 0.52, 1.85, 0);
    group.add(arm);
    return arm;
  };
  const makeLeg = (side) => {
    const leg = new T.Group();
    box(0.26, 0.9, 0.26, pants, 0, -0.45, 0, leg);
    box(0.3, 0.16, 0.46, shoe, 0, -0.95, 0.08, leg);
    leg.position.set(side * 0.2, 0.95, 0);
    group.add(leg);
    return leg;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  const mats = new Set();
  group.traverse((object) => { if (object.isMesh) mats.add(object.material); });
  return { group, armL, armR, legL, legR, mats: Array.from(mats) };
}

function makeGoldBar(T) {
  const group = new T.Group();
  const bar = new T.Mesh(
    new T.BoxGeometry(0.9, 0.38, 0.5),
    new T.MeshLambertMaterial({ color: 0xffd700, emissive: 0x886600 }),
  );
  bar.position.y = 0.35;
  group.add(bar);
  const top = new T.Mesh(
    new T.BoxGeometry(0.7, 0.12, 0.34),
    new T.MeshLambertMaterial({ color: 0xffec8a, emissive: 0x997700 }),
  );
  top.position.y = 0.6;
  group.add(top);
  return group;
}

// ---------------------------------------------------------------- бой
export class BossFight {
  constructor(game) {
    this.g = game;
    this.T = game.T;
    this.active = false;
    this.stopped = false;
    this.phase = 'intro';
    this.t = 0;
    this.hp = BOSS_HP;
    this.hits = 0;
    this.p = { x: 0, z: 7 };
    this.b = { x: 0, z: 0 };
    this.pv = { x: 0, z: 0 };
    this.yaw = Math.PI;
    this.bossYaw = 0;
    this.runPhase = 0;
    this.bossPhase = 0;
    this.moving = 0;
    this.bossMoving = 0;
    this.bossState = 'chase';
    this.bossT = 0;
    this.dashDir = { x: 0, z: 1 };
    this.dashCd = 190;
    this.dashAge = 0;
    this.grace = 0;
    this.bossScale = 0.01;
    this.flash = 0;
    this.dyingT = 0;
    this.bar = null;
    this.flying = null;
    this.mini = null;
    this.keys = new Set();
    this.joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    this.ui = {};
    this._onKeyDown = (event) => this.onKey(event, true);
    this._onKeyUp = (event) => this.onKey(event, false);
  }

  // ------------------------------------------------------------ запуск и остановка
  start() {
    const g = this.g;
    const T = this.T;
    const scene = g.scene;

    // Телепортация: способности и кумыс пропадают.
    g.abilities?.reset();
    if (g.abilities) g.abilities.cooldownLeft = 1e9;
    g.kumysActive = false;
    g.setGlow?.(false);
    g.obstacles?.reset();
    g.isJumping = false;
    g.isSliding = false;
    g.vy = 0;

    this.saved = {
      bg: scene.background.clone(),
      fog: scene.fog.color.clone(),
      near: scene.fog.near,
      far: scene.fog.far,
    };
    scene.background.setHex(0x1b1522);
    scene.fog.color.setHex(0x1b1522);
    scene.fog.near = 110;
    scene.fog.far = 240;

    const arena = new T.Group();
    arena.position.set(ARENA_X, 0, 0);
    scene.add(arena);
    this.arena = arena;

    const floor = new T.Mesh(new T.CircleGeometry(ARENA_R + 0.8, 56), new T.MeshLambertMaterial({ color: 0x3a3342 }));
    floor.rotation.x = -Math.PI / 2;
    arena.add(floor);
    const ring = new T.Mesh(
      new T.RingGeometry(ARENA_R - 0.25, ARENA_R + 0.05, 64),
      new T.MeshBasicMaterial({ color: 0xffc020, side: T.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    arena.add(ring);
    const inner = new T.Mesh(
      new T.RingGeometry(3, 3.15, 48),
      new T.MeshBasicMaterial({ color: 0x6d5a8a, side: T.DoubleSide }),
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.02;
    arena.add(inner);
    const wallA = new T.MeshLambertMaterial({ color: 0x6b5b45 });
    const wallB = new T.MeshLambertMaterial({ color: 0x8a7550 });
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const wall = new T.Mesh(new T.BoxGeometry(1.9, 1, 0.5), i % 2 ? wallA : wallB);
      wall.position.set(Math.cos(a) * (ARENA_R + 0.9), 0.5, Math.sin(a) * (ARENA_R + 0.9));
      wall.rotation.y = -a - Math.PI / 2;
      arena.add(wall);
    }
    const light = new T.PointLight(0xffe2b0, 0.9, 70);
    light.position.set(ARENA_X, 16, 2);
    scene.add(light);
    this.light = light;

    const boss = buildTimofey(T);
    boss.group.scale.setScalar(this.bossScale);
    arena.add(boss.group);
    this.boss = boss;

    // Игрок стоит на арене простой моделью без способностей.
    const pg = g.player.group;
    pg.visible = true;
    pg.rotation.set(0, this.yaw, 0);
    for (const part of [g.player.legL, g.player.legR, g.player.armL, g.player.armR]) part.rotation.set(0, 0, 0);

    this.buildUi();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    document.body.classList.add('fx-boss');
    this.active = true;
    this.syncModels();
    this.updateCamera();
    API.bossStart?.().catch((error) => console.warn('[boss] start:', error?.message || error));
  }

  stop() {
    this.stopped = true;
    this.active = false;
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.teardownUi();
    document.body.classList.remove('fx-boss');
    const scene = this.g.scene;
    if (this.arena) {
      scene.remove(this.arena);
      disposeTree(this.arena);
      this.arena = null;
    }
    if (this.light) {
      scene.remove(this.light);
      this.light = null;
    }
    if (this.saved) {
      scene.background.copy(this.saved.bg);
      scene.fog.color.copy(this.saved.fog);
      scene.fog.near = this.saved.near;
      scene.fog.far = this.saved.far;
      this.saved = null;
    }
  }

  // ------------------------------------------------------------ интерфейс
  buildUi() {
    const root = document.getElementById('app') || document.body;
    const wrap = document.createElement('div');
    wrap.id = 'fxBossUi';
    wrap.innerHTML = `
      <div id="fxBossFlash"></div>
      <div id="fxJoyZone"><div class="fx-joy-base"><div class="fx-joy-knob"></div></div></div>
      <div id="fxBossHud">
        <div class="fx-bh-name">ТИМОФЕЙ</div>
        <div class="fx-bh-bar"><div class="fx-bh-fill"></div><span class="fx-bh-txt">${BOSS_HP}</span></div>
        <div class="fx-bh-dmg"></div>
      </div>
      <div id="fxBossBanner">ТИМОФЕЙ</div>`;
    root.appendChild(wrap);
    this.ui.wrap = wrap;
    this.ui.fill = wrap.querySelector('.fx-bh-fill');
    this.ui.txt = wrap.querySelector('.fx-bh-txt');
    this.ui.dmg = wrap.querySelector('.fx-bh-dmg');
    this.ui.banner = wrap.querySelector('#fxBossBanner');

    const zone = wrap.querySelector('#fxJoyZone');
    const base = wrap.querySelector('.fx-joy-base');
    const knob = wrap.querySelector('.fx-joy-knob');
    const RADIUS = 56;
    zone.addEventListener('pointerdown', (event) => {
      if (this.joy.id !== null) return;
      this.joy.id = event.pointerId;
      this.joy.ox = event.clientX;
      this.joy.oy = event.clientY;
      base.style.left = `${event.clientX}px`;
      base.style.top = `${event.clientY}px`;
      base.classList.add('on');
      knob.style.transform = 'translate(-50%, -50%)';
      try { zone.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      event.preventDefault();
    });
    zone.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.joy.id) return;
      let dx = event.clientX - this.joy.ox;
      let dy = event.clientY - this.joy.oy;
      const m = Math.hypot(dx, dy);
      if (m > RADIUS) { dx *= RADIUS / m; dy *= RADIUS / m; }
      this.joy.x = dx / RADIUS;
      this.joy.y = dy / RADIUS;
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    });
    const end = (event) => {
      if (event.pointerId !== this.joy.id) return;
      this.joy.id = null;
      this.joy.x = 0;
      this.joy.y = 0;
      base.classList.remove('on');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  teardownUi() {
    this.hideMini();
    this.ui.wrap?.remove();
    this.ui = {};
  }

  setHp() {
    const pct = clamp(this.hp / BOSS_HP, 0, 1) * 100;
    if (this.ui.fill) this.ui.fill.style.width = `${pct}%`;
    if (this.ui.txt) this.ui.txt.textContent = String(Math.max(0, Math.ceil(this.hp)));
  }

  showDamage(text, cls) {
    const node = this.ui.dmg;
    if (!node) return;
    node.textContent = text;
    node.className = `fx-bh-dmg ${cls}`;
    // перезапуск анимации
    void node.offsetWidth;
    node.classList.add('pop');
  }

  // ------------------------------------------------------------ ввод
  onKey(event, down) {
    const map = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd' };
    const key = map[event.code];
    if (key) {
      if (down) this.keys.add(key); else this.keys.delete(key);
      return;
    }
    if (down && (event.code === 'Space' || event.code === 'Enter') && this.phase === 'mini') {
      event.preventDefault();
      this.tap();
    }
  }

  getInput() {
    let x = this.joy.x;
    let z = this.joy.y;
    if (this.keys.has('l')) x -= 1;
    if (this.keys.has('r')) x += 1;
    if (this.keys.has('u')) z -= 1;
    if (this.keys.has('d')) z += 1;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    return { x, z, m: Math.min(1, m) };
  }

  // ------------------------------------------------------------ камера: сверху, с запасом по ширине экрана
  updateCamera() {
    const cam = this.g.camera;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const tanV = Math.tan((cam.fov * Math.PI) / 360) || 0.7;
    const need = ARENA_R + 2.2;
    const byWidth = need / (tanV * Math.min(aspect, 1.6));
    const d = Math.max(22, byWidth);
    cam.position.set(ARENA_X, d * 0.94, d * 0.34);
    cam.lookAt(ARENA_X, 0, 0);
  }

  // ------------------------------------------------------------ главный шаг
  update(dt) {
    if (!this.active) return;
    this.t += dt;
    this.updateCamera();
    if (this.bar) {
      this.bar.mesh.rotation.y += 0.05 * dt;
      this.bar.mesh.position.y = 0.15 + Math.sin(this.t * 0.1) * 0.12;
    }
    if (this.flash > 0) {
      this.flash -= dt;
      if (this.flash <= 0) this.tint(0);
    }
    switch (this.phase) {
      case 'intro': this.tickIntro(dt); break;
      case 'fight': this.tickFight(dt); break;
      case 'mini': this.tickMini(dt); break;
      case 'throw': this.tickThrow(dt); break;
      case 'dying': this.tickDying(dt); break;
      default: break;
    }
    if (this.active) this.syncModels();
  }

  movePlayer(dt) {
    const input = this.getInput();
    this.pv.x = input.x * PLAYER_SPEED;
    this.pv.z = input.z * PLAYER_SPEED;
    this.p.x += this.pv.x * dt;
    this.p.z += this.pv.z * dt;
    const r = Math.hypot(this.p.x, this.p.z);
    const lim = ARENA_R - 0.7;
    if (r > lim) { this.p.x *= lim / r; this.p.z *= lim / r; }
    if (input.m > 0.08) {
      this.yaw = turnToward(this.yaw, Math.atan2(input.x, input.z), 0.35 * dt);
      this.runPhase += dt * 0.35 * (0.6 + input.m);
      this.moving = input.m;
    } else {
      this.moving = 0;
    }
  }

  tickIntro(dt) {
    this.movePlayer(dt);
    this.bossScale = BOSS_SCALE * ease(clamp(this.t / 40, 0, 1));
    if (this.t > 105) {
      this.phase = 'fight';
      this.ui.banner?.classList.add('gone');
      this.spawnBar();
    }
  }

  tickFight(dt) {
    this.movePlayer(dt);
    this.moveBoss(dt);
    if (this.checkCatch()) return;
    if (this.bar && Math.hypot(this.p.x - this.bar.x, this.p.z - this.bar.z) < PICKUP_DIST) this.startMini();
  }

  moveBoss(dt) {
    const b = this.b;
    const p = this.p;
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const dist = Math.hypot(dx, dz) || 1e-6;
    const hpFrac = clamp(this.hp / BOSS_HP, 0, 1);
    let speed = BOSS_BASE_SPEED + (BOSS_MAX_SPEED - BOSS_BASE_SPEED) * (1 - hpFrac);
    if (this.grace > 0) { this.grace -= dt; speed *= 0.55; }

    if (this.bossState === 'chase') {
      // Целится чуть вперёд игрока, поэтому просто бегать по прямой нельзя.
      const lead = Math.min(dist * 6, 24);
      let ax = p.x + this.pv.x * lead - b.x;
      let az = p.z + this.pv.z * lead - b.z;
      const al = Math.hypot(ax, az) || 1e-6;
      ax /= al;
      az /= al;
      b.x += ax * speed * dt;
      b.z += az * speed * dt;
      this.bossYaw = turnToward(this.bossYaw, Math.atan2(ax, az), 0.25 * dt);
      this.bossMoving = 1;
      this.dashCd -= dt;
      if (this.dashCd <= 0 && dist > 3.5 && this.grace <= 0) {
        this.bossState = 'windup';
        this.bossT = 46;
      }
    } else if (this.bossState === 'windup') {
      // Замах: босс краснеет и замирает, потом рывок по прямой.
      this.bossMoving = 0;
      this.bossYaw = turnToward(this.bossYaw, Math.atan2(dx, dz), 0.3 * dt);
      this.bossT -= dt;
      this.tint(0.5 + 0.5 * Math.sin(this.t * 0.8));
      if (this.bossT <= 0) {
        this.dashDir = { x: dx / dist, z: dz / dist };
        this.bossState = 'dash';
        this.bossT = 26;
        this.dashAge = 0;
      }
    } else if (this.bossState === 'dash') {
      // Рывок разгоняется плавно и не быстрее игрока больше чем на 15%.
      this.dashAge += dt;
      const ramp = ease(clamp(this.dashAge / DASH_RAMP, 0, 1));
      const dashSpeed = speed + (Math.min(speed * DASH_MUL, DASH_CAP) - speed) * ramp;
      b.x += this.dashDir.x * dashSpeed * dt;
      b.z += this.dashDir.z * dashSpeed * dt;
      this.bossYaw = Math.atan2(this.dashDir.x, this.dashDir.z);
      this.bossMoving = 1.8;
      this.bossT -= dt;
      if (this.bossT <= 0) {
        this.bossState = 'recover';
        this.bossT = 30;
        this.tint(0);
      }
    } else {
      this.bossMoving = 0;
      this.bossT -= dt;
      if (this.bossT <= 0) {
        this.bossState = 'chase';
        this.dashCd = 260 - 110 * (1 - hpFrac) + Math.random() * 60;
      }
    }
    const r = Math.hypot(b.x, b.z);
    const lim = ARENA_R - 1.1;
    if (r > lim) { b.x *= lim / r; b.z *= lim / r; }
  }

  checkCatch() {
    const d = Math.hypot(this.p.x - this.b.x, this.p.z - this.b.z);
    if (d < CATCH_DIST + (this.bossState === 'dash' ? 0.2 : 0)) {
      this.lose();
      return true;
    }
    return false;
  }

  tint(v) {
    for (const material of this.boss?.mats || []) {
      material.emissive?.setRGB(v * 0.75, v * 0.08, v * 0.08);
    }
  }

  // ------------------------------------------------------------ слиток
  spawnBar() {
    const T = this.T;
    let x = 0;
    let z = 0;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (ARENA_R - 2.3);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      if (Math.hypot(x - this.p.x, z - this.p.z) > 5 && Math.hypot(x - this.b.x, z - this.b.z) > 4.5) break;
    }
    const mesh = makeGoldBar(T);
    const beam = new T.Mesh(
      new T.CylinderGeometry(0.55, 0.55, 3.2, 12, 1, true),
      new T.MeshBasicMaterial({ color: 0xffd54a, transparent: true, opacity: 0.2, side: T.DoubleSide, depthWrite: false }),
    );
    beam.position.y = 1.6;
    const holder = new T.Group();
    holder.position.set(x, 0, z);
    holder.add(mesh, beam);
    this.arena.add(holder);
    this.bar = { x, z, mesh, holder };
  }

  removeBar() {
    if (!this.bar) return;
    this.arena.remove(this.bar.holder);
    disposeTree(this.bar.holder);
    this.bar = null;
  }

  // ------------------------------------------------------------ мини-игра
  startMini() {
    this.removeBar();
    this.phase = 'mini';
    const speed = Math.min(MARKER_MAX, MARKER_BASE + MARKER_STEP * this.hits);
    this.mini = { m: Math.random() < 0.5 ? 0 : 1, dir: 1, speed, done: false, wait: 0, readyAt: this.t + 15 };
    this.mini.dir = this.mini.m === 0 ? 1 : -1;
    this.tint(0);
    this.bossMoving = 0;
    this.moving = 0;
    this.pv.x = 0;
    this.pv.z = 0;

    const root = document.getElementById('app') || document.body;
    const node = document.createElement('div');
    node.id = 'fxMini';
    node.innerHTML = `
      <div class="fx-mini-card">
        <div class="fx-mini-title">ТАПНИ, КОГДА ПОЛОСКА В ЗЕЛЁНОЙ ЗОНЕ!</div>
        <div class="fx-track">
          <i class="z-bad"></i><i class="z-good"></i><i class="z-great"></i><i class="z-perfect"></i>
          <b class="fx-marker"></b>
        </div>
        <div class="fx-mini-res">&nbsp;</div>
      </div>`;
    root.appendChild(node);
    node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.tap();
    });
    this.ui.mini = node;
    this.ui.marker = node.querySelector('.fx-marker');
    this.ui.res = node.querySelector('.fx-mini-res');
    this.placeMarker();
  }

  hideMini() {
    this.ui?.mini?.remove();
    if (this.ui) { this.ui.mini = null; this.ui.marker = null; this.ui.res = null; }
  }

  placeMarker() {
    if (this.ui.marker && this.mini) this.ui.marker.style.left = `${this.mini.m * 100}%`;
  }

  tickMini(dt) {
    const mini = this.mini;
    if (!mini) return;
    if (mini.done) {
      mini.wait -= dt;
      if (mini.wait <= 0) this.startThrow();
      return;
    }
    mini.m += mini.dir * mini.speed * (dt / 60);
    if (mini.m >= 1) { mini.m = 1; mini.dir = -1; }
    if (mini.m <= 0) { mini.m = 0; mini.dir = 1; }
    this.placeMarker();
  }

  tap() {
    const mini = this.mini;
    if (this.phase !== 'mini' || !mini || mini.done || this.t < mini.readyAt) return;
    mini.done = true;
    mini.wait = 32;
    const offset = Math.abs(mini.m - 0.5);
    const zone = ZONES.find((z) => offset < z.max) || ZONES[ZONES.length - 1];
    mini.zone = zone;
    mini.damage = DAMAGE[zone.id];
    if (this.ui.res) {
      this.ui.res.textContent = `${zone.label}  −${mini.damage}`;
      this.ui.res.className = `fx-mini-res ${zone.id}`;
    }
    try { navigator.vibrate?.(zone.id === 'perfect' ? [12, 40, 12] : 14); } catch { /* ignore */ }
  }

  // ------------------------------------------------------------ бросок слитка
  startThrow() {
    const T = this.T;
    const damage = this.mini?.damage || 0;
    const zone = this.mini?.zone?.id || 'bad';
    this.hideMini();
    this.phase = 'throw';
    this.yaw = Math.atan2(this.b.x - this.p.x, this.b.z - this.p.z);
    const mesh = makeGoldBar(T);
    this.arena.add(mesh);
    this.flying = { mesh, t: 0, dur: 26, damage, zone, u: 0, from: { x: this.p.x, z: this.p.z } };
  }

  tickThrow(dt) {
    const f = this.flying;
    if (!f) return;
    f.t += dt;
    f.u = Math.min(1, f.t / f.dur);
    const u = f.u;
    const x = f.from.x + (this.b.x - f.from.x) * u;
    const z = f.from.z + (this.b.z - f.from.z) * u;
    f.mesh.position.set(x, 1.1 + 3.2 * Math.sin(Math.PI * u) + 0.8 * u, z);
    f.mesh.rotation.y += 0.4 * dt;
    f.mesh.rotation.x += 0.25 * dt;
    if (u >= 1) this.impact();
  }

  impact() {
    const f = this.flying;
    this.flying = null;
    if (f) {
      this.arena.remove(f.mesh);
      disposeTree(f.mesh);
    }
    const damage = f?.damage || 0;
    this.hp = Math.max(0, this.hp - damage);
    this.hits += 1;
    this.setHp();
    this.showDamage(`−${damage}`, f?.zone || 'bad');
    // красная вспышка и небольшой отскок босса от игрока
    this.flash = 14;
    this.tint(1);
    const dx = this.b.x - this.p.x;
    const dz = this.b.z - this.p.z;
    const d = Math.hypot(dx, dz) || 1;
    this.b.x += (dx / d) * 0.8;
    this.b.z += (dz / d) * 0.8;
    const r = Math.hypot(this.b.x, this.b.z);
    const lim = ARENA_R - 1.1;
    if (r > lim) { this.b.x *= lim / r; this.b.z *= lim / r; }

    if (this.hp <= 0) {
      this.phase = 'dying';
      this.dyingT = 0;
      this.bossMoving = 0;
      return;
    }
    this.phase = 'fight';
    this.bossState = 'chase';
    this.dashCd = 150;
    this.grace = 50;
    this.spawnBar();
  }

  tickDying(dt) {
    this.dyingT += dt;
    if (this.dyingT > 75) this.win();
  }

  // ------------------------------------------------------------ итог
  lose() {
    if (!this.active) return;
    this.active = false;
    this.teardownUi();
    document.body.classList.remove('fx-boss');
    this.g.endRun();
    bus.emit('boss:over', { win: false });
  }

  async win() {
    if (!this.active) return;
    this.active = false;
    const g = this.g;
    g.mode = 'over';
    this.ui.banner && (this.ui.banner.textContent = 'ТИМОФЕЙ ПОБЕЖДЁН');
    this.ui.banner?.classList.remove('gone');
    this.ui.banner?.classList.add('win');
    let kills = null;
    try {
      const result = await API.bossWin();
      kills = Number(result?.kills);
    } catch (error) {
      notify(`Победа не засчитана: ${error?.message || 'ошибка сервера'}`, 'error', 7000);
    }
    if (this.stopped) return;
    if (Number.isFinite(kills)) bus.emit('boss:kills', kills);
    await new Promise((resolve) => setTimeout(resolve, 900));
    if (this.stopped) return;
    this.teardownUi();
    document.body.classList.remove('fx-boss');
    g.onEnd?.({ score: Math.floor(g.score), gold: g.runGold });
    bus.emit('boss:over', { win: true });
  }

  // ------------------------------------------------------------ модели
  idleAnim() {
    const pl = this.g.player;
    pl.legL.rotation.x = 0;
    pl.legR.rotation.x = 0;
    pl.armL.rotation.x = 0;
    pl.armR.rotation.x = 0;
  }

  syncModels() {
    const g = this.g;
    const pl = g.player;
    const pg = pl.group;

    // игрок
    pg.position.set(ARENA_X + this.p.x, 0, this.p.z);
    pg.rotation.set(0, this.yaw, 0);
    if (this.phase === 'throw' && this.flying) {
      const u = this.flying.u;
      pl.armR.rotation.x = u < 0.4 ? -2.8 * (u / 0.4) : -2.8 + 3 * ((u - 0.4) / 0.6);
      pl.armL.rotation.x = 0;
      pl.legL.rotation.x = 0;
      pl.legR.rotation.x = 0;
    } else if (this.moving > 0) {
      const swing = Math.sin(this.runPhase) * 0.8;
      pl.legL.rotation.x = swing;
      pl.legR.rotation.x = -swing;
      pl.armL.rotation.x = -swing;
      pl.armR.rotation.x = swing;
      pg.position.y = Math.abs(Math.sin(this.runPhase)) * 0.05;
    } else {
      this.idleAnim();
    }

    // босс
    const boss = this.boss;
    if (!boss) return;
    const bg = boss.group;
    bg.scale.setScalar(this.bossScale);
    bg.position.set(this.b.x, 0, this.b.z);
    bg.rotation.set(0, this.bossYaw, 0);
    if (this.phase === 'dying') {
      const k = clamp(this.dyingT / 45, 0, 1);
      bg.rotation.x = -1.45 * ease(k);
      bg.position.y = -0.6 * k;
      boss.armL.rotation.x = -1.2;
      boss.armR.rotation.x = -1.2;
      return;
    }
    if (this.bossState === 'windup' && this.phase === 'fight') {
      boss.armL.rotation.x = -2.3 + Math.sin(this.t * 0.9) * 0.3;
      boss.armR.rotation.x = -2.3 - Math.sin(this.t * 0.9) * 0.3;
      boss.legL.rotation.x = 0;
      boss.legR.rotation.x = 0;
      return;
    }
    if (this.bossMoving > 0 && this.phase === 'fight') {
      this.bossPhase += 0.3 * this.bossMoving;
      const swing = Math.sin(this.bossPhase) * 0.75;
      boss.legL.rotation.x = swing;
      boss.legR.rotation.x = -swing;
      boss.armL.rotation.x = -swing;
      boss.armR.rotation.x = swing;
      bg.position.y = Math.abs(Math.sin(this.bossPhase)) * 0.08;
      if (this.bossState === 'dash') bg.rotation.x = 0.35;
    } else {
      boss.legL.rotation.x = 0;
      boss.legR.rotation.x = 0;
      boss.armL.rotation.x = 0;
      boss.armR.rotation.x = 0;
    }
  }
}

// ---------------------------------------------------------------- подключение к Game без правки game.js
/** Множитель метров от активного эвента «x2 метры» (kind: distance). */
function distanceMult() {
  let mult = 1;
  try {
    for (const event of activeEvents()) {
      if (event.kind === 'distance') mult = Math.max(mult, Number(event.mult) || 1);
    }
  } catch { /* ignore */ }
  return mult;
}

function startBoss(game) {
  game.boss = new BossFight(game);
  game.boss.start();
}

export function installBoss(Game) {
  const proto = Game.prototype;
  if (proto.__bossInstalled) return;
  proto.__bossInstalled = true;

  const origStart = proto.startRun;
  const origReset = proto.resetRun;
  const origTick = proto.tick;
  const origCan = proto.canControl;
  const origHalt = proto.halt;
  const origEnd = proto.endRun;

  proto.startRun = function startRun(...args) {
    this.bossMode = getMode() === 'boss';
    this.bonusScore = 0;
    bus.emit('game:start', { mode: this.bossMode ? 'boss' : 'run' });
    return origStart.apply(this, args);
  };

  proto.resetRun = function resetRun(...args) {
    if (this.boss) {
      this.boss.stop();
      this.boss = null;
    }
    this.bonusScore = 0;
    return origReset.apply(this, args);
  };

  proto.canControl = function canControl(...args) {
    if (this.boss && this.boss.active) return false;
    return origCan.apply(this, args);
  };

  proto.endRun = function endRun(...args) {
    // Метры от эвента «x2 метры» засчитываются в итоговый результат.
    if (this._inTick && this.mode === 'play' && this.bonusScore) {
      this.score += this.bonusScore;
      this.bonusScore = 0;
    }
    return origEnd.apply(this, args);
  };

  proto.tick = function tick(dt) {
    if (this.boss && this.boss.active) {
      this.abilityUi?.hide();
      if (this.mode === 'play') this.boss.update(dt);
      return;
    }
    // Эвент «x2 метры»: скорость обычная (по «чистому» счёту), а в счёт идёт больше.
    const mult = this.mode === 'play' ? distanceMult() : 1;
    const track = this.mode === 'play' && (mult > 1 || this.bonusScore > 0);
    let before = 0;
    if (track) {
      this.score -= this.bonusScore || 0;
      before = this.score;
    }
    this._inTick = true;
    try { origTick.call(this, dt); } finally { this._inTick = false; }
    if (track && this.mode === 'play') {
      const delta = this.score - before;
      if (delta > 0 && mult > 1) this.bonusScore = (this.bonusScore || 0) + delta * (mult - 1);
      this.score += this.bonusScore || 0;
      const shown = Math.floor(this.score);
      if (shown !== this.lastScore) {
        this.lastScore = shown;
        this.onScore?.(shown);
      }
    }
    if (this.bossMode && this.mode === 'play' && !this.intro && !this.boss && this.score >= BOSS_DISTANCE) {
      startBoss(this);
    }
  };

  proto.halt = function halt(...args) {
    if (this.boss) {
      this.boss.stop();
      this.boss = null;
    }
    return origHalt.apply(this, args);
  };
}
