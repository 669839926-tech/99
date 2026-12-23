import { TacticsPitchStyle } from '../types';

export const TACTICS_PITCH_WIDTH = 560;
export const TACTICS_PITCH_HEIGHT = 840;

export const LEGACY_PITCH_WIDTH = 800;
export const LEGACY_PITCH_HEIGHT = 600;

export interface PitchStyleConfig {
  id: TacticsPitchStyle;
  label: string;
  src: string;
  centerXNorm: number;
  centerYNorm: number;
  circleRadiusNorm: number;
  bgFill: string;
  lineColor: string;
}

export const PITCH_STYLES: Record<TacticsPitchStyle, PitchStyleConfig> = {
  dark: {
    id: 'dark',
    label: '黑板版',
    src: '/assets/aistudio/image_5277ffbc.png',
    centerXNorm: 768 / 1536,
    centerYNorm: 496.5 / 1024,
    circleRadiusNorm: 119 / 1536,
    bgFill: '#252727',
    lineColor: '#f2f2f2',
  },
  light: {
    id: 'light',
    label: '白板版',
    src: '/assets/aistudio/image_220c2696.png',
    centerXNorm: 772.5 / 1546,
    centerYNorm: 508 / 1017,
    circleRadiusNorm: 120.5 / 1546,
    bgFill: '#fefefe',
    lineColor: '#111111',
  },
};

const isDarkYellowShieldPixel = (r: number, g: number, b: number) =>
  r - b > 30 && r > 80 && g > 65;

const isLightBackgroundPixel = (r: number, g: number, b: number) =>
  r > 215 && g > 215 && b > 215;

/**
 * Extracts the upright center-circle emblem from the original horizontal pitch image
 * and removes only the outer pitch background (and halfway-line stubs) via edge flood-fill.
 */
function extractUprightLogoCanvas(
  img: HTMLImageElement,
  style: PitchStyleConfig,
  origCx: number,
  origCy: number,
  innerRadius: number
): HTMLCanvasElement {
  const half = Math.floor(innerRadius * 0.88);
  const size = half * 2;
  const logoCanvas = document.createElement('canvas');
  logoCanvas.width = size;
  logoCanvas.height = size;
  const lctx = logoCanvas.getContext('2d', { willReadFrequently: true });
  if (!lctx) return logoCanvas;

  lctx.drawImage(img, origCx - half, origCy - half, size, size, 0, 0, size, size);

  const imgData = lctx.getImageData(0, 0, size, size);
  const { data } = imgData;

  // On the white board, clear the narrow vertical halfway line stub above/below the shield
  // so edge flood-fill cleanly reaches around the black outer shield border.
  if (style.id === 'light') {
    const stubHalfW = Math.max(4, Math.round(size * 0.04));
    const centerCol = Math.floor(size / 2);
    const shieldMarginTop = Math.floor(size * 0.06);
    const shieldMarginBot = size - Math.floor(size * 0.06);
    for (let y = 0; y < size; y++) {
      if (y > shieldMarginTop && y < shieldMarginBot) continue;
      for (let x = centerCol - stubHalfW; x <= centerCol + stubHalfW; x++) {
        if (x < 0 || x >= size) continue;
        const i = (y * size + x) * 4;
        data[i] = 254;
        data[i + 1] = 254;
        data[i + 2] = 254;
      }
    }
  }

  const visited = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;

  const isBg = (idx: number): boolean => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    if (style.id === 'dark') {
      return !isDarkYellowShieldPixel(r, g, b);
    }
    return isLightBackgroundPixel(r, g, b);
  };

  const pushIfBg = (x: number, y: number) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = y * size + x;
    if (visited[idx]) return;
    if (!isBg(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < size; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, size - 1);
  }
  for (let y = 0; y < size; y++) {
    pushIfBg(0, y);
    pushIfBg(size - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % size;
    const y = (idx - x) / size;
    data[idx * 4 + 3] = 0;
    pushIfBg(x + 1, y);
    pushIfBg(x - 1, y);
    pushIfBg(x, y + 1);
    pushIfBg(x, y - 1);
  }

  // Softly trim any 1px dark/white fringe directly touching the transparent outer area
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      if (visited[idx]) continue;
      const touchesBg =
        visited[idx - 1] ||
        visited[idx + 1] ||
        visited[idx - size] ||
        visited[idx + size];
      if (!touchesBg) continue;
      const p = idx * 4;
      if (style.id === 'dark') {
        // Keep yellow edge vibrant, soften weak fringe
        const strength = data[p] - data[p + 2];
        if (strength < 65) {
          data[p + 3] = Math.max(80, Math.min(255, Math.round((strength / 65) * 255)));
        }
      } else {
        const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
        if (lum > 180) {
          data[p + 3] = Math.max(60, Math.min(255, Math.round(((255 - lum) / 75) * 255)));
        }
      }
    }
  }

  lctx.putImageData(imgData, 0, 0);
  return logoCanvas;
}

/**
 * Rotates the supplied horizontal pitch image 90 degrees clockwise into a vertical pitch
 * while keeping the center Stone Glory FC logo upright on the horizontal halfway line.
 */
export function buildVerticalPitchCanvas(
  img: HTMLImageElement,
  styleId: TacticsPitchStyle
): HTMLCanvasElement {
  const style = PITCH_STYLES[styleId];
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  canvas.width = origH;
  canvas.height = origW;
  const ctx = canvas.getContext('2d');
  if (!ctx || origW <= 0 || origH <= 0) return canvas;

  // Step 1: Rotate full horizontal pitch 90° clockwise (goals at top & bottom)
  ctx.save();
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0, origW, origH);
  ctx.restore();

  try {
    const origCx = Math.round(origW * style.centerXNorm);
    const origCy = Math.round(origH * style.centerYNorm);
    const innerR = Math.max(20, Math.floor(origW * style.circleRadiusNorm) - 3);

    // Coordinates after 90° CW rotation: (x, y) -> (origH - y, x)
    const rotCx = origH - origCy;
    const rotCy = origCx;

    // Step 2: Replace the rotated logo inside the center circle with a clean pitch patch
    // sampled from the wide empty midfield area (around 30% from the left goal line).
    ctx.save();
    ctx.beginPath();
    ctx.arc(rotCx, rotCy, innerR, 0, Math.PI * 2);
    ctx.clip();

    const patchSrcX = Math.max(0, Math.round(origW * 0.318) - innerR);
    const patchSrcY = Math.max(0, origCy - innerR);
    const patchSize = Math.min(innerR * 2, origH - patchSrcY, origW - patchSrcX);
    if (style.id === 'dark' && patchSize > innerR) {
      ctx.drawImage(
        img,
        patchSrcX,
        patchSrcY,
        patchSize,
        patchSize,
        rotCx - innerR,
        rotCy - innerR,
        innerR * 2,
        innerR * 2
      );
    } else {
      ctx.fillStyle = style.bgFill;
      ctx.fillRect(rotCx - innerR - 2, rotCy - innerR - 2, innerR * 2 + 4, innerR * 2 + 4);
    }

    // Step 3: Redraw crisp horizontal halfway line across the inner center circle
    ctx.strokeStyle = style.lineColor;
    ctx.lineWidth = Math.max(2.5, Math.round(origW * 0.0024));
    ctx.beginPath();
    ctx.moveTo(rotCx - innerR - 2, rotCy);
    ctx.lineTo(rotCx + innerR + 2, rotCy);
    ctx.stroke();

    // Step 4: Composite the upright emblem centered on the halfway line
    const logoCanvas = extractUprightLogoCanvas(img, style, origCx, origCy, innerR);
    const drawSize = logoCanvas.width;
    ctx.drawImage(logoCanvas, rotCx - drawSize / 2, rotCy - drawSize / 2, drawSize, drawSize);
    ctx.restore();
  } catch (err) {
    console.warn('[TacticsPitch] Upright logo overlay skipped:', err);
  }

  return canvas;
}
