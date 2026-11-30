import {
  DEFAULT_VIRTUAL_CANVAS_HEIGHT,
  DEFAULT_VIRTUAL_CANVAS_WIDTH,
  MAX_VIRTUAL_CANVAS_SIZE,
  MIN_VIRTUAL_CANVAS_SIZE
} from './parameters.js';

export function normalizeVirtualCanvas(input, fallback = {
  width: DEFAULT_VIRTUAL_CANVAS_WIDTH,
  height: DEFAULT_VIRTUAL_CANVAS_HEIGHT
}) {
  const fbW = Number.isFinite(fallback?.width) ? fallback.width : DEFAULT_VIRTUAL_CANVAS_WIDTH;
  const fbH = Number.isFinite(fallback?.height) ? fallback.height : DEFAULT_VIRTUAL_CANVAS_HEIGHT;
  const rawW = Number(input?.width);
  const rawH = Number(input?.height);

  const width = Number.isInteger(rawW)
    ? Math.max(MIN_VIRTUAL_CANVAS_SIZE, Math.min(MAX_VIRTUAL_CANVAS_SIZE, rawW))
    : fbW;
  const height = Number.isInteger(rawH)
    ? Math.max(MIN_VIRTUAL_CANVAS_SIZE, Math.min(MAX_VIRTUAL_CANVAS_SIZE, rawH))
    : fbH;

  return { width, height };
}

export function getPanBounds(viewWidth, viewHeight, virtualWidth, virtualHeight) {
  const vw = Math.max(1, Number(viewWidth) || 1);
  const vh = Math.max(1, Number(viewHeight) || 1);
  const cw = Math.max(1, Number(virtualWidth) || vw);
  const ch = Math.max(1, Number(virtualHeight) || vh);

  let minX;
  let maxX;
  if (cw <= vw) {
    minX = (cw - vw) * 0.5;
    maxX = minX;
  } else {
    minX = 0;
    maxX = cw - vw;
  }

  let minY;
  let maxY;
  if (ch <= vh) {
    minY = (ch - vh) * 0.5;
    maxY = minY;
  } else {
    minY = 0;
    maxY = ch - vh;
  }

  return { minX, maxX, minY, maxY };
}

export function clampPan(panX, panY, viewWidth, viewHeight, virtualWidth, virtualHeight) {
  const bounds = getPanBounds(viewWidth, viewHeight, virtualWidth, virtualHeight);
  const x = Number.isFinite(panX) ? panX : bounds.minX;
  const y = Number.isFinite(panY) ? panY : bounds.minY;
  return {
    panX: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    panY: Math.max(bounds.minY, Math.min(bounds.maxY, y))
  };
}

export function centerPan(viewWidth, viewHeight, virtualWidth, virtualHeight) {
  const vw = Math.max(1, Number(viewWidth) || 1);
  const vh = Math.max(1, Number(viewHeight) || 1);
  const cw = Math.max(1, Number(virtualWidth) || vw);
  const ch = Math.max(1, Number(virtualHeight) || vh);
  return clampPan((cw - vw) * 0.5, (ch - vh) * 0.5, vw, vh, cw, ch);
}

export function screenToCanvas(sx, sy, panX = 0, panY = 0) {
  return {
    x: Math.round(sx + panX),
    y: Math.round(sy + panY)
  };
}
