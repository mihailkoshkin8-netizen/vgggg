/** Static scenery: lights, road, city signs, parked tanks and snow. */
export function createWorld(scene) {
  const T = window.THREE;

  scene.background = new T.Color(0x777777);
  scene.fog = new T.Fog(0x777777, 35, 110);

  const ambient = new T.AmbientLight(0xffffff, 0.55);
  scene.add(ambient);

  const sun = new T.DirectionalLight(0xdddddd, 0.55);
  sun.position.set(10, 25, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  scene.add(sun);

  const groundMat = new T.MeshLambertMaterial({ color: 0x4a4a3a });
  const ground = new T.Mesh(new T.PlaneGeometry(200, 460), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = -170;
  ground.receiveShadow = true;
  scene.add(ground);

  const laneMats = [];
  const curbMats = [];
  const dashMat = new T.MeshBasicMaterial({ color: 0xeeeeee });

  for (const lane of [-2, 0, 2]) {
    const laneMat = new T.MeshLambertMaterial({ color: 0x3a3a3a });
    laneMats.push(laneMat);
    const strip = new T.Mesh(new T.PlaneGeometry(1.9, 460), laneMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(lane, 0.01, -170);
    strip.receiveShadow = true;
    scene.add(strip);

    const curbGeo = new T.BoxGeometry(0.12, 0.15, 460);
    const curbMat = new T.MeshLambertMaterial({ color: 0x9a9a9a });
    curbMats.push(curbMat);
    [-0.98, 0.98].forEach((dx) => {
      const curb = new T.Mesh(curbGeo, curbMat);
      curb.position.set(lane + dx, 0.075, -170);
      curb.receiveShadow = true;
      scene.add(curb);
    });

    const dashGeo = new T.PlaneGeometry(0.12, 2.5);
    const dashCount = 50;
    const dashes = new T.InstancedMesh(dashGeo, dashMat, dashCount);
    const matrix = new T.Matrix4();
    const quaternion = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
    const scale = new T.Vector3(1, 1, 1);
    for (let i = 0; i < dashCount; i++) {
      matrix.compose(new T.Vector3(lane, 0.02, 10 - i * 8), quaternion, scale);
      dashes.setMatrixAt(i, matrix);
    }
    dashes.instanceMatrix.needsUpdate = true;
    scene.add(dashes);
  }

  // ---------------- city signs ----------------
  function makeCitySign(text, x, z) {
    const sign = new T.Group();
    const pole = new T.Mesh(
      new T.CylinderGeometry(0.08, 0.08, 2.5, 8),
      new T.MeshLambertMaterial({ color: 0x777777 }),
    );
    pole.position.y = 1.25;
    pole.castShadow = true;
    sign.add(pole);

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1a4d2e';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 12;
    ctx.strokeRect(8, 8, 496, 240);
    ctx.fillStyle = '#ffffff';
    let fontSize = 140;
    ctx.font = 'bold ' + fontSize + 'px Arial';
    while (fontSize > 42 && ctx.measureText(text).width > 450) {
      fontSize -= 4;
      ctx.font = 'bold ' + fontSize + 'px Arial';
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 128);

    const texture = new T.CanvasTexture(canvas);
    const green = new T.MeshLambertMaterial({ color: 0x1a4d2e });
    const board = new T.Mesh(
      new T.BoxGeometry(2.4, 1.2, 0.08),
      [green, green, green, green, new T.MeshLambertMaterial({ map: texture }), green],
    );
    board.position.y = 2.6;
    board.castShadow = true;
    sign.add(board);
    sign.position.set(x, 0, z);
    scene.add(sign);
    return sign;
  }

  const signs = [];
  const signTexts = ['Буча', 'Малая такмачка'];
  for (let i = 0; i < 6; i++) {
    signs.push(makeCitySign(signTexts[Math.random() < 0.5 ? 0 : 1], -5.5, -i * 60 - 20));
    signs.push(makeCitySign(signTexts[Math.random() < 0.5 ? 0 : 1], 5.5, -i * 60 - 40));
  }

  // ---------------- parked tanks ----------------
  function makeTankModel() {
    const tank = new T.Group();
    const trackMat = new T.MeshLambertMaterial({ color: 0x222222 });
    const bodyMat = new T.MeshLambertMaterial({ color: 0x4a5a3a });
    const turretMat = new T.MeshLambertMaterial({ color: 0x556b3f });

    const trackL = new T.Mesh(new T.BoxGeometry(0.5, 0.6, 2.4), trackMat);
    trackL.position.set(-0.65, 0.3, 0);
    const trackR = new T.Mesh(new T.BoxGeometry(0.5, 0.6, 2.4), trackMat);
    trackR.position.set(0.65, 0.3, 0);
    const body = new T.Mesh(new T.BoxGeometry(1.4, 0.7, 2.2), bodyMat);
    body.position.y = 0.85;
    const turret = new T.Mesh(new T.CylinderGeometry(0.5, 0.55, 0.5, 12), turretMat);
    turret.position.y = 1.45;
    const barrel = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, 1.6, 8), turretMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 1.45, 1.1);
    tank.add(trackL, trackR, body, turret, barrel);
    tank.traverse((object) => { if (object.isMesh) object.castShadow = true; });
    return tank;
  }

  const sideTanks = [];
  for (let i = 0; i < 8; i++) {
    const t1 = makeTankModel();
    t1.position.set(-8 - Math.random() * 3, 0, -i * 45 - 10);
    t1.rotation.y = Math.random() * 0.4 - 0.2;
    scene.add(t1);
    sideTanks.push(t1);

    const t2 = makeTankModel();
    t2.position.set(8 + Math.random() * 3, 0, -i * 45 - 30);
    t2.rotation.y = Math.random() * 0.4 - 0.2;
    scene.add(t2);
    sideTanks.push(t2);
  }

  // ---------------- snow ----------------
  const snowCount = 160;
  const snowGeo = new T.BufferGeometry();
  const snowPos = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * 60;
    snowPos[i * 3 + 1] = Math.random() * 26;
    snowPos[i * 3 + 2] = -Math.random() * 130 + 15;
  }
  snowGeo.setAttribute('position', new T.BufferAttribute(snowPos, 3));
  const snowMat = new T.PointsMaterial({ color: 0xffffff, size: 0.13, transparent: true, opacity: 0.72, depthWrite: false });
  const snow = new T.Points(snowGeo, snowMat);
  snow.visible = false;
  scene.add(snow);

  const base = {
    background: scene.background.clone(),
    fog: scene.fog.color.clone(),
    ground: groundMat.color.clone(),
    lanes: laneMats.map((m) => m.color.clone()),
    curbs: curbMats.map((m) => m.color.clone()),
    ambient: ambient.intensity,
    sun: sun.intensity,
  };

  let snowy = false;

  function setSnow(on) {
    snowy = Boolean(on);
    snow.visible = snowy;
    document.body.classList.toggle('snow', snowy);

    if (snowy) {
      scene.background.setHex(0xdde8f3);
      scene.fog.color.setHex(0xdde8f3);
      // Снег лежит на обочинах, но полосы расчищены до асфальта — так видно,
      // где ехать, и не получается одна белая полоса.
      groundMat.color.setHex(0xe9eff7);
      laneMats.forEach((m) => m.color.setHex(0x3d444c));
      curbMats.forEach((m) => m.color.setHex(0xf7fbff));
      ambient.intensity = 0.82;
      sun.intensity = 0.42;
    } else {
      scene.background.copy(base.background);
      scene.fog.color.copy(base.fog);
      groundMat.color.copy(base.ground);
      laneMats.forEach((m, i) => m.color.copy(base.lanes[i]));
      curbMats.forEach((m, i) => m.color.copy(base.curbs[i]));
      ambient.intensity = base.ambient;
      sun.intensity = base.sun;
    }
  }

  function update(dt, speed) {
    for (const tank of sideTanks) {
      tank.position.z += speed * dt;
      if (tank.position.z > 15) tank.position.z -= 360;
    }
    for (const sign of signs) {
      sign.position.z += speed * dt;
      if (sign.position.z > 15) sign.position.z -= 360;
    }

    if (snowy) {
      const position = snow.geometry.attributes.position;
      for (let i = 0; i < snowCount; i++) {
        const index = i * 3;
        position.array[index + 1] -= (0.12 + speed * 0.05) * dt;
        position.array[index] += Math.sin((position.array[index + 1] + i) * 0.4) * 0.006 * dt;
        position.array[index + 2] += speed * 0.25 * dt;
        if (position.array[index + 1] < 0) {
          position.array[index + 1] = 26;
          position.array[index] = (Math.random() - 0.5) * 60;
          position.array[index + 2] = -Math.random() * 130 + 15;
        }
        if (position.array[index + 2] > 15) position.array[index + 2] -= 145;
      }
      position.needsUpdate = true;
    }
  }

  return { setSnow, update, makeTankModel, ground, signs, sideTanks, isSnowy: () => snowy };
}
