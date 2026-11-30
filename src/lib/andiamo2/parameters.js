export const LAYER_COUNT = 4;
export const MAX_TRAZOS = 1000;
export const MAX_TOQUES = 1000;

export const DEFAULT_VIRTUAL_CANVAS_WIDTH = 3600;
export const DEFAULT_VIRTUAL_CANVAS_HEIGHT = 2400;
export const MIN_VIRTUAL_CANVAS_SIZE = 320;
export const MAX_VIRTUAL_CANVAS_SIZE = 16000;

export const DEFAULT_ERASE_DURATION_MS = 2000;
export const MIN_ERASE_DURATION_MS = 200;
export const MAX_ERASE_DURATION_MS = 12000;

export const DEFAULT_SCALE = 1.0;
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 5.0;

export const DEFAULT_OPACITY = 1.0;
export const DELETE_FADE_MAX_MS = 800;

// Parametros especificos de PincelAndiamo (compatibles con andiamo2)
export const RIBBON_WIDTH = 0.8;
export const SMOOTH_COEFF = 0.7;
export const RIBBON_DETAIL = 5;
export const MIN_POS_CHANGE = 2;
export const NORM_FACTOR = 5;
export const MIN_CTRL_CHANGE = 5;

export const LOOPING_AT_INIT = true;
export const SINGLE_SHOT_AT_INIT = false;
export const FIXED_STROKE_AT_INIT = false;

export const STROKE_COLORS = [
  { css: '#000000', rgb: [0, 0, 0] },
  { css: '#ffffff', rgb: [255, 255, 255] },
  { css: '#ff0000', rgb: [255, 0, 0] },
  { css: '#ff4b00', rgb: [255, 75, 0] },
  { css: '#ffff00', rgb: [255, 255, 0] },
  { css: '#00ff6e', rgb: [0, 255, 110] },
  { css: '#0049ff', rgb: [0, 73, 255] },
  { css: '#af00ff', rgb: [175, 0, 255] }
];
