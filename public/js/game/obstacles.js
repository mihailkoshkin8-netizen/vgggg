/** Obstacles: gold bars, barriers, tanks, buses, the boss ball and drones. */

// Дорожки и «планировщик проходимости».
// Игрок всегда бежит в z = 0. Для каждого препятствия считается время (в кадрах),
// когда оно дойдёт до игрока, и промежуток, в котором оно опасно. Перед созданием нового
// препятствия проверяется, что игрок всё равно может пройти: по кадрам считается, на каких
// дорожках он может оказаться, если на смену дорожки нужно HOP_FRAMES кадров (с запасом
// на реакцию, реальная смена в игре быстрее). Если проход пропадает, препятствие не создаётся.
const LANES = [-2, 0, 2];
const HOP_FRAMES = 20; // время на смену дорожки: обе дорожки должны быть свободны
const MARGIN = 3; // запас вокруг препятствия, кадры
const HIT_HALF = 1.1; // половина зоны столкновения по z (как в Game.checkCollisions)
const HIT_HALF_BALL = 1.8;
const MAX_HORIZON = 700;
const BLOCKING = new Set(['low', 'high', 'tank', 'bus', 'bossBall', 'drone']);
const DEFAULT_SPEED = 0.45;

function nearestLane(x) {
  let best = LANES[0];
  for (const lane of LANES) if (Math.abs(lane - x) < Math.abs(best - x)) best = lane;
  return best;
}

/** Опасный промежуток препятствия (в кадрах до встречи с игроком). */
function blockEvent(type, z, speedMul, lanes, speed) {
  if (!BLOCKING.has(type)) return null; // золото ничего не закрывает
  const velocity = Math.max(0.05, speed * speedMul);
  const t = (0 - z) / velocity;
  const half = (type === 'bossBall' ? HIT_HALF_BALL : HIT_HALF) / velocity;
  return { lanes, t, from: t - half - MARGIN, to: t + half + MARGIN };
}

/**
 * true, если идеальный игрок пройдёт все препятствия.
 * state: { mask, history, freeRuns } — где игрок может быть сейчас, последние маски и
 * сколько кадров подряд каждая дорожка уже свободна (см. трекер в createObstacles).
 */
function isPassable(events, state) {
  const list = events.filter((e) => e.to >= 0 && e.from < MAX_HORIZON);
  if (!list.length) return true;
  const { mask: initialMask, history, freeRuns } = state;
  const horizon = Math.min(MAX_HORIZON, Math.ceil(Math.max(...list.map((e) => e.to))) + HOP_FRAMES + 2);
  const blocked = LANES.map(() => new Uint8Array(horizon + 1));
  const prefix = LANES.map(() => new Int32Array(horizon + 2));
  for (const event of list) {
    const from = Math.max(1, Math.floor(event.from));
    const to = Math.min(horizon, Math.ceil(event.to));
    for (let l = 0; l < LANES.length; l++) {
      if (!event.lanes.includes(LANES[l])) continue;
      for (let f = from; f <= to; f++) blocked[l][f] = 1;
    }
  }
  for (let l = 0; l < LANES.length; l++) {
    for (let f = 0; f <= horizon; f++) prefix[l][f + 1] = prefix[l][f] + blocked[l][f];
  }
  // дорожка свободна в кадрах [from, to] (кадры до 0 берутся из freeRuns)
  const isFree = (l, from, to) => {
    if (from < 1) {
      if (freeRuns[l] < 1 - from) return false;
      from = 1;
    }
    return from > to || prefix[l][to + 1] - prefix[l][from] === 0;
  };
  const reach = new Uint8Array(horizon + 1);
  reach[0] = initialMask;
  const pastMask = (index) => {
    const position = history.length - 1 + index; // index <= 0
    return position >= 0 ? history[position] : initialMask;
  };
  for (let f = 1; f <= horizon; f++) {
    let mask = 0;
    for (let l = 0; l < LANES.length; l++) {
      if ((reach[f - 1] & (1 << l)) && !blocked[l][f]) mask |= 1 << l;
    }
    const origin = f - HOP_FRAMES >= 0 ? reach[f - HOP_FRAMES] : pastMask(f - HOP_FRAMES);
    for (let l = 0; l < LANES.length; l++) {
      if (!(origin & (1 << l))) continue;
      for (const m of [l - 1, l + 1]) {
        if (m < 0 || m >= LANES.length) continue;
        if (isFree(l, f - HOP_FRAMES + 1, f) && isFree(m, f - HOP_FRAMES + 1, f)) mask |= 1 << m;
      }
    }
    reach[f] = mask;
    if (mask === 0) return false;
  }
  return true;
}

export function createObstacles(scene, world) {
  const T = window.THREE;

  const goldMat = new T.MeshLambertMaterial({ color: 0xffcc00, emissive: 0x664400 });
  const lowMat = new T.MeshLambertMaterial({ color: 0xdd2222 });
  const highMat = new T.MeshLambertMaterial({ color: 0x2244dd });
  const busPlain = new T.MeshLambertMaterial({ color: 0xf2d21a });
  const busGlass = new T.MeshLambertMaterial({ color: 0x223344 });
  const wheelMat = new T.MeshLambertMaterial({ color: 0x111111 });
  const bossBallMat = new T.MeshLambertMaterial({ color: 0xffcc00, emissive: 0x442200 });
  const droneBodyMat = new T.MeshLambertMaterial({ color: 0x333333 });
  const dronePropMat = new T.MeshLambertMaterial({ color: 0x888888 });
  const bombMat = new T.MeshLambertMaterial({ color: 0x111111 });

  const goldGeo = new T.BoxGeometry(0.7, 0.22, 0.4);
  const bossBallGeo = new T.SphereGeometry(0.85, 32, 32);
  const wheelGeo = new T.CylinderGeometry(0.35, 0.35, 0.25, 12);

  // Шар занимает две дорожки: радиус 0.85 * 2.1 ≈ 1.8.
  const BALL_SCALE = 2.1;
  const BALL_Y = 0.85 * BALL_SCALE;

  const pool = { gold: [], low: [], high: [], tank: [], bus: [], bossBall: [], drone: [] };
  const items = [];

  // Какие дорожки сейчас может занимать идеальный игрок (с учётом уже прошедших препятствий).
  let reachMask = 7;
  let reachHistory = [];
  let freeRuns = [HOP_FRAMES, HOP_FRAMES, HOP_FRAMES];
  let frameAccumulator = 0;
  let lastSpeed = DEFAULT_SPEED;

  function stepReach() {
    const blockedNow = [false, false, false];
    for (const object of items) {
      const type = object.userData.type;
      if (!BLOCKING.has(type)) continue;
      const half = type === 'bossBall' ? HIT_HALF_BALL : HIT_HALF;
      const velocity = Math.max(0.05, lastSpeed * (object.userData.speedMul || 1));
      if (Math.abs(object.position.z) >= half + MARGIN * velocity) continue;
      for (const lane of object.userData.lanes || [nearestLane(object.position.x)]) {
        blockedNow[LANES.indexOf(lane)] = true;
      }
    }
    for (let l = 0; l < LANES.length; l++) freeRuns[l] = blockedNow[l] ? 0 : freeRuns[l] + 1;
    let mask = 0;
    for (let l = 0; l < LANES.length; l++) {
      if ((reachMask & (1 << l)) && !blockedNow[l]) mask |= 1 << l;
    }
    const origin = reachHistory.length >= HOP_FRAMES ? reachHistory[reachHistory.length - HOP_FRAMES] : reachMask;
    for (let l = 0; l < LANES.length; l++) {
      if (!(origin & (1 << l))) continue;
      for (const m of [l - 1, l + 1]) {
        if (m < 0 || m >= LANES.length) continue;
        if (freeRuns[l] >= HOP_FRAMES && freeRuns[m] >= HOP_FRAMES) mask |= 1 << m;
      }
    }
    if (mask === 0) mask = 7; // страховка: расчёт разошёлся с игрой, начинаем заново
    reachHistory.push(mask);
    if (reachHistory.length > HOP_FRAMES + 1) reachHistory.shift();
    reachMask = mask;
  }

  function makeGoldBar() {
    const object = new T.Mesh(goldGeo, goldMat);
    object.userData = { type: 'gold' };
    return object;
  }

  function makeLow() {
    const group = new T.Group();
    const bar = new T.Mesh(new T.BoxGeometry(1.6, 0.5, 0.4), lowMat);
    bar.position.y = 0.25;
    const legGeo = new T.BoxGeometry(0.15, 0.5, 0.15);
    const legL = new T.Mesh(legGeo, lowMat);
    legL.position.set(-0.65, 0.25, 0);
    const legR = new T.Mesh(legGeo, lowMat);
    legR.position.set(0.65, 0.25, 0);
    group.add(bar, legL, legR);
    group.userData = { type: 'low' };
    return group;
  }

  function makeHigh() {
    const group = new T.Group();
    const beam = new T.Mesh(new T.BoxGeometry(1.8, 0.6, 0.4), highMat);
    beam.position.y = 1.5;
    const postGeo = new T.BoxGeometry(0.15, 2.2, 0.15);
    const postL = new T.Mesh(postGeo, highMat);
    postL.position.set(-0.85, 1.1, 0);
    const postR = new T.Mesh(postGeo, highMat);
    postR.position.set(0.85, 1.1, 0);
    group.add(beam, postL, postR);
    group.userData = { type: 'high' };
    return group;
  }

  let busSideTexture = null;
  function getBusTexture() {
    if (busSideTexture) return busSideTexture;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f2d21a';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#1a3fa0';
    ctx.fillRect(0, 180, 1024, 76);
    ctx.fillStyle = '#223';
    for (let i = 0; i < 8; i++) ctx.fillRect(40 + i * 120, 30, 90, 110);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 90px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ТЦК', 512, 210);
    busSideTexture = new T.CanvasTexture(canvas);
    return busSideTexture;
  }

  function makeBus() {
    const bus = new T.Group();
    const sideMat = new T.MeshLambertMaterial({ map: getBusTexture() });
    const body = new T.Mesh(
      new T.BoxGeometry(2.0, 2.2, 5.0),
      [sideMat, sideMat, busPlain, busPlain, busGlass, busGlass],
    );
    body.position.y = 1.5;
    body.castShadow = true;
    bus.add(body);
    [[-0.9, -1.5], [0.9, -1.5], [-0.9, 1.5], [0.9, 1.5]].forEach(([x, z]) => {
      const wheel = new T.Mesh(wheelGeo, wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.35, z);
      bus.add(wheel);
    });

    // Front is +Z (towards the player). Grille, headlights and rear lights
    // make the direction obvious instead of a faceless box.
    const grille = new T.Mesh(new T.BoxGeometry(1.25, 0.42, 0.06), new T.MeshLambertMaterial({ color: 0x22252b }));
    grille.position.set(0, 0.88, 2.52);
    bus.add(grille);
    const lightGeo = new T.BoxGeometry(0.28, 0.16, 0.06);
    const headMat = new T.MeshLambertMaterial({ color: 0xfff1a8, emissive: 0x665522 });
    const tailMat = new T.MeshLambertMaterial({ color: 0xd22b2b, emissive: 0x441111 });
    for (const x of [-0.65, 0.65]) {
      const head = new T.Mesh(lightGeo, headMat);
      head.position.set(x, 1.08, 2.54);
      const tail = new T.Mesh(lightGeo, tailMat);
      tail.position.set(x, 1.08, -2.54);
      bus.add(head, tail);
    }

    bus.traverse((object) => { if (object.isMesh) object.castShadow = true; });
    return bus;
  }

  function makeTankObstacle() {
    const tank = world.makeTankModel();
    tank.userData = { type: 'tank', speedMul: 1 };
    return tank;
  }

  function makeBusObstacle() {
    const bus = makeBus();
    bus.userData = { type: 'bus', speedMul: 1 };
    return bus;
  }

  function makeBossBall() {
    const group = new T.Group();
    const roll = new T.Group();

    const ball = new T.Mesh(bossBallGeo, bossBallMat);
    ball.castShadow = true;
    roll.add(ball);

    const eyeMat = new T.MeshBasicMaterial({ color: 0x000000 });
    const eyeGeo = new T.SphereGeometry(0.09, 12, 12);
    const eyeL = new T.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.26, 0.24, 0.78);
    const eyeR = new T.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.26, 0.24, 0.78);
    roll.add(eyeL, eyeR);

    for (let i = -2; i <= 2; i++) {
      const piece = new T.Mesh(new T.BoxGeometry(0.1, 0.035, 0.04), eyeMat);
      piece.position.set(i * 0.09, -0.16 + Math.abs(i) * 0.03, 0.8);
      roll.add(piece);
    }

    group.add(roll);
    group.userData = { type: 'bossBall', speedMul: 1.4, timeLeft: 240, roll };
    return group;
  }

  function makeDrone() {
    const group = new T.Group();
    const body = new T.Mesh(new T.BoxGeometry(0.8, 0.2, 0.8), droneBodyMat);
    body.position.y = 2.5;
    body.castShadow = true;
    const propGeo = new T.BoxGeometry(1.2, 0.05, 0.1);
    const propL = new T.Mesh(propGeo, dronePropMat);
    propL.position.set(-0.6, 2.6, 0);
    const propR = new T.Mesh(propGeo, dronePropMat);
    propR.position.set(0.6, 2.6, 0);
    const bomb = new T.Mesh(new T.SphereGeometry(0.25, 8, 8), bombMat);
    bomb.position.set(0, 2.1, 0);
    const fuse = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 0.2, 4), new T.MeshLambertMaterial({ color: 0x885522 }));
    fuse.position.set(0, 2.35, 0);
    group.add(body, propL, propR, bomb, fuse);
    group.userData = { type: 'drone', speedMul: 1.8 + Math.random() * 0.4 };
    return group;
  }

  function acquire(type) {
    let object = pool[type].pop();
    if (!object) {
      if (type === 'gold') object = makeGoldBar();
      else if (type === 'low') object = makeLow();
      else if (type === 'high') object = makeHigh();
      else if (type === 'tank') object = makeTankObstacle();
      else if (type === 'bus') object = makeBusObstacle();
      else if (type === 'bossBall') object = makeBossBall();
      else if (type === 'drone') object = makeDrone();
    }
    scene.add(object);
    return object;
  }

  function release(object) {
    const type = object.userData.type;
    scene.remove(object);
    pool[type]?.push(object);
  }

  function remove(object) {
    const index = items.indexOf(object);
    if (index !== -1) items.splice(index, 1);
    release(object);
  }

  /** Выбирает тип, дорожку и скорость нового препятствия (пока без создания объекта). */
  function rollPlan(luck) {
    const roll = Math.random();
    let type;
    let z = -70;

    const goldChance = Math.min(0.48, 0.30 + Math.max(0, luck - 1) * 0.004);
    if (roll < goldChance) type = 'gold';
    else if (roll < goldChance + 0.20) type = 'low';
    else if (roll < goldChance + 0.38) type = 'high';
    else if (roll < goldChance + 0.50) { type = 'tank'; z = -90; }
    else if (roll < goldChance + 0.58) { type = 'bus'; z = -100; }
    else if (roll < goldChance + 0.64) { type = 'bossBall'; z = -100; }
    else { type = 'drone'; z = -110; }

    let speedMul = 1;
    if (type === 'tank') speedMul = 1.6 + Math.random() * 0.6;
    else if (type === 'bus') speedMul = 1.3 + Math.random() * 0.5;
    else if (type === 'bossBall') speedMul = 1.4;
    else if (type === 'drone') speedMul = 1.8 + Math.random() * 0.4;

    let x;
    let lanes;
    if (type === 'bossBall') {
      // Только по бокам: левая пара дорожек (-2, 0) или правая (0, 2). По центру шар не появляется.
      const left = Math.random() < 0.5;
      x = left ? -1 : 1;
      lanes = left ? [-2, 0] : [0, 2];
    } else {
      const lane = LANES[Math.floor(Math.random() * LANES.length)];
      x = lane;
      lanes = [lane];
    }
    return { type, z, x, lanes, speedMul };
  }

  function currentEvents(speed) {
    const events = [];
    for (const object of items) {
      const type = object.userData.type;
      const lanes = object.userData.lanes || [nearestLane(object.position.x)];
      const event = blockEvent(type, object.position.z, object.userData.speedMul || 1, lanes, speed);
      if (event) events.push(event);
    }
    return events;
  }

  function place(plan) {
    const { type, z, x, lanes, speedMul } = plan;
    const object = acquire(type);
    object.position.set(x, 0, z);
    object.rotation.set(0, 0, 0);
    object.userData.lanes = lanes;

    if (type === 'gold') object.position.y = 0.9;
    if (type === 'bossBall') {
      object.position.y = BALL_Y;
      object.scale.set(BALL_SCALE, BALL_SCALE, BALL_SCALE);
      object.userData.timeLeft = 240;
      if (object.userData.roll) object.userData.roll.rotation.set(0, 0, 0);
    }
    if (type === 'tank' || type === 'bus' || type === 'drone') object.userData.speedMul = speedMul;

    items.push(object);
    return object;
  }

  function spawn(luck = 1, speed = DEFAULT_SPEED) {
    const events = currentEvents(speed);
    for (let attempt = 0; attempt < 12; attempt++) {
      const plan = rollPlan(luck);
      if (plan.type !== 'gold') {
        const candidate = blockEvent(plan.type, plan.z, plan.speedMul, plan.lanes, speed);
        if (!isPassable([...events, candidate], { mask: reachMask, history: reachHistory, freeRuns })) continue;
      }
      return place(plan);
    }
    // Ничего безопасного не нашлось: вместо препятствия появляется золото.
    const lane = LANES[Math.floor(Math.random() * LANES.length)];
    return place({ type: 'gold', z: -70, x: lane, lanes: [lane], speedMul: 1 });
  }

  /** Одно золото в заданной дорожке (не мешает проходимости). */
  function spawnGold(lane, z = -60) {
    const dropLane = lane === undefined ? LANES[Math.floor(Math.random() * LANES.length)] : lane;
    return place({ type: 'gold', z, x: dropLane, lanes: [dropLane], speedMul: 1 });
  }

  /** Ряды золота по `count` слитков сразу на всех трёх дорожках. */
  function spawnGoldRows(count = 15, spacing = 1.8, z = -60) {
    for (const lane of LANES) {
      for (let i = 0; i < count; i++) spawnGold(lane, z - i * spacing);
    }
  }

  /** Убирает все препятствия (золото остаётся). */
  function clearBlockers() {
    for (const object of items.slice()) {
      if (BLOCKING.has(object.userData.type)) remove(object);
    }
  }

  /**
   * Пересчитывает проходимость после смены скорости: удаляет те препятствия (по очереди прихода),
   * из-за которых пройти стало бы нельзя.
   */
  function revalidate(speed = DEFAULT_SPEED) {
    const entries = [];
    for (const object of items) {
      const type = object.userData.type;
      if (!BLOCKING.has(type)) continue;
      const lanes = object.userData.lanes || [nearestLane(object.position.x)];
      const event = blockEvent(type, object.position.z, object.userData.speedMul || 1, lanes, speed);
      if (event) entries.push({ object, event });
    }
    entries.sort((a, b) => a.event.t - b.event.t);
    const kept = [];
    for (const entry of entries) {
      const test = [...kept, entry.event];
      if (isPassable(test, { mask: reachMask, history: reachHistory, freeRuns })) kept.push(entry.event);
      else remove(entry.object);
    }
  }

  /** Модель бусика ТЦК для способности (в список препятствий не попадает). */
  function createVehicle() {
    return makeBus();
  }

  function update(dt, speed, pull = null) {
    lastSpeed = speed;
    for (let i = items.length - 1; i >= 0; i--) {
      const object = items[i];
      const type = object.userData.type;

      if (type === 'bossBall') {
        object.position.z += speed * dt * object.userData.speedMul;
        if (object.userData.roll) object.userData.roll.rotation.x -= 0.09 * dt * (object.userData.speedMul || 1);
        object.userData.timeLeft -= dt;
        if (object.userData.timeLeft <= 0) {
          remove(object);
          continue;
        }
      } else if (type === 'drone') {
        object.position.z += speed * dt * object.userData.speedMul;
        object.children.forEach((child) => {
          if (child.geometry?.parameters?.width === 1.2) child.rotation.y += 0.5 * dt;
        });
      } else if (type === 'tank' || type === 'bus') {
        object.position.z += speed * dt * object.userData.speedMul;
        object.position.x += Math.sin((object.position.z + i) * 0.05) * 0.005 * dt;
      } else {
        object.position.z += speed * dt;
      }

      if (type === 'gold') {
        object.rotation.y += 0.08;
        // Магнит: золото в зоне притяжения тянется к игроку.
        if (pull && object.position.z > -pull.range && object.position.z < 4) {
          object.position.x += (pull.x - object.position.x) * Math.min(1, 0.14 * dt);
          object.position.z += speed * dt * 0.8;
        }
      }
      if (object.position.z > 16) remove(object);
    }

    frameAccumulator += dt;
    while (frameAccumulator >= 1) {
      stepReach();
      frameAccumulator -= 1;
    }
  }

  function reset() {
    for (const object of items.slice()) release(object);
    items.length = 0;
    reachMask = 7;
    reachHistory = [];
    freeRuns = [HOP_FRAMES, HOP_FRAMES, HOP_FRAMES];
    frameAccumulator = 0;
  }

  return { items, spawn, spawnGold, spawnGoldRows, clearBlockers, revalidate, createVehicle, update, remove, reset, release };
}

// Для тестов проходимости.
export const __planner = { LANES, HOP_FRAMES, MARGIN, blockEvent, isPassable };
