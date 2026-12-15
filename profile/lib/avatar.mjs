import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

/**
 * Loads the avatar, crops to the face region, resizes to 40x40, separates plain background
 * via border-connected flood fill, and quantizes foreground pixels into 7 luminance levels (1..7).
 * Level 0 indicates empty background square.
 */
export async function buildAvatarGrid(rootDir, avatarConfig) {
  const imgPath = path.resolve(rootDir, avatarConfig.path);
  if (!fs.existsSync(imgPath)) {
    throw new Error(`Avatar image not found: ${imgPath}`);
  }

  const image = sharp(imgPath).rotate();
  const meta = await image.metadata();
  const imgW = meta.width;
  const imgH = meta.height;

  const cropCfg = avatarConfig.crop || { left: 0.2, top: 0.05, width: 0.6, height: 0.6 };
  const rawW = Math.round(cropCfg.width * imgW);
  const rawH = Math.round(cropCfg.height * imgH);
  const side = Math.max(40, Math.min(imgW, imgH, Math.max(rawW, rawH)));

  const centerX = (cropCfg.left + cropCfg.width / 2) * imgW;
  const centerY = (cropCfg.top + cropCfg.height / 2) * imgH;

  const left = Math.max(0, Math.min(imgW - side, Math.round(centerX - side / 2)));
  const top = Math.max(0, Math.min(imgH - side, Math.round(centerY - side / 2)));

  const { data } = await image
    .extract({ left, top, width: side, height: side })
    .resize(40, 40, { kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const SIZE = 40;
  const rgb = [];
  const lum = new Float64Array(SIZE * SIZE);

  for (let i = 0; i < SIZE * SIZE; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    rgb.push([r, g, b]);
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // Estimate plain background color from the top corners (5x5 patches on top-left & top-right)
  const samples = [];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      samples.push(rgb[y * SIZE + x]);
      samples.push(rgb[y * SIZE + (SIZE - 1 - x)]);
    }
  }
  const bgMean = samples.reduce(
    (acc, c) => [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]],
    [0, 0, 0]
  ).map((v) => v / samples.length);

  // Compute color distance of each pixel to the background sample
  const colorDist = (idx) => {
    const [r, g, b] = rgb[idx];
    const dr = r - bgMean[0];
    const dg = g - bgMean[1];
    const db = b - bgMean[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  // Flood-fill from outer border (top, left, right edges) where pixels match the plain background
  const isBg = new Uint8Array(SIZE * SIZE);
  const queue = [];
  const BG_THRESHOLD = 42;

  const trySeed = (x, y) => {
    const idx = y * SIZE + x;
    if (!isBg[idx] && colorDist(idx) < BG_THRESHOLD) {
      isBg[idx] = 1;
      queue.push(idx);
    }
  };

  for (let x = 0; x < SIZE; x++) {
    trySeed(x, 0);
  }
  for (let y = 0; y < SIZE; y++) {
    trySeed(0, y);
    trySeed(SIZE - 1, y);
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % SIZE;
    const y = Math.floor(idx / SIZE);
    const neighbors = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1]
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE) continue;
      const nIdx = ny * SIZE + nx;
      if (!isBg[nIdx] && colorDist(nIdx) < BG_THRESHOLD) {
        isBg[nIdx] = 1;
        queue.push(nIdx);
      }
    }
  }

  // Contrast-stretch foreground luminance (5th..96th percentile) into 7 shades (1 = brightest, 7 = darkest)
  const fgLums = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (!isBg[i]) fgLums.push(lum[i]);
  }
  fgLums.sort((a, b) => a - b);

  const minL = fgLums.length ? fgLums[Math.floor(fgLums.length * 0.04)] : 20;
  const maxL = fgLums.length ? fgLums[Math.floor(fgLums.length * 0.96)] : 220;
  const span = Math.max(10, maxL - minL);

  const grid = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const idx = y * SIZE + x;
      if (isBg[idx]) {
        grid[y][x] = 0;
        continue;
      }
      // Normalized brightness 0 (darkest) .. 1 (brightest)
      const normBright = Math.max(0, Math.min(1, (lum[idx] - minL) / span));
      // Darkness index 1 (brightest highlight) .. 7 (darkest hair/shadow)
      const darkness = Math.min(7, Math.max(1, Math.round((1 - normBright) * 6) + 1));
      grid[y][x] = darkness;
    }
  }

  return grid;
}
