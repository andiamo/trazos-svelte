import { writable } from 'svelte/store';
import {
  DEFAULT_ERASE_DURATION_MS,
  DEFAULT_SCALE,
  DEFAULT_VIRTUAL_CANVAS_HEIGHT,
  DEFAULT_VIRTUAL_CANVAS_WIDTH,
  FIXED_STROKE_AT_INIT,
  LOOPING_AT_INIT,
  SINGLE_SHOT_AT_INIT
} from '$lib/andiamo2/parameters';
import { DEFAULT_BRUSH_ID } from '$lib/andiamo2/pinceles';
import MultiMap from '$lib/andiamo/multimap';

export const p = writable(null);
export const canvas = writable(null);
export const currentGesture = writable(null);
export const prevGesture = writable(null);

export const otherGestures = writable([
  new MultiMap(),
  new MultiMap(),
  new MultiMap(),
  new MultiMap()
]);

export const currentRibbon = writable(null);

export const layers = writable([[], [], [], []]);

export const openModals = writable(0);

export const virtualCanvas = writable({
  width: DEFAULT_VIRTUAL_CANVAS_WIDTH,
  height: DEFAULT_VIRTUAL_CANVAS_HEIGHT
});

export const viewport = writable({
  viewWidth: 1200,
  viewHeight: 800,
  panX: 0,
  panY: 0,
  targetPanX: 0,
  targetPanY: 0
});

export const boardActions = writable({
  closeJoinedStroke: null,
  deleteLayer: null,
  setPan: null,
  centerPan: null
});

export const canvasParams = writable({
  brushId: DEFAULT_BRUSH_ID,
  looping: LOOPING_AT_INIT,
  singleShot: SINGLE_SHOT_AT_INIT,
  fixed: FIXED_STROKE_AT_INIT,
  grouping: false,
  joiningActive: false,
  color: [175, 0, 255],
  alpha: 255,
  scale: DEFAULT_SCALE,
  eraseDuration: DEFAULT_ERASE_DURATION_MS,
  layer: 0
});

export function reset() {
  canvasParams.set({
    brushId: DEFAULT_BRUSH_ID,
    looping: LOOPING_AT_INIT,
    singleShot: SINGLE_SHOT_AT_INIT,
    fixed: FIXED_STROKE_AT_INIT,
    grouping: false,
    joiningActive: false,
    color: [175, 0, 255],
    alpha: 255,
    scale: DEFAULT_SCALE,
    eraseDuration: DEFAULT_ERASE_DURATION_MS,
    layer: 0
  });
}
