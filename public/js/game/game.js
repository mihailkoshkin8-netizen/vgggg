import { CONFIG } from '../core/config.js';
import { eventModifiers, state } from '../core/state.js';
import { API } from '../net/api.js';
import { hooks } from '../core/hooks.js';
import { vibrate } from '../core/utils.js';
import { buildPlayer } from './player.js';
import { createWorld } from './world.js';
import { createObstacles } from './obstacles.js';
import { AbilityController, ABILITY_KEY } from './abilities.js';
import { createAbilityUi } from '../ui/ability.js';

const MODE = { MENU: 'menu', PLAY: 'play', PAUSE: 'pause', OVER: 'over', HALT: 'halt' };

// Вступление перед забегом (в кадрах при 60 fps): машет рукой лицом к камере, затем разворачивается и бежит вперёд.
const INTRO_WAVE_FRAMES = 70;
const INTRO_TURN_FRAMES = 28;
const WAVE_ARM_ANGLE = 2.55;

// Зоны столкновения: по умолчанию 0.9 по x и 1.1 по z, шар на две дорожки шире.
const HIT_DEFAULT = { x: 0.9, z: 1.1 };
const HIT_BALL = { x: 1.5, z: 1.8 };

let lossAudio = null;
function playLossSound() {
  try {
    if (!lossAudio) {
      lossAudio = new Audio('assets/goldaaa.mp3');
      lossAudio.preload = 'auto';
      lossAudio.volume = 0.65;
    }
    lossAudio.currentTime = 0;
    const promise = lossAudio.play();
    if (promise && typeof promise.catch === 'function') promise.catch(() => {});
  } catch { /* звук не критичен для игры */ }
}

export class Game {
  constructor({ skin = 'default' } = {}) {
    this.mode = MODE.MENU;
    this.skin = skin;
    this.ready = false;
    this.haltRequested = false;
    this.intro = null;
    this.abilities = null;
    this.abilityUi = null;

    this.onScore = null;
    this.onGold = null;
    this.onKumys = null;
    this.onEnd = null;
    this.onStart = null;
    this.onPauseRequest = null;

    this._boundKeydown = (event) => this.handleKeydown(event);
    this._boundTouchStart = (event) => this.handleTouchStart(event);
    this._boundTouchEnd = (event) => this.handleTouchEnd(event);
    this._boundResize = () => this.resize();
  }

  init(container) {
    const T = window.THREE;
    if (!T) throw new Error('THREE is not loaded');
    this.T = T;

    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 220);
    this.camera.position.set(0, 5, 9);
    this.camera.lookAt(0, 1.2, 0);

    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    container.appendChild(this.renderer.domElement);

    this.world = createWorld(this.scene);
    this.obstacles = createObstacles(this.scene, this.world);

    this.player = buildPlayer(this.skin);
    // Поворот по Y применяется первым, наклон при подкате остаётся «вперёд» относительно персонажа.
    this.player.group.rotation.order = 'YXZ';
    this.scene.add(this.player.group);

    // Способность скина: кнопка ⚡ на телефоне и клавиша H на ПК.
    this.abilities = new AbilityController(this);
    this.abilities.setSkin(this.skin);
    this.abilityUi = createAbilityUi({ onPress: () => this.abilities.activate() });

    this.clock = new T.Clock();
    this.menuPhase = 0;
    this.runPhase = 0;
    this.lastScore = -1;

    this.resetRun();
    this.enterMenu();

    window.addEventListener('keydown', this._boundKeydown, { passive: false });
    window.addEventListener('touchstart', this._boundTouchStart, { passive: true });
    window.addEventListener('touchend', this._boundTouchEnd, { passive: true });
    window.addEventListener('resize', this._boundResize);

    this.ready = true;
    this.startLoop();
    return this;
  }

  // ---------------------------------------------------------------- states
  enterMenu() {
    this.mode = MODE.MENU;
    this.resetRun();
    this.player.group.position.set(0, 0, 0);
    this.player.group.rotation.set(0, 0, 0);
    this.camera.position.set(2.5, 3.5, 6);
    this.camera.lookAt(0, 1.4, 0);
    this.world.setSnow(false);
  }

  startRun() {
    if (!this.ready) return;
    this.resetRun();
    this.mode = MODE.PLAY;
    this.clock.getDelta();
    this.camera.position.set(0, 5, 9);
    this.camera.lookAt(0, 1.2, 0);
    // Сначала вступление: персонаж лицом к камере машет рукой, потом разворачивается и бежит.
    this.intro = { t: 0 };
    this.beginServerRun();
    this.onStart?.();
  }

  /** Сообщает серверу о начале забега. Результат принимается только с этим runId. */
  beginServerRun() {
    state.runId = '';
    API.runStart()
      .then((result) => { state.runId = result?.runId || ''; })
      .catch((error) => console.warn('[run] start failed:', error?.message || error));
  }

  pause() {
    if (this.mode !== MODE.PLAY) return;
    this.mode = MODE.PAUSE;
  }

  resume() {
    if (this.mode !== MODE.PAUSE) return;
    this.mode = MODE.PLAY;
    this.clock.getDelta();
  }

  endRun() {
    if (this.mode !== MODE.PLAY) return;
    this.mode = MODE.OVER;
    playLossSound();
    this.onEnd?.({ score: Math.floor(this.score), gold: this.runGold });
  }

  halt() {
    this.haltRequested = true;
    this.mode = MODE.HALT;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.abilityUi?.hide();
  }

  startLoop() {
    const loop = () => {
      if (this.haltRequested) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(this.clock.getDelta() * 60, 2);
      this.tick(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resetRun() {
    this.obstacles?.reset();
    this.abilities?.reset();
    this.intro = null;
    this.laneIndex = 1;
    this.targetX = 0;
    this.speed = CONFIG.economy.baseSpeed;
    this.baseSpeed = CONFIG.economy.baseSpeed;
    this.score = 0;
    this.runGold = 0;
    this.lastScore = 0;
    this.vy = 0;
    this.isJumping = false;
    this.isSliding = false;
    this.slideTimer = 0;
    this.spawnTimer = 0;
    this.kumysReady = true;
    this.kumysActive = false;
    this.kumysCooldown = 0;
    this.kumysTimer = 0;
    if (this.player) {
      this.kumysGlowOn = true;
      this.setGlow(false);
    }
    this.kumysGlowOn = false;

    if (this.player) {
      this.player.group.visible = true;
      this.player.group.position.set(0, 0, 0);
      this.player.group.rotation.set(0, 0, 0);
      this.player.legL.rotation.set(0, 0, 0);
      this.player.legR.rotation.set(0, 0, 0);
      this.player.armL.rotation.set(0, 0, 0);
      this.player.armR.rotation.set(0, 0, 0);
    }
    if (this.world) this.world.setSnow(false);

    this.onScore?.(0);
    this.onGold?.(0);
    this.emitKumys();
  }

  setSkin(skinId) {
    if (!skinId || skinId === this.skin || !this.ready) {
      if (skinId) this.skin = skinId;
      return;
    }
    this.skin = skinId;
    const position = this.player.group.position.clone();
    const rotation = this.player.group.rotation.clone();
    this.scene.remove(this.player.group);
    this.player = buildPlayer(skinId);
    this.player.group.rotation.order = 'YXZ';
    this.player.group.position.copy(position);
    this.player.group.rotation.copy(rotation);
    this.scene.add(this.player.group);
    this.abilities?.setSkin(skinId);
  }

  // ---------------------------------------------------------------- loop
  tick(dt) {
    this.abilityUi?.update(this.abilities, this.mode, this.intro);
    if (this.mode === MODE.MENU) {
      this.tickMenu(dt);
      return;
    }
    if (this.mode !== MODE.PLAY) return;
    this.tickPlay(dt);
  }

  tickMenu(dt) {
    this.menuPhase += dt * 0.03;
    const { group, legL, legR, armL, armR } = this.player;
    group.position.set(0, 0, 0);
    group.rotation.y = Math.sin(this.menuPhase) * 0.35;
    group.rotation.x = 0;
    group.rotation.z = 0;
    group.position.y = Math.sin(this.menuPhase * 2) * 0.03;

    legL.rotation.x = Math.sin(this.menuPhase * 2) * 0.05;
    legR.rotation.x = -Math.sin(this.menuPhase * 2) * 0.05;
    armL.rotation.x = -Math.sin(this.menuPhase * 2) * 0.08;
    armR.rotation.x = Math.sin(this.menuPhase * 2) * 0.08;
    armL.rotation.z = 0;
    armR.rotation.z = 0;

    this.camera.position.x = Math.sin(this.menuPhase * 0.5) * 3;
    this.camera.position.z = 6 + Math.cos(this.menuPhase * 0.5) * 0.5;
    this.camera.lookAt(0, 1.4, 0);
  }

  /** Вступление: машет рукой лицом к камере, разворачивается и только потом начинается бег. */
  tickIntro(dt) {
    const intro = this.intro;
    intro.t += dt;
    const { group, legL, legR, armL, armR } = this.player;

    legL.rotation.x = 0;
    legR.rotation.x = 0;
    armL.rotation.x = 0;
    armR.rotation.x = 0;
    group.rotation.x = 0;
    group.rotation.z = 0;

    if (intro.t < INTRO_WAVE_FRAMES) {
      const lift = Math.min(1, intro.t / 12);
      const wave = Math.sin(intro.t * 0.45) * 0.35;
      group.rotation.y = Math.sin(intro.t * 0.05) * 0.12;
      armR.rotation.z = (WAVE_ARM_ANGLE + wave) * lift;
      group.position.y = Math.abs(Math.sin(intro.t * 0.45)) * 0.03;
      return;
    }

    if (intro.t < INTRO_WAVE_FRAMES + INTRO_TURN_FRAMES) {
      const p = (intro.t - INTRO_WAVE_FRAMES) / INTRO_TURN_FRAMES;
      const eased = p * p * (3 - 2 * p);
      group.rotation.y = Math.PI * eased;
      armR.rotation.z = WAVE_ARM_ANGLE * (1 - eased);
      group.position.y = 0;
      return;
    }

    // Вступление закончено: смотрит вперёд (от камеры), бег начинается.
    group.rotation.y = Math.PI;
    armR.rotation.z = 0;
    group.position.y = 0;
    this.intro = null;
    this.clock.getDelta();
  }

  tickPlay(dt) {
    if (this.intro) {
      this.tickIntro(dt);
      return;
    }

    const economy = CONFIG.economy;
    const modifiers = this.getModifiers();
    const snowy = modifiers.snow;
    if (this.world.isSnowy() !== snowy) this.world.setSnow(snowy);

    const ability = this.abilities.update(dt);
    this.baseSpeed = economy.baseSpeed + this.score * 0.0006;
    this.speed = Math.min(this.baseSpeed, economy.maxSpeed) * ability.speedMul;

    this.score += this.speed * dt * 0.3;
    const floorScore = Math.floor(this.score);
    if (floorScore !== this.lastScore) {
      this.lastScore = floorScore;
      this.onScore?.(floorScore);
    }

    // kumys timers
    if (this.kumysActive) {
      this.kumysTimer -= dt;
      if (this.kumysTimer <= 0) {
        this.kumysActive = false;
        this.setGlow(false);
        this.emitKumys();
      }
    }
    if (!this.kumysReady) {
      this.kumysCooldown -= dt;
      if (this.kumysCooldown <= 0) {
        this.kumysReady = true;
        this.emitKumys();
      } else {
        this.emitKumys();
      }
    }

    // horizontal movement (slower and slightly drifty on ice)
    const laneLerp = (snowy ? 0.10 : 0.18) * dt;
    this.player.group.position.x += (this.targetX - this.player.group.position.x) * laneLerp;

    // jump
    if (this.isJumping) {
      this.player.group.position.y += this.vy * dt;
      this.vy += economy.gravity * dt;
      if (this.player.group.position.y <= 0) {
        this.player.group.position.y = 0;
        this.vy = 0;
        this.isJumping = false;
      }
    }

    // slide / run animation
    if (this.isSliding) {
      this.slideTimer -= dt;
      const t = 1 - this.slideTimer / economy.slideDuration;
      const ease = Math.sin(t * Math.PI);
      this.player.group.rotation.x = ease * 1.05;
      this.player.group.position.y = -ease * 0.35;
      this.player.legL.rotation.x = ease * 1.2;
      this.player.legR.rotation.x = ease * 1.2;
      this.player.armL.rotation.x = -ease * 0.9;
      this.player.armR.rotation.x = -ease * 0.9;
      if (this.slideTimer <= 0) {
        this.isSliding = false;
        this.player.group.rotation.x = 0;
        this.player.group.position.y = 0;
        this.player.legL.rotation.x = 0;
        this.player.legR.rotation.x = 0;
        this.player.armL.rotation.x = 0;
        this.player.armR.rotation.x = 0;
      }
    } else if (this.isJumping) {
      this.player.legL.rotation.x = -0.8;
      this.player.legR.rotation.x = -0.8;
      this.player.armL.rotation.x = -1.5;
      this.player.armR.rotation.x = -1.5;
    } else {
      this.runPhase += dt * 0.35;
      const swing = Math.sin(this.runPhase) * 0.8;
      this.player.legL.rotation.x = swing;
      this.player.legR.rotation.x = -swing;
      this.player.armL.rotation.x = -swing;
      this.player.armR.rotation.x = swing;
      this.player.group.position.y = Math.abs(Math.sin(this.runPhase)) * 0.05;
      this.player.group.rotation.z = Math.sin(this.runPhase * 0.5) * 0.03 + (snowy ? Math.sin(this.runPhase * 0.2) * 0.05 : 0);
      this.player.group.rotation.x = 0;
    }

    // способность: позы, высота прыжка, видимость персонажа
    this.abilities.applyPose(this.player);
    if (ability.positionY !== null) this.player.group.position.y = ability.positionY;
    this.player.group.visible = !ability.hidePlayer;

    // spawning
    const spawnThreshold = Math.max(10, 45 - this.speed * 20);
    this.spawnTimer += dt;
    if (this.spawnTimer > spawnThreshold) {
      this.spawnTimer = 0;
      if (ability.suppressBlockers) {
        // Пока действует «чистая дорога», появляется только золото.
        if (Math.random() < 0.5) this.obstacles.spawnGold(undefined, -70);
      } else {
        this.obstacles.spawn(modifiers.luck, this.speed);
      }
      if (ability.extraGold && Math.random() < 0.4) this.obstacles.spawnGold(undefined, -70);
    }

    const pull = ability.magnet ? { x: this.player.group.position.x, range: 32 } : null;
    this.obstacles.update(dt, this.speed, pull);
    this.world.update(dt, this.speed);

    this.setGlow(Boolean(this.kumysActive || ability.glow));
    if (this.checkCollisions(modifiers, ability)) return;
  }

  /** Скорость без множителей способностей (нужна, когда способность заканчивается). */
  normalSpeed() {
    const economy = CONFIG.economy;
    return Math.min(economy.baseSpeed + this.score * 0.0006, economy.maxSpeed);
  }

  checkCollisions(modifiers, ability = { ghost: false, immune: false, absorb: false, goldAnyLane: false }) {
    const player = this.player.group;
    for (let i = this.obstacles.items.length - 1; i >= 0; i--) {
      const object = this.obstacles.items[i];
      const type = object.userData.type;

      const hit = type === 'bossBall' ? HIT_BALL : HIT_DEFAULT;
      const dz = Math.abs(object.position.z - player.position.z);
      const dx = Math.abs(object.position.x - player.position.x);
      const reachX = type === 'gold' && ability.goldAnyLane ? Infinity : hit.x;
      if (dz >= hit.z || dx >= reachX) continue;

      if (type === 'gold') {
        const value = 1;
        const gained = Math.max(1, Math.round(value * modifiers.gold));
        this.runGold += gained;
        this.onGold?.(this.runGold);
        this.obstacles.remove(object);
        vibrate(6);
        continue;
      }

      // Прыжок и бусик: препятствия не действуют, золото собирается.
      if (ability.ghost) continue;

      if (modifiers.immunity || this.kumysActive || ability.immune) {
        this.obstacles.remove(object);
        continue;
      }

      // Золотой таран: препятствие не убивает, а даёт +1 голды.
      if (ability.absorb) {
        const gained = Math.max(1, Math.round(1 * modifiers.gold));
        this.runGold += gained;
        this.onGold?.(this.runGold);
        this.obstacles.remove(object);
        vibrate(8);
        continue;
      }

      let dead = false;
      if (type === 'low') {
        dead = player.position.y < 0.8;
      } else if (type === 'high') {
        dead = !this.isSliding;
      } else if (type === 'tank') {
        dead = player.position.y <= 0.85;
      } else if (type === 'bus' || type === 'bossBall') {
        dead = true;
      } else if (type === 'drone') {
        dead = !this.isSliding;
      }

      if (dead) {
        this.endRun();
        return true;
      }
    }
    return false;
  }

  getModifiers() {
    const base = eventModifiers();
    const override = hooks.get('game.modifiers', null);
    return override ? { ...base, ...override(base) } : base;
  }

  // ---------------------------------------------------------------- input
  canControl() {
    return this.mode === MODE.PLAY && !this.intro;
  }

  moveLeft() {
    if (!this.canControl() || this.laneIndex <= 0) return;
    this.laneIndex -= 1;
    this.targetX = [-2, 0, 2][this.laneIndex];
    vibrate(8);
  }

  moveRight() {
    if (!this.canControl() || this.laneIndex >= 2) return;
    this.laneIndex += 1;
    this.targetX = [-2, 0, 2][this.laneIndex];
    vibrate(8);
  }

  jump() {
    if (!this.canControl() || this.abilities?.state.lockActions || this.isJumping || this.isSliding) return;
    this.vy = CONFIG.economy.jumpPower;
    this.isJumping = true;
    vibrate(10);
  }

  slide() {
    if (!this.canControl() || this.abilities?.state.lockActions || this.isJumping || this.isSliding) return;
    this.isSliding = true;
    this.slideTimer = CONFIG.economy.slideDuration;
    vibrate(10);
  }

  useKumys() {
    if (!this.canControl() || !this.kumysReady || this.kumysActive) return;
    this.kumysReady = false;
    this.kumysActive = true;
    this.kumysTimer = CONFIG.economy.kumysDuration;
    this.kumysCooldown = CONFIG.economy.kumysCooldown;
    this.setGlow(true);
    this.emitKumys();
    vibrate(20);
  }

  emitKumys() {
    const pct = this.kumysActive
      ? 100
      : this.kumysReady
        ? 100
        : Math.max(0, 100 - (this.kumysCooldown / CONFIG.economy.kumysCooldown) * 100);
    this.onKumys?.({
      ready: this.kumysReady,
      active: this.kumysActive,
      pct,
      status: this.kumysActive ? 'АКТИВЕН' : this.kumysReady ? 'готов' : 'перезарядка',
    });
  }

  setGlow(on) {
    if (on === this.kumysGlowOn) return;
    this.kumysGlowOn = on;
    this.player.group.traverse((object) => {
      if (!object.isMesh || !object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material.emissive) continue;
        if (on) {
          if (material.userData.__emissive === undefined) material.userData.__emissive = material.emissive.getHex();
          material.emissive.setHex(0x332200);
        } else if (material.userData.__emissive !== undefined) {
          material.emissive.setHex(material.userData.__emissive);
          delete material.userData.__emissive;
        }
      }
    });
  }

  handleKeydown(event) {
    if (event.code === 'Escape' && (this.mode === MODE.PLAY || this.mode === MODE.PAUSE)) {
      this.onPauseRequest?.();
      event.preventDefault();
      return;
    }
    if (this.mode === MODE.PLAY) {
      if (event.code === 'ArrowLeft' || event.code === 'KeyA') this.moveLeft();
      else if (event.code === 'ArrowRight' || event.code === 'KeyD') this.moveRight();
      else if (event.code === 'ArrowUp' || event.code === 'KeyW') this.jump();
      else if (event.code === 'ArrowDown' || event.code === 'KeyS') this.slide();
      else if (event.code === 'Space') this.useKumys();
      else if (event.code === ABILITY_KEY) this.abilities?.activate();
      else return;
      event.preventDefault();
    }
  }

  handleTouchStart(event) {
    if (this.mode !== MODE.PLAY) return;
    const touch = event.changedTouches[0];
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    this.touchStartTime = Date.now();
  }

  handleTouchEnd(event) {
    if (this.mode !== MODE.PLAY) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - (this.touchStartX || 0);
    const dy = touch.clientY - (this.touchStartY || 0);
    const dt = Date.now() - (this.touchStartTime || 0);

    const now = Date.now();
    if (Math.abs(dx) < 15 && Math.abs(dy) < 15 && dt < 250) {
      if (now - (this.lastTapTime || 0) < 300) {
        this.useKumys();
        this.lastTapTime = 0;
      } else {
        this.lastTapTime = now;
      }
      return;
    }

    if (Math.abs(dx) > Math.abs(dy)) {
      if (Math.abs(dx) > 30) {
        if (dx > 0) this.moveRight();
        else this.moveLeft();
      }
    } else if (Math.abs(dy) > 30) {
      if (dy < 0) this.jump();
      else this.slide();
    }
  }

  resize() {
    if (!this.renderer || !this.camera) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  dispose() {
    this.halt();
    window.removeEventListener('keydown', this._boundKeydown);
    window.removeEventListener('touchstart', this._boundTouchStart);
    window.removeEventListener('touchend', this._boundTouchEnd);
    window.removeEventListener('resize', this._boundResize);
    this.renderer?.dispose?.();
  }
}
