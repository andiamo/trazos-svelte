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

const BRUSH_MAP = new Map(BUILTIN_BRUSHES.map((brush) => [brush.id, brush]));

export function createBrushInstance(brushId) {
  const proto = BRUSH_MAP.get(brushId) || BRUSH_MAP.get(DEFAULT_BRUSH_ID);
  return proto.nuevoPincel();
}

export function getBrushMetadata(brushId) {
  const proto = BRUSH_MAP.get(brushId) || BRUSH_MAP.get(DEFAULT_BRUSH_ID);
  return {
    id: proto.id,
    nombre: proto.nombre,
    nombreEn: proto.nombreEn,
    descripcion: proto.descripcion,
    descripcionEn: proto.descripcionEn,
    teclas: proto.teclas
  };
}
