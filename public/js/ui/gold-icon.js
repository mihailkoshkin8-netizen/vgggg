/**
 * Gold icon helper.
 *
 * The repo ships a ready transparent `assets/golda.png` (cut by
 * tools/make_gold_icon.py).  If that file is missing, the game can cut the
 * background out of the raw `golda.jpg` itself at runtime: keep the biggest
 * bright blob (the bars), drop the dark backdrop and bokeh, fade the halo and
 * trim to a square icon.
 */

const SRC = 'golda.jpg';
const CUT_PNG = 'assets/golda.png';

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`image not found: ${src}`));
    image.src = src;
  });
}

function smoothstep(value, edge0, edge1) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function largestComponent(mask, width, height) {
  const visited = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const out = new Uint8Array(mask.length);
  let bestStart = -1;
  let bestSize = 0;

  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue;
    let top = 0;
    let size = 0;
    stack[top++] = start;
    visited[start] = 1;
    while (top > 0) {
      const index = stack[--top];
      size++;
      const x = index % width;
      const y = (index / width) | 0;
      if (x > 0 && mask[index - 1] && !visited[index - 1]) { visited[index - 1] = 1; stack[top++] = index - 1; }
      if (x < width - 1 && mask[index + 1] && !visited[index + 1]) { visited[index + 1] = 1; stack[top++] = index + 1; }
      if (y > 0 && mask[index - width] && !visited[index - width]) { visited[index - width] = 1; stack[top++] = index - width; }
      if (y < height - 1 && mask[index + width] && !visited[index + width]) { visited[index + width] = 1; stack[top++] = index + width; }
    }
    if (size > bestSize) {
      bestSize = size;
      bestStart = start;
    }
  }

  if (bestStart < 0) return out;
  const seen = new Uint8Array(mask.length);
  let top = 0;
  stack[top++] = bestStart;
  seen[bestStart] = 1;
  while (top > 0) {
    const index = stack[--top];
    out[index] = 1;
    const x = index % width;
    const y = (index / width) | 0;
    if (x > 0 && mask[index - 1] && !seen[index - 1]) { seen[index - 1] = 1; stack[top++] = index - 1; }
    if (x < width - 1 && mask[index + 1] && !seen[index + 1]) { seen[index + 1] = 1; stack[top++] = index + 1; }
    if (y > 0 && mask[index - width] && !seen[index - width]) { seen[index - width] = 1; stack[top++] = index - width; }
    if (y < height - 1 && mask[index + width] && !seen[index + width]) { seen[index + width] = 1; stack[top++] = index + width; }
  }
  return out;
}

function fillHoles(mask, width, height) {
  const visited = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let top = 0;
  const push = (index) => {
    if (!mask[index] && !visited[index]) {
      visited[index] = 1;
      stack[top++] = index;
    }
  };
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1); }
  while (top > 0) {
    const index = stack[--top];
    const x = index % width;
    const y = (index / width) | 0;
    if (x > 0) push(index - 1);
    if (x < width - 1) push(index + 1);
    if (y > 0) push(index - width);
    if (y < height - 1) push(index + width);
  }
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] || !visited[i] ? 1 : 0;
  return out;
}

function dilate(mask, width, height, radius) {
  let current = mask;
  for (let pass = 0; pass < radius; pass++) {
    const next = new Uint8Array(current.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        if (current[index] ||
          (x > 0 && current[index - 1]) ||
          (x < width - 1 && current[index + 1]) ||
          (y > 0 && current[index - width]) ||
          (y < height - 1 && current[index + width])) {
          next[index] = 1;
        }
      }
    }
    current = next;
  }
  return current;
}

function blurAlpha(alpha, width, height, radius) {
  const temp = new Float32Array(alpha.length);
  const out = new Float32Array(alpha.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        sum += alpha[y * width + nx];
        count++;
      }
      temp[y * width + x] = sum / count;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        sum += temp[ny * width + x];
        count++;
      }
      out[y * width + x] = sum / count;
    }
  }
  return out;
}

async function cutGoldIcon() {
  const image = await loadImage(SRC);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, width, height).data;

  const value = new Float32Array(width * height);
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = Math.max(data[i], data[i + 1], data[i + 2]) / 255;
    value[p] = v;
    mask[p] = v > 0.33 ? 1 : 0;
  }

  let solid = largestComponent(mask, width, height);
  solid = fillHoles(solid, width, height);
  solid = dilate(solid, width, height, 2);

  let alpha = new Float32Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = solid[i] ? smoothstep(value[i], 0.25, 0.5) : 0;
  }
  alpha = blurAlpha(alpha, width, height, 1);

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] > 0.06) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) throw new Error('gold cut failed');

  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const outCtx = out.getContext('2d');
  const result = outCtx.createImageData(width, height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    result.data[i] = data[i];
    result.data[i + 1] = data[i + 1];
    result.data[i + 2] = data[i + 2];
    result.data[i + 3] = Math.round(alpha[p] * 255);
  }
  outCtx.putImageData(result, 0, 0);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const side = Math.max(cropW, cropH);
  const pad = Math.round(side * 0.05);
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = 256;
  finalCanvas.height = 256;
  const finalCtx = finalCanvas.getContext('2d');
  const scale = (256 - pad * 2) / side;
  const drawW = cropW * scale;
  const drawH = cropH * scale;
  finalCtx.drawImage(out, minX, minY, cropW, cropH, (256 - drawW) / 2, (256 - drawH) / 2, drawW, drawH);
  return finalCanvas.toDataURL('image/png');
}

function applyIcon(url) {
  window.__goldIconUrl = url;
  for (const image of document.querySelectorAll('img.gold-icon, .boot-logo, .wheel-center img')) {
    image.src = url;
  }
}

/** Called once at boot. Uses the pre-cut PNG when it exists. */
export async function initGoldIcons() {
  try {
    const cached = sessionStorage.getItem('golda.icon');
    if (cached) {
      applyIcon(cached);
      return;
    }
  } catch { /* ignore */ }

  try {
    await loadImage(CUT_PNG);
    return;
  } catch { /* PNG is missing — cut the raw photo */ }

  try {
    const url = await cutGoldIcon();
    applyIcon(url);
    try {
      sessionStorage.setItem('golda.icon', url);
    } catch { /* ignore quota */ }
  } catch (error) {
    console.warn('[gold-icon] runtime cut failed', error);
  }
}
