import { Pincel, distintos } from './pinceles/Pincel.js';
import { Toque } from './trazos.js';

export const MAX_CUSTOM_BRUSH_CODE_LENGTH = 16000;

const FORBIDDEN_PATTERNS = [
  { pattern: /\b(window|document|globalThis|self|top|parent|frames)\b/, reason: 'Acceso al DOM o contexto global prohibido' },
  { pattern: /\b(fetch|XMLHttpRequest|WebSocket|EventSource|navigator|location|history)\b/, reason: 'Acceso a red o navegación prohibido' },
  { pattern: /\b(localStorage|sessionStorage|indexedDB|cookie)\b/, reason: 'Acceso a almacenamiento del navegador prohibido' },
  { pattern: /\b(eval|Function|Proxy|Reflect|import|require|process)\b/, reason: 'Construcción o carga dinámica de código prohibida' },
  { pattern: /\b(setTimeout|setInterval|requestAnimationFrame)\b/, reason: 'Temporizadores externos prohibidos' },
  { pattern: /\.\s*constructor\b|\[\s*['"`]constructor['"`]\s*\]/, reason: 'Acceso a .constructor prohibido' },
  { pattern: /__proto__|\.\s*prototype\b/, reason: 'Acceso a prototipos prohibido' }
];

const SHADOWED_GLOBALS = [
  'window',
  'document',
  'globalThis',
  'self',
  'top',
  'parent',
  'frames',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'navigator',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'Function',
  'Proxy',
  'Reflect',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'process',
  'require'
];

const SAFE_P5_METHODS = [
  'millis',
  'color',
  'red',
  'green',
  'blue',
  'alpha',
  'lerpColor',
  'fill',
  'noFill',
  'stroke',
  'noStroke',
  'strokeWeight',
  'strokeCap',
  'strokeJoin',
  'rectMode',
  'ellipseMode',
  'colorMode',
  'push',
  'pop',
  'translate',
  'rotate',
  'scale',
  'applyMatrix',
  'resetMatrix',
  'point',
  'line',
  'rect',
  'square',
  'ellipse',
  'circle',
  'arc',
  'triangle',
  'quad',
  'bezier',
  'curve',
  'beginShape',
  'vertex',
  'curveVertex',
  'bezierVertex',
  'endShape',
  'noise',
  'noiseSeed',
  'map',
  'constrain',
  'dist',
  'lerp',
  'norm',
  'mag',
  'abs',
  'ceil',
  'floor',
  'round',
  'min',
  'max',
  'pow',
  'sqrt',
  'sq',
  'sin',
  'cos',
  'tan',
  'atan2',
  'radians',
  'degrees'
];

const SAFE_P5_CONSTANTS = [
  'PI',
  'TWO_PI',
  'HALF_PI',
  'QUARTER_PI',
  'TAU',
  'CENTER',
  'CORNER',
  'CORNERS',
  'RADIUS',
  'ROUND',
  'SQUARE',
  'PROJECT',
  'MITER',
  'BEVEL',
  'POINTS',
  'LINES',
  'TRIANGLES',
  'TRIANGLE_FAN',
  'TRIANGLE_STRIP',
  'QUADS',
  'QUAD_STRIP',
  'CLOSE',
  'RGB',
  'HSB',
  'HSL'
];

const safeP5Cache = new WeakMap();

export function createSafeP5(p5) {
  if (!p5 || typeof p5 !== 'object') return null;
  if (safeP5Cache.has(p5)) return safeP5Cache.get(p5);

  const safe = {
    get width() {
      return Number(p5.width) || 0;
    },
    get height() {
      return Number(p5.height) || 0;
    },
    get frameCount() {
      return Number(p5.frameCount) || 0;
    }
  };

  for (const key of SAFE_P5_CONSTANTS) {
    if (p5[key] !== undefined) {
      safe[key] = p5[key];
    }
  }

  for (const method of SAFE_P5_METHODS) {
    if (typeof p5[method] === 'function') {
      safe[method] = (...args) => p5[method](...args);
    }
  }

  Object.freeze(safe);
  safeP5Cache.set(p5, safe);
  return safe;
}

export function validateBrushCodeStatic(rawCode) {
  if (typeof rawCode !== 'string' || !rawCode.trim()) {
    return { ok: false, error: 'El código del pincel está vacío.' };
  }
  if (rawCode.length > MAX_CUSTOM_BRUSH_CODE_LENGTH) {
    return {
      ok: false,
      error: `El código supera el máximo permitido (${MAX_CUSTOM_BRUSH_CODE_LENGTH} caracteres).`
    };
  }

  const classMatch = rawCode.match(/\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+extends\s+Pincel\b/);
  if (!classMatch) {
    return {
      ok: false,
      error: 'El código debe definir una clase que extienda Pincel: class MiPincel extends Pincel { ... }'
    };
  }

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(rawCode)) {
      return { ok: false, error: rule.reason };
    }
  }

  return { ok: true, className: classMatch[1] };
}

function sanitizeBrushSource(rawCode) {
  return rawCode
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function wrapBrushPrototype(proto) {
  const originalNew = proto.nuevoPincel.bind(proto);
  const wrapInstance = (instance) => {
    let errorCount = 0;
    let disabled = false;
    const rawPintar = instance.pintar.bind(instance);

    instance.nuevoPincel = () => wrapInstance(originalNew());
    instance.pintar = (p5, toques, tinta, escala) => {
      if (disabled) return;
      try {
        const safeP5 = createSafeP5(p5);
        rawPintar(safeP5, toques, tinta, escala);
      } catch (err) {
        errorCount += 1;
        if (errorCount >= 3) {
          disabled = true;
          console.warn(`[trazos-brush] Pincel "${proto.id}" deshabilitado tras errores:`, err);
        }
      }
    };
    return instance;
  };

  return wrapInstance(proto);
}

export function compileCustomBrushClass(rawCode, meta = {}) {
  const staticCheck = validateBrushCodeStatic(rawCode);
  if (!staticCheck.ok) {
    return staticCheck;
  }

  const cleanedCode = sanitizeBrushSource(rawCode);
  const className = staticCheck.className;

  try {
    const fnArgs = ['Pincel', 'distintos', ...SHADOWED_GLOBALS];
    const fnBody = `"use strict";\n${cleanedCode}\nreturn ${className};`;
    // eslint-disable-next-line no-new-func
    const factory = new Function(...fnArgs, fnBody);
    const BrushClass = factory(Pincel, distintos, ...SHADOWED_GLOBALS.map(() => undefined));

    if (typeof BrushClass !== 'function') {
      return { ok: false, error: `No se pudo resolver la clase ${className}.` };
    }

    const id = meta.id || `custom-${Date.now()}`;
    const nombre = meta.nombre || className;
    const descripcion = meta.descripcion || '';

    const rawProto = new BrushClass(id, {
      nombre,
      nombreEn: meta.nombreEn || nombre,
      descripcion,
      descripcionEn: meta.descripcionEn || descripcion,
      teclas: []
    });

    if (!(rawProto instanceof Pincel)) {
      return { ok: false, error: `${className} debe heredar de Pincel.` };
    }

    // Asegura metadatos de la UI aunque el constructor del usuario los omita o sobrescriba.
    rawProto.id = id;
    if (nombre) rawProto.nombre = nombre;
    if (!rawProto.nombreEn) rawProto.nombreEn = rawProto.nombre;
    if (descripcion) rawProto.descripcion = descripcion;
    if (!rawProto.descripcionEn) rawProto.descripcionEn = rawProto.descripcion;

    return {
      ok: true,
      className,
      rawProto,
      proto: wrapBrushPrototype(rawProto)
    };
  } catch (err) {
    return { ok: false, error: `Error al compilar el pincel: ${err.message}` };
  }
}

function createValidatorMockP5() {
  let millisNow = 1000;
  const calls = [];
  const noop = () => {};

  const mock = {
    width: 800,
    height: 600,
    frameCount: 1,
    PI: Math.PI,
    TWO_PI: Math.PI * 2,
    HALF_PI: Math.PI / 2,
    QUARTER_PI: Math.PI / 4,
    TAU: Math.PI * 2,
    CENTER: 'center',
    CORNER: 'corner',
    CORNERS: 'corners',
    RADIUS: 'radius',
    ROUND: 'round',
    SQUARE: 'square',
    PROJECT: 'project',
    MITER: 'miter',
    BEVEL: 'bevel',
    POINTS: 'points',
    LINES: 'lines',
    TRIANGLES: 'triangles',
    TRIANGLE_FAN: 'triangle_fan',
    TRIANGLE_STRIP: 'triangle_strip',
    QUADS: 'quads',
    QUAD_STRIP: 'quad_strip',
    CLOSE: 'close',
    RGB: 'rgb',
    HSB: 'hsb',
    HSL: 'hsl',
    millis: () => millisNow,
    advanceMillis: (ms) => {
      millisNow += ms;
      mock.frameCount += 1;
    },
    color: (r, g, b, a = 255) => ({ r, g, b, a }),
    red: (c) => (c?.r ?? 0),
    green: (c) => (c?.g ?? 0),
    blue: (c) => (c?.b ?? 0),
    alpha: (c) => (c?.a ?? 255),
    lerpColor: (c1, c2, amt) => ({
      r: c1.r + (c2.r - c1.r) * amt,
      g: c1.g + (c2.g - c1.g) * amt,
      b: c1.b + (c2.b - c1.b) * amt,
      a: c1.a + (c2.a - c1.a) * amt
    }),
    fill: noop,
    noFill: noop,
    stroke: noop,
    noStroke: noop,
    strokeWeight: (w) => calls.push(['strokeWeight', w]),
    strokeCap: noop,
    strokeJoin: noop,
    rectMode: noop,
    ellipseMode: noop,
    colorMode: noop,
    push: noop,
    pop: noop,
    translate: (x, y) => calls.push(['translate', x, y]),
    rotate: (a) => calls.push(['rotate', a]),
    scale: (x, y = x) => calls.push(['scale', x, y]),
    applyMatrix: noop,
    resetMatrix: noop,
    point: (x, y) => calls.push(['point', x, y]),
    line: (x1, y1, x2, y2) => calls.push(['line', x1, y1, x2, y2]),
    rect: (x, y, w, h) => calls.push(['rect', x, y, w, h]),
    square: (x, y, s) => calls.push(['square', x, y, s]),
    ellipse: (x, y, w, h) => calls.push(['ellipse', x, y, w, h]),
    circle: (x, y, d) => calls.push(['circle', x, y, d]),
    arc: (x, y, w, h, s, e) => calls.push(['arc', x, y, w, h, s, e]),
    triangle: (x1, y1, x2, y2, x3, y3) => calls.push(['triangle', x1, y1, x2, y2, x3, y3]),
    quad: (...args) => calls.push(['quad', ...args]),
    bezier: (...args) => calls.push(['bezier', ...args]),
    curve: (...args) => calls.push(['curve', ...args]),
    beginShape: noop,
    vertex: (x, y) => calls.push(['vertex', x, y]),
    curveVertex: (x, y) => calls.push(['curveVertex', x, y]),
    bezierVertex: (...args) => calls.push(['bezierVertex', ...args]),
    endShape: noop,
    noise: (x, y = 0, z = 0) => 0.5 + 0.25 * Math.sin(x + y + z),
    noiseSeed: noop,
    map: (v, a, b, c, d) => (b === a ? c : c + ((v - a) / (b - a)) * (d - c)),
    constrain: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
    dist: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
    lerp: (a, b, t) => a + (b - a) * t,
    norm: (v, a, b) => (b === a ? 0 : (v - a) / (b - a)),
    mag: (a, b) => Math.hypot(a, b),
    abs: Math.abs,
    ceil: Math.ceil,
    floor: Math.floor,
    round: Math.round,
    min: Math.min,
    max: Math.max,
    pow: Math.pow,
    sqrt: Math.sqrt,
    sq: (n) => n * n,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    atan2: Math.atan2,
    radians: (d) => (d * Math.PI) / 180,
    degrees: (r) => (r * 180) / Math.PI,
    getCalls: () => calls
  };

  return mock;
}

export function validateBrushContract(rawCode, meta = {}) {
  const checks = [];
  const compiled = compileCustomBrushClass(rawCode, meta);
  if (!compiled.ok) {
    checks.push({ id: 'compile', ok: false, message: compiled.error });
    return { ok: false, error: compiled.error, checks };
  }
  checks.push({ id: 'compile', ok: true, message: 'Sintaxis y sandbox válidos' });

  const { rawProto } = compiled;

  // Prueba 1: nuevoPincel() devuelve instancias independientes
  let b1;
  let b2;
  try {
    b1 = rawProto.nuevoPincel();
    b2 = rawProto.nuevoPincel();
    if (!(b1 instanceof Pincel) || !(b2 instanceof Pincel) || b1 === rawProto || b1 === b2) {
      throw new Error('nuevoPincel() debe devolver una nueva instancia independiente cada vez.');
    }
    checks.push({ id: 'nuevoPincel', ok: true, message: 'nuevoPincel() crea instancias independientes' });
  } catch (err) {
    checks.push({ id: 'nuevoPincel', ok: false, message: err.message });
    return { ok: false, error: err.message, checks };
  }

  const mockP5 = createValidatorMockP5();
  const safeP5 = createSafeP5(mockP5);
  const tinta = mockP5.color(200, 120, 255, 220);
  const zeroAlpha = mockP5.color(200, 120, 255, 0);

  // Prueba 2: Clic de un solo punto
  try {
    b1.pintar(safeP5, [new Toque(120, 140, 0, 0, true, true)], tinta, 1);
    checks.push({ id: 'singlePoint', ok: true, message: 'Soporta clic único (1 toque)' });
  } catch (err) {
    const msg = `Falló con 1 toque: ${err.message}`;
    checks.push({ id: 'singlePoint', ok: false, message: msg });
    return { ok: false, error: msg, checks };
  }

  // Prueba 3: Secuencia Unir + fakeToque duplicado
  const joined = [
    new Toque(40, 60, 0, 0, true, false),
    new Toque(75, 85, 8, 25, false, false),
    new Toque(110, 95, 12, 50, false, true),
    new Toque(220, 180, 0, 220, true, false),
    new Toque(260, 210, 14, 245, false, true),
    new Toque(260, 210, 14, 600, false, false)
  ];
  try {
    b1.pintar(safeP5, joined, tinta, 1.5);
    mockP5.advanceMillis(16);
    b1.pintar(safeP5, joined, tinta, 1.5);
    checks.push({ id: 'joinedAndFake', ok: true, message: 'Soporta Unir y toques duplicados' });
  } catch (err) {
    const msg = `Falló con secuencia Unir / fakeToque: ${err.message}`;
    checks.push({ id: 'joinedAndFake', ok: false, message: msg });
    return { ok: false, error: msg, checks };
  }

  // Prueba 4: escala = 0 y alpha = 0
  try {
    b2.pintar(safeP5, joined, zeroAlpha, 0);
    checks.push({ id: 'zeroBounds', ok: true, message: 'Soporta escala = 0 y opacidad = 0' });
  } catch (err) {
    const msg = `Falló con escala = 0 o alfa = 0: ${err.message}`;
    checks.push({ id: 'zeroBounds', ok: false, message: msg });
    return { ok: false, error: msg, checks };
  }

  // Prueba 5: Coordenadas finitas (sin NaN / Infinity)
  for (const call of mockP5.getCalls()) {
    for (const val of call.slice(1)) {
      if (!Number.isFinite(val)) {
        const msg = `Se generó coordenada inválida (${val}) en ${call[0]}().`;
        checks.push({ id: 'finiteCoords', ok: false, message: msg });
        return { ok: false, error: msg, checks };
      }
    }
  }
  checks.push({ id: 'finiteCoords', ok: true, message: 'Todas las coordenadas son finitas (sin NaN)' });

  return {
    ok: true,
    className: compiled.className,
    proto: compiled.proto,
    checks
  };
}

export const DEFAULT_BRUSH_TEMPLATE = `class PincelBurbujas extends Pincel {
  constructor(id, meta) {
    super(id, meta);
    this.meta = meta;
    this.radios = [];
  }

  nuevoPincel() {
    return new PincelBurbujas(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;

    while (this.radios.length < toques.length) {
      const idx = this.radios.length;
      const t = toques[idx];
      const seed = Math.abs(Math.sin((t.x * 12.9898 + t.y * 78.233 + idx) * 43758.5453));
      this.radios.push(6 + seed * 18);
    }

    const r = p5.red(tinta);
    const g = p5.green(tinta);
    const b = p5.blue(tinta);
    const a = p5.alpha(tinta);

    p5.stroke(r, g, b, a);
    p5.strokeWeight(Math.max(1, 1.5 * escala));
    p5.fill(r, g, b, a * 0.25);

    for (let i = 0; i < toques.length; i++) {
      const toque = toques[i];
      const wobble = 0.8 + 0.4 * p5.noise(i * 0.3 + p5.millis() / 900);
      const d = this.radios[i] * escala * wobble;
      p5.ellipse(toque.x, toque.y, d, d);
    }
  }
}`;
