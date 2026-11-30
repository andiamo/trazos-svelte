import { Pincel } from './Pincel.js';

export class PincelYellowTail extends Pincel {
  constructor(
    id = 'yellowtail',
    meta = {
      nombre: 'YellowTail',
      nombreEn: 'YellowTail',
      descripcion: 'Cinta cinética que avanza continuamente (Golan Levin)',
      descripcionEn: 'Kinetic ribbon advancing continuously (Golan Levin)',
      teclas: ['Y', 'y']
    }
  ) {
    super(id, meta);
    this.meta = meta;
    this.animarOpacidad = false;

    this.damp = 5.0;
    this.dampInv = 1.0 / this.damp;
    this.damp1 = this.damp - 1;

    this.capacity = 600;
    this.path = Array.from({ length: this.capacity }, () => ({ x: 0, y: 0, p: 0 }));
    this.polygons = Array.from({ length: this.capacity }, () => ({
      xpoints: [0, 0, 0, 0],
      ypoints: [0, 0, 0, 0]
    }));
    this.crosses = new Int32Array(this.capacity);

    this.nPoints = 0;
    this.nPolys = 0;
    this.jumpDx = 0;
    this.jumpDy = 0;
    this.exists = false;
    this.INIT_TH = 14;
    this.thickness = this.INIT_TH;
    this.minMove = 3;
    this.closed = false;
    this.w = 1200;
    this.h = 800;
  }

  nuevoPincel() {
    return new PincelYellowTail(this.id, this.meta);
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;

    this.w = p5._virtualWidth || p5.width || 1200;
    this.h = p5._virtualHeight || p5.height || 800;
    this.thickness = this.INIT_TH * escala;

    if (this.nPoints < toques.length) {
      for (let i = this.nPoints; i < toques.length; i++) {
        if (this.distToLast(toques[i].x, toques[i].y) > this.minMove) {
          this.addPoint(toques[i].x, toques[i].y);
          this.smooth();
          this.compile();
        }
      }
      if (toques[toques.length - 1].ultimo) {
        this.closed = true;
      }
    }

    if (this.closed) {
      this.advanceGesture();
    }

    if (this.nPolys > 0) {
      this.render(p5, tinta);
    }
  }

  advanceGesture() {
    if (this.exists && this.nPoints > 0) {
      const nPts1 = this.nPoints - 1;
      for (let i = nPts1; i > 0; i--) {
        this.path[i].x = this.path[i - 1].x;
        this.path[i].y = this.path[i - 1].y;
      }
      this.path[0].x = this.path[nPts1].x - this.jumpDx;
      this.path[0].y = this.path[nPts1].y - this.jumpDy;
      this.compile();
    }
  }

  addPoint(x, y) {
    if (this.nPoints >= this.capacity) return;
    const v = this.distToLast(x, y);
    const p = this.getPressureFromVelocity(v);
    const pt = this.path[this.nPoints++];
    pt.x = x;
    pt.y = y;
    pt.p = p;

    if (this.nPoints > 1) {
      this.exists = true;
      this.jumpDx = this.path[this.nPoints - 1].x - this.path[0].x;
      this.jumpDy = this.path[this.nPoints - 1].y - this.path[0].y;
    }
  }

  getPressureFromVelocity(v) {
    const scale = 18;
    const minP = 0.02;
    const oldP = this.nPoints > 0 ? this.path[this.nPoints - 1].p : 0;
    return (minP + Math.max(0, 1.0 - v / scale) + this.damp1 * oldP) * this.dampInv;
  }

  distToLast(ix, iy) {
    if (this.nPoints > 0) {
      const v = this.path[this.nPoints - 1];
      const dx = v.x - ix;
      const dy = v.y - iy;
      return Math.sqrt(dx * dx + dy * dy);
    }
    return 30;
  }

  smooth() {
    const weight = 18;
    const scale = 1.0 / (weight + 2);
    const nPointsMinusTwo = this.nPoints - 2;
    for (let i = 1; i < nPointsMinusTwo; i++) {
      const lower = this.path[i - 1];
      const center = this.path[i];
      const upper = this.path[i + 1];
      center.x = (lower.x + weight * center.x + upper.x) * scale;
      center.y = (lower.y + weight * center.y + upper.y) * scale;
    }
  }

  compile() {
    if (!this.exists || this.nPoints < 2) return;
    this.nPolys = 0;

    const w = Math.max(1, this.w);
    const h = Math.max(1, this.h);
    const nPathPoints = this.nPoints - 1;
    const lastPolyIndex = nPathPoints - 1;
    const npm1finv = 1.0 / Math.max(1, nPathPoints - 1);

    let p0 = this.path[0];
    let p1 = this.path[1];
    const radius0 = p0.p * this.thickness;
    const dx01 = p1.x - p0.x;
    const dy01 = p1.y - p0.y;
    let hp01 = Math.sqrt(dx01 * dx01 + dy01 * dy01);
    if (hp01 === 0) hp01 = 0.0001;
    const co01 = (radius0 * dx01) / hp01;
    const si01 = (radius0 * dy01) / hp01;
    let ax = p0.x - si01;
    let ay = p0.y + co01;
    let bx = p0.x + si01;
    let by = p0.y - co01;

    const LC = 20;
    const RC = w - LC;
    const TC = 20;
    const BC = h - TC;
    const mint = 0.618;
    const tapow = 0.4;

    for (let i = 1; i < nPathPoints; i++) {
      const taper = Math.pow((lastPolyIndex - i) * npm1finv, tapow);
      p0 = this.path[i - 1];
      p1 = this.path[i];
      const p2 = this.path[i + 1];
      const p1x = p1.x;
      const p1y = p1.y;
      const radius1 = Math.max(mint, taper * p1.p * this.thickness);

      const dx02 = p2.x - p0.x;
      const dy02 = p2.y - p0.y;
      let hp02 = Math.sqrt(dx02 * dx02 + dy02 * dy02);
      if (hp02 !== 0) hp02 = radius1 / hp02;
      const co02 = dx02 * hp02;
      const si02 = dy02 * hp02;

      const axip = ax | 0;
      const ayip = ay | 0;
      let axi = axip < 0 ? w - (-axip % w) : axip % w;
      const axid = axi - axip;
      let ayi = ayip < 0 ? h - (-ayip % h) : ayip % h;
      const ayid = ayi - ayip;

      const apoly = this.polygons[this.nPolys++];
      const xpts = apoly.xpoints;
      const ypts = apoly.ypoints;
      const cx = p1x + si02;
      const dx = p1x - si02;
      const cy = p1y - co02;
      const dy = p1y + co02;

      xpts[0] = axi = axid + axip;
      const bxi = (xpts[1] = axid + (bx | 0));
      const cxi = (xpts[2] = axid + (cx | 0));
      const dxi = (xpts[3] = axid + (dx | 0));

      ypts[0] = ayi = ayid + ayip;
      const byi = (ypts[1] = ayid + (by | 0));
      const cyi = (ypts[2] = ayid + (cy | 0));
      const dyi = (ypts[3] = ayid + (dy | 0));

      let cr = 0;
      if (axi <= LC || bxi <= LC || cxi <= LC || dxi <= LC) cr |= 1;
      if (axi >= RC || bxi >= RC || cxi >= RC || dxi >= RC) cr |= 2;
      if (ayi <= TC || byi <= TC || cyi <= TC || dyi <= TC) cr |= 4;
      if (ayi >= BC || byi >= BC || cyi >= BC || dyi >= BC) cr |= 8;
      this.crosses[i] = cr;

      ax = dx;
      ay = dy;
      bx = cx;
      by = cy;
    }

    const pLast = this.path[nPathPoints];
    const apoly = this.polygons[this.nPolys++];
    apoly.xpoints[0] = ax | 0;
    apoly.xpoints[1] = bx | 0;
    apoly.xpoints[2] = pLast.x | 0;
    apoly.xpoints[3] = pLast.x | 0;
    apoly.ypoints[0] = ay | 0;
    apoly.ypoints[1] = by | 0;
    apoly.ypoints[2] = pLast.y | 0;
    apoly.ypoints[3] = pLast.y | 0;
  }

  render(p5, tinta) {
    const r = Math.round(p5.red(tinta));
    const g = Math.round(p5.green(tinta));
    const b = Math.round(p5.blue(tinta));
    const a = Math.max(0, Math.min(1, p5.alpha(tinta) / 255));
    if (a <= 0) return;

    const ctx = p5.drawingContext;
    const w = this.w;
    const h = this.h;

    if (ctx) {
      ctx.save();
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
      ctx.beginPath();
      for (let i = 0; i < this.nPolys; i++) {
        const p = this.polygons[i];
        const xpts = p.xpoints;
        const ypts = p.ypoints;
        ctx.moveTo(xpts[0], ypts[0]);
        ctx.lineTo(xpts[1], ypts[1]);
        ctx.lineTo(xpts[2], ypts[2]);
        ctx.lineTo(xpts[3], ypts[3]);
        ctx.closePath();

        const cr = this.crosses[i];
        if (cr > 0) {
          if ((cr & 3) > 0) {
            ctx.moveTo(xpts[0] + w, ypts[0]);
            ctx.lineTo(xpts[1] + w, ypts[1]);
            ctx.lineTo(xpts[2] + w, ypts[2]);
            ctx.lineTo(xpts[3] + w, ypts[3]);
            ctx.closePath();

            ctx.moveTo(xpts[0] - w, ypts[0]);
            ctx.lineTo(xpts[1] - w, ypts[1]);
            ctx.lineTo(xpts[2] - w, ypts[2]);
            ctx.lineTo(xpts[3] - w, ypts[3]);
            ctx.closePath();
          }
          if ((cr & 12) > 0) {
            ctx.moveTo(xpts[0], ypts[0] + h);
            ctx.lineTo(xpts[1], ypts[1] + h);
            ctx.lineTo(xpts[2], ypts[2] + h);
            ctx.lineTo(xpts[3], ypts[3] + h);
            ctx.closePath();

            ctx.moveTo(xpts[0], ypts[0] - h);
            ctx.lineTo(xpts[1], ypts[1] - h);
            ctx.lineTo(xpts[2], ypts[2] - h);
            ctx.lineTo(xpts[3], ypts[3] - h);
            ctx.closePath();
          }
        }
      }
      ctx.fill();
      ctx.restore();
    } else {
      p5.noStroke();
      p5.fill(tinta);
      for (let i = 0; i < this.nPolys; i++) {
        const p = this.polygons[i];
        p5.quad(
          p.xpoints[0], p.ypoints[0],
          p.xpoints[1], p.ypoints[1],
          p.xpoints[2], p.ypoints[2],
          p.xpoints[3], p.ypoints[3]
        );
      }
    }
  }
}
