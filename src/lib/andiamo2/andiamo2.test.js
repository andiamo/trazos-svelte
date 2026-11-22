import test from 'node:test';
import assert from 'node:assert/strict';

import { NumeroInterpolado } from './interpolacion.js';
import { BUILTIN_BRUSHES, createBrushInstance } from './pinceles/index.js';
import { Toque, Trazo } from './trazos.js';

function createMockP5(initialMillis = 1000) {
  let currentMillis = initialMillis;
  const calls = [];

  return {
    width: 1200,
    height: 800,
    CENTER: 'center',
    ROUND: 'round',
    CLOSE: 'close',
    drawingContext: null,
    millis: () => currentMillis,
    setMillis: (m) => {
      currentMillis = m;
    },
    color: (r, g, b, a = 255) => ({ r, g, b, a }),
    red: (c) => c.r,
    green: (c) => c.g,
    blue: (c) => c.b,
    alpha: (c) => c.a,
    noise: (x) => 0.5 + 0.25 * Math.sin(x),
    push: () => {},
    pop: () => {},
    noStroke: () => {},
    noFill: () => {},
    stroke: () => {},
    fill: () => {},
    strokeWeight: () => {},
    strokeCap: () => {},
    rectMode: () => {},
    beginShape: () => {},
    endShape: () => {},
    vertex: () => {},
    point: (x, y) => calls.push(['point', x, y]),
    line: (x1, y1, x2, y2) => calls.push(['line', x1, y1, x2, y2]),
    ellipse: (x, y, w, h) => calls.push(['ellipse', x, y, w, h]),
    rect: (x, y, w, h) => calls.push(['rect', x, y, w, h]),
    quad: (...args) => calls.push(['quad', ...args]),
    getCalls: () => calls
  };
}

test('Trazo.buscarIndice finds matching relative timestamp via binary search', () => {
  const trazo = new Trazo({ pincel: createBrushInstance('linea'), tiempoComienzo: 1000 });
  trazo.agregarUnToque(new Toque(0, 0, 0, 0, true));
  trazo.agregarUnToque(new Toque(10, 10, 5, 100));
  trazo.agregarUnToque(new Toque(20, 20, 5, 250));
  trazo.agregarUnToque(new Toque(30, 30, 5, 500));

  assert.equal(trazo.buscarIndice(0), 0);
  assert.equal(trazo.buscarIndice(99), 0);
  assert.equal(trazo.buscarIndice(100), 1);
  assert.equal(trazo.buscarIndice(249), 1);
  assert.equal(trazo.buscarIndice(250), 2);
  assert.equal(trazo.buscarIndice(900), 3);
});

test('Trazo single-shot mode plays once, fades, and marks itself removed', () => {
  const p5 = createMockP5(1000);
  const trazo = new Trazo({
    pincel: createBrushInstance('linea'),
    repetir: false,
    duracionBorrado: 400,
    tiempoComienzo: 1000
  });
  trazo.agregarUnToque(new Toque(0, 0, 0, 0, true));
  trazo.agregarUnToque(new Toque(50, 50, 10, 200));
  trazo.cerrate(true, 400);

  trazo.dibujate(p5, 1, 1100);
  assert.equal(trazo.removido, false);

  trazo.dibujate(p5, 1, 1300);
  assert.equal(trazo.removido, false);

  trazo.dibujate(p5, 1, 1600);
  assert.equal(trazo.removido, true);
});

test('Trazo manual remover() fades out immediately regardless of loop state', () => {
  const p5 = createMockP5(1000);
  const trazo = new Trazo({
    pincel: createBrushInstance('linea'),
    repetir: false,
    duracionBorrado: 500,
    tiempoComienzo: 1000
  });
  trazo.agregarUnToque(new Toque(0, 0, 0, 0, true));
  trazo.agregarUnToque(new Toque(40, 40, 10, 100));
  trazo.cerrate(false, 500);

  trazo.remover(10000);
  trazo.dibujate(p5, 1, 10200);
  assert.equal(trazo.removido, false);

  trazo.dibujate(p5, 1, 10600);
  assert.equal(trazo.removido, true);
});

test('NumeroInterpolado converges smoothly toward target', () => {
  const num = new NumeroInterpolado(0);
  num.establecerObjetivo(1);
  assert.equal(num.interpolando, true);

  for (let i = 0; i < 120; i++) {
    num.actualizar();
  }
  assert.equal(num.valor, 1);
  assert.equal(num.interpolando, false);
});

test('All 9 built-in brushes satisfy edge-case contract without throwing or NaN', () => {
  assert.equal(BUILTIN_BRUSHES.length, 9);

  for (const proto of BUILTIN_BRUSHES) {
    const p5 = createMockP5(1000);
    const b1 = proto.nuevoPincel();
    const b2 = proto.nuevoPincel();
    assert.notEqual(b1, proto);
    assert.notEqual(b1, b2);

    const tinta = p5.color(200, 100, 50, 200);
    const zeroAlpha = p5.color(200, 100, 50, 0);

    // 1. Single point
    b1.pintar(p5, [new Toque(100, 100, 0, 0, true, true)], tinta, 1);

    // 2. Duplicate coordinates (fakeToque) + joined multi-stroke (Unir)
    const joined = [
      new Toque(10, 10, 0, 0, true, false),
      new Toque(20, 25, 8, 20, false, false),
      new Toque(35, 40, 10, 40, false, true),
      new Toque(120, 130, 0, 200, true, false),
      new Toque(140, 150, 12, 220, false, true),
      new Toque(140, 150, 12, 600, false, false)
    ];
    b1.pintar(p5, joined, tinta, 1.5);

    // 3. Zero scale & zero alpha
    b2.pintar(p5, joined, zeroAlpha, 0);

    for (const call of p5.getCalls()) {
      for (const val of call.slice(1)) {
        assert.ok(Number.isFinite(val), `Brush ${proto.id} emitted non-finite coordinate: ${val}`);
      }
    }
  }
});
