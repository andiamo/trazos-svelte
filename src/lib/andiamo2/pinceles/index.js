import { PincelAndiamo } from './PincelAndiamo.js';
import {
  PincelAbanico,
  PincelChispa,
  PincelCinta,
  PincelCirculo,
  PincelCuadrados,
  PincelLinea,
  PincelRectangulos
} from './PincelBasicos.js';
import { PincelYellowTail } from './PincelYellowTail.js';

export const DEFAULT_BRUSH_ID = 'andiamo';

export const BUILTIN_BRUSHES = [
  new PincelAndiamo(),
  new PincelLinea(),
  new PincelCinta(),
  new PincelChispa(),
  new PincelCirculo(),
  new PincelYellowTail(),
  new PincelCuadrados(),
  new PincelAbanico(),
  new PincelRectangulos()
];

const BUILTIN_MAP = new Map(BUILTIN_BRUSHES.map((brush) => [brush.id, brush]));
const CUSTOM_MAP = new Map();

export function registerCustomBrushes(prototypes = []) {
  CUSTOM_MAP.clear();
  for (const proto of prototypes) {
    if (proto && proto.id && !BUILTIN_MAP.has(proto.id)) {
      CUSTOM_MAP.set(proto.id, proto);
    }
  }
}

export function createBrushInstance(brushId) {
  const proto =
    BUILTIN_MAP.get(brushId) ||
    CUSTOM_MAP.get(brushId) ||
    BUILTIN_MAP.get(DEFAULT_BRUSH_ID);
  return proto.nuevoPincel();
}

export function getBrushMetadata(brushId) {
  const proto =
    BUILTIN_MAP.get(brushId) ||
    CUSTOM_MAP.get(brushId) ||
    BUILTIN_MAP.get(DEFAULT_BRUSH_ID);
  return {
    id: proto.id,
    nombre: proto.nombre,
    nombreEn: proto.nombreEn,
    descripcion: proto.descripcion,
    descripcionEn: proto.descripcionEn,
    teclas: proto.teclas || []
  };
}
