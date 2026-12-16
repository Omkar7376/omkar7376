import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

/**
 * Encodes the avatar image as a base64 JPEG at target square size without zooming or cropping.
 */
export async function buildAvatarDataUri(rootDir, avatarConfig, size = 374) {
  const imgPath = path.resolve(rootDir, avatarConfig.path);
  if (!fs.existsSync(imgPath)) {
    throw new Error(`Avatar image not found: ${imgPath}`);
  }

  const buf = await sharp(imgPath)
    .rotate()
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();

  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

/**
 * Loads the avatar, applies the configured crop (or full frame if 0..1), resizes to 40x40,
 * separates background into empty squares (level 0), and quantizes foreground pixels into
 * 7 luminance levels (1 = brightest highlight .. 7 = darkest shadow).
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

  const cropCfg = avatarConfig.crop || { left: 0, top: 0, width: 1, height: 1 };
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

  const distRgb = (c1, c2) => {
    const dr = c1[0] - c2[0];
    const dg = c1[1] - c2[1];
    const db = c1[2] - c2[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const meanPatch = (x0, y0, w, h) => {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let n = 0;
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const [r, g, b] = rgb[y * SIZE + x];
        sr += r;
        sg += g;
        sb += b;
        n++;
      }
    }
    return [sr / n, sg / n, sb / n];
  };

  const isFullFrame = cropCfg.width >= 0.9 && cropCfg.height >= 0.9;
  const isBg = new Uint8Array(SIZE * SIZE);
  const queue = [];

  if (isFullFrame) {
    // Full-frame person isolation: remove outer sky/roof/poles/foliage while preserving the
    // full uncropped figure (head, sunglasses, torso, arms, belt) in the 40x40 grid.
    const inPersonRegion = (x, y) => {
      if (y < 4) return false;
      if (y < 16) return Math.hypot((x - 18.8) / 5.5, (y - 10.5) / 6.2) <= 1.0;
      if (y < 21) return x >= 11 && x <= 28;
      return x >= 8 && x <= 32;
    };

    const inBodyCore = (x, y) => {
      const inHead = Math.hypot((x - 18.8) / 4.2, (y - 10.5) / 5.0) <= 1.0;
      const inTorso = x >= 12 && x <= 27 && y >= 21 && y <= 39;
      return inHead || inTorso;
    };

    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (!inPersonRegion(x, y)) {
          isBg[y * SIZE + x] = 1;
        }
      }
    }

    const canBeFullBg = (x, y) => {
      if (inBodyCore(x, y)) return false;
      const idx = y * SIZE + x;
      const [r, g, b] = rgb[idx];
      const isWarmSkin = x >= 12 && x <= 26 && y >= 5 && y <= 24 && r - b > 20 && r - g > 6;
      if (isWarmSkin) return false;
      const isFoliageGreen = g > r + 4 && g > b + 10;
      if (isFoliageGreen) return true;
      if (lum[idx] > 118 && !isWarmSkin) return true;
      return false;
    };

    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const idx = y * SIZE + x;
        if (isBg[idx]) continue;
        // Erode outer edge pixels that match sky/wall/foliage
        const touchesBg =
          x === 0 ||
          x === SIZE - 1 ||
          y === 0 ||
          isBg[y * SIZE + (x - 1)] ||
          isBg[y * SIZE + (x + 1)] ||
          isBg[(y - 1) * SIZE + x];
        if (touchesBg && canBeFullBg(x, y)) {
          isBg[idx] = 1;
        }
      }
    }
  } else {
    const bgAnchors = [
      meanPatch(0, 0, 4, 4),
      meanPatch(SIZE - 4, 0, 4, 4),
      meanPatch(0, 14, 3, 6),
      meanPatch(SIZE - 3, 14, 3, 6)
    ];
    const minAnchorDist = (idx) => Math.min(...bgAnchors.map((a) => distRgb(rgb[idx], a)));

    const inProtectedCore = (x, y) => {
      const nx = (x - 19.5) / 11.5;
      const ny = (y - 23.0) / 15.0;
      return nx * nx + ny * ny < 1.0;
    };

    const canBeBg = (x, y, parentIdx = -1) => {
      if (inProtectedCore(x, y)) return false;
      const idx = y * SIZE + x;
      if (lum[idx] < 76) return false;
      const [r, , b] = rgb[idx];
      if (lum[idx] > 135 && r - b < 32) return true;
      if (minAnchorDist(idx) < 56) return true;
      if (parentIdx >= 0 && distRgb(rgb[idx], rgb[parentIdx]) < 32 && lum[idx] > 95) return true;
      return false;
    };

    const trySeed = (x, y) => {
      const idx = y * SIZE + x;
      if (!isBg[idx] && canBeBg(x, y)) {
        isBg[idx] = 1;
        queue.push(idx);
      }
    };

    for (let x = 0; x < SIZE; x++) trySeed(x, 0);
    for (let y = 0; y < SIZE; y++) {
      trySeed(0, y);
      trySeed(SIZE - 1, y);
    }

    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      const x = idx % SIZE;
      const y = Math.floor(idx / SIZE);
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1]
      ]) {
        if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE) continue;
        const nIdx = ny * SIZE + nx;
        if (!isBg[nIdx] && canBeBg(nx, ny, idx)) {
          isBg[nIdx] = 1;
          queue.push(nIdx);
        }
      }
    }
  }

  // Remove tiny disconnected speckles (keep foreground components >= 18 pixels)
  const visited = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (isBg[i] || visited[i]) continue;
    const comp = [i];
    visited[i] = 1;
    let cHead = 0;
    while (cHead < comp.length) {
      const cur = comp[cHead++];
      const cx = cur % SIZE;
      const cy = Math.floor(cur / SIZE);
      for (const [nx, ny] of [
        [cx - 1, cy],
        [cx + 1, cy],
        [cx, cy - 1],
        [cx, cy + 1]
      ]) {
        if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE) continue;
        const nIdx = ny * SIZE + nx;
        if (!isBg[nIdx] && !visited[nIdx]) {
          visited[nIdx] = 1;
          comp.push(nIdx);
        }
      }
    }
    if (comp.length < 18) {
      for (const idx of comp) isBg[idx] = 1;
    }
  }

  // Contrast-stretch foreground luminance (4th..96th percentile) into 7 shades (1 = brightest, 7 = darkest)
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
      const normBright = Math.max(0, Math.min(1, (lum[idx] - minL) / span));
      const darkness = Math.min(7, Math.max(1, Math.round((1 - normBright) * 6) + 1));
      grid[y][x] = darkness;
    }
  }

  return grid;
}
