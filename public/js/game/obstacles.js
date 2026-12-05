/** Obstacles: gold bars, barriers, tanks, buses, the boss ball and drones. */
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

  const pool = { gold: [], low: [], high: [], tank: [], bus: [], bossBall: [], drone: [] };
  const items = [];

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

  function spawn(luck = 1) {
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

    let lane = [-2, 0, 2][Math.floor(Math.random() * 3)];

    const object = acquire(type);
    object.position.set(lane, 0, z);
    object.rotation.set(0, 0, 0);

    if (type === 'gold') object.position.y = 0.9;
    if (type === 'bossBall') object.position.y = 0.9;
    if (type === 'tank') object.userData.speedMul = 1.6 + Math.random() * 0.6;
    if (type === 'bus') object.userData.speedMul = 1.3 + Math.random() * 0.5;
    if (type === 'bossBall') object.userData.timeLeft = 240;
    if (type === 'drone') object.userData.speedMul = 1.8 + Math.random() * 0.4;

    items.push(object);
    return object;
  }

  function update(dt, speed) {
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

      if (type === 'gold') object.rotation.y += 0.08;
      if (object.position.z > 16) remove(object);
    }
  }

  function reset() {
    for (const object of items.slice()) release(object);
    items.length = 0;
  }

  return { items, spawn, update, remove, reset, release };
}
