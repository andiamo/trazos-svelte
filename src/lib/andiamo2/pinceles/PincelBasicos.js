import { distintos, Pincel } from './Pincel.js';

export class PincelLinea extends Pincel {
  constructor(
    id = 'linea',
    meta = {
      nombre: 'Línea',
      nombreEn: 'Line',
      descripcion: 'Trazo continuo de línea simple',
      descripcionEn: 'Simple continuous line stroke',
      teclas: ['W', 'w']
    }
  ) {
    super(id, meta);
    this.meta = meta;
  }

  nuevoPincel() {
    return new PincelLinea(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    p5.stroke(tinta);
    p5.strokeWeight(escala);
    p5.noFill();

    if (toques.length === 1) {
      p5.point(toques[0].x, toques[0].y);
      return;
    }

    let ptoque = null;
    for (const toque of toques) {
      if (distintos(ptoque, toque) && !toque.primero) {
        p5.line(ptoque.x, ptoque.y, toque.x, toque.y);
      }
      ptoque = toque;
    }
  }
}

export class PincelCinta extends Pincel {
  constructor(
    id = 'cinta',
    meta = {
      nombre: 'Cinta',
      nombreEn: 'Ribbon',
      descripcion: 'Cinta de grosor dinámico según velocidad',
      descripcionEn: 'Velocity-sensitive dynamic ribbon',
      teclas: ['E', 'e']
    }
  ) {
    super(id, meta);
    this.meta = meta;
  }

  nuevoPincel() {
    return new PincelCinta(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    p5.noStroke();
    p5.fill(tinta);

    let left = [];
    let right = [];
    let w = 0;
    let ptoque = null;

    const flushStrip = () => {
      if (left.length < 2) {
        left = [];
        right = [];
        return;
      }
      p5.beginShape();
      for (let i = 0; i < left.length; i++) {
        p5.vertex(left[i].x, left[i].y);
      }
      for (let i = right.length - 1; i >= 0; i--) {
        p5.vertex(right[i].x, right[i].y);
      }
      p5.endShape(p5.CLOSE);
      left = [];
      right = [];
    };

    for (const toque of toques) {
      if (toque.primero) {
        flushStrip();
        w = 0;
        left.push({ x: toque.x, y: toque.y });
        right.push({ x: toque.x, y: toque.y });
      } else if (distintos(ptoque, toque)) {
        const dx = toque.x - ptoque.x;
        const dy = toque.y - ptoque.y;
        const d2 = Math.sqrt(dx * dx + dy * dy);
        let nx = 0;
        let ny = 0;
        if (!toque.ultimo && d2 > 0.001) {
          nx = dy / d2;
          ny = -dx / d2;
        }
        w = 0.9 * w + 0.1 * toque.p;
        left.push({ x: toque.x + nx * w * escala, y: toque.y + ny * w * escala });
        right.push({ x: toque.x - nx * w * escala, y: toque.y - ny * w * escala });
      }
      ptoque = toque;
    }
    flushStrip();
  }
}

export class PincelChispa extends Pincel {
  constructor(
    id = 'chispa',
    meta = {
      nombre: 'Chispa',
      nombreEn: 'Spark',
      descripcion: 'Segmento luminoso en la punta del trazo',
      descripcionEn: 'Luminous tip segment following the stroke',
      teclas: ['R', 'r']
    }
  ) {
    super(id, meta);
    this.meta = meta;
  }

  nuevoPincel() {
    return new PincelChispa(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    if (toques.length > 1) {
      const toque = toques[toques.length - 1];
      const ptoque = toques[toques.length - 2];
      if (!toque.primero) {
        const r = Math.max(0.5, 2 * toque.p * escala);
        p5.strokeCap(p5.ROUND);
        p5.stroke(tinta);
        p5.noFill();
        p5.strokeWeight(r);
        p5.line(ptoque.x, ptoque.y, toque.x, toque.y);
        return;
      }
    }
    p5.noStroke();
    p5.fill(tinta);
    const toque = toques[toques.length - 1];
    const r = 5 * escala;
    p5.ellipse(toque.x, toque.y, r, r);
  }
}

export class PincelCirculo extends Pincel {
  constructor(
    id = 'circulo',
    meta = {
      nombre: 'Círculo',
      nombreEn: 'Circle',
      descripcion: 'Círculo móvil con tamaño orgánico (noise)',
      descripcionEn: 'Moving circle with organic noise size',
      teclas: ['T', 't']
    }
  ) {
    super(id, meta);
    this.meta = meta;
    this.offset = Math.random() * 10;
  }

  nuevoPincel() {
    return new PincelCirculo(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    p5.noStroke();
    p5.fill(tinta);
    const toque = toques[toques.length - 1];
    const r = 20 * escala * p5.noise(this.offset + p5.millis() / 2500.0);
    p5.ellipse(toque.x, toque.y, r, r);
  }
}

export class PincelCuadrados extends Pincel {
  constructor(
    id = 'cuadrados',
    meta = {
      nombre: 'Cuadros',
      nombreEn: 'Squares',
      descripcion: 'Cuadrado móvil con tamaño orgánico (noise)',
      descripcionEn: 'Moving square with organic noise size',
      teclas: ['U', 'u']
    }
  ) {
    super(id, meta);
    this.meta = meta;
    this.offset = Math.random() * 10;
  }

  nuevoPincel() {
    return new PincelCuadrados(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    p5.rectMode(p5.CENTER);
    p5.noStroke();
    p5.fill(tinta);
    const toque = toques[toques.length - 1];
    const r = 20 * escala * p5.noise(this.offset + p5.millis() / 2500.0);
    p5.rect(toque.x, toque.y, r, r);
  }
}

export class PincelAbanico extends Pincel {
  constructor(
    id = 'abanico',
    meta = {
      nombre: 'Abanico',
      nombreEn: 'Fan',
      descripcion: 'Líneas radiales desde el inicio del trazo',
      descripcionEn: 'Radial fan lines from each stroke origin',
      teclas: ['I', 'i']
    }
  ) {
    super(id, meta);
    this.meta = meta;
  }

  nuevoPincel() {
    return new PincelAbanico(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    p5.stroke(tinta);
    p5.strokeWeight(escala);
    p5.noFill();
    let ptoque = null;
    let xc = 0;
    let yc = 0;
    for (const toque of toques) {
      if (toque.primero) {
        xc = toque.x;
        yc = toque.y;
      } else if (distintos(ptoque, toque)) {
        p5.line(xc, yc, toque.x, toque.y);
      }
      ptoque = toque;
    }
  }
}

export class PincelRectangulos extends Pincel {
  constructor(
    id = 'rectangulos',
    meta = {
      nombre: 'Rects',
      nombreEn: 'Rects',
      descripcion: 'Rectángulo extendido del inicio al fin del trazo',
      descripcionEn: 'Rectangle stretched from stroke start to end',
      teclas: ['O', 'o']
    }
  ) {
    super(id, meta);
    this.meta = meta;
  }

  nuevoPincel() {
    return new PincelRectangulos(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;
    p5.fill(tinta);
    p5.noStroke();
    let toque0 = null;
    for (const toque of toques) {
      if (toque.primero) {
        toque0 = toque;
      }
      if (toque.ultimo && toque0) {
        const dx = toque.x - toque0.x;
        const dy = toque.y - toque0.y;
        const d2 = Math.sqrt(dx * dx + dy * dy);
        if (d2 > 0.001) {
          const nx = dy / d2;
          const ny = -dx / d2;
          p5.quad(
            toque0.x + nx * escala, toque0.y + ny * escala,
            toque.x + nx * escala, toque.y + ny * escala,
            toque.x - nx * escala, toque.y - ny * escala,
            toque0.x - nx * escala, toque0.y - ny * escala
          );
        }
      }
    }
  }
}
