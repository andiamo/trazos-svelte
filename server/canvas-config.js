export const DEFAULT_VIRTUAL_CANVAS = {
  width: 3600,
  height: 2400
};

export const MIN_VIRTUAL_CANVAS_SIZE = 320;
export const MAX_VIRTUAL_CANVAS_SIZE = 16000;

export function normalizeVirtualCanvasConfig(input) {
  if (!input || typeof input !== 'object') return null;
  const width = Number(input.width);
  const height = Number(input.height);
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < MIN_VIRTUAL_CANVAS_SIZE ||
    width > MAX_VIRTUAL_CANVAS_SIZE ||
    height < MIN_VIRTUAL_CANVAS_SIZE ||
    height > MAX_VIRTUAL_CANVAS_SIZE
  ) {
    return null;
  }
  return { width, height };
}

export function cloneVirtualCanvasConfig(config, fallback = DEFAULT_VIRTUAL_CANVAS) {
  const normalized = normalizeVirtualCanvasConfig(config);
  if (normalized) return normalized;
  return {
    width: fallback.width,
    height: fallback.height
  };
}

export function normalizeRoomName(roomId) {
  if (typeof roomId !== 'string') return '';
  const trimmed = roomId.trim();
  if (!trimmed || trimmed.length > 64) return '';
  return trimmed;
}
