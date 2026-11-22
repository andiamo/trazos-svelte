import { BSpline } from '../../andiamo/splines.js';
import {
  MIN_CTRL_CHANGE,
  MIN_POS_CHANGE,
  NORM_FACTOR,
  RIBBON_DETAIL,
  RIBBON_WIDTH,
  SMOOTH_COEFF
} from '../parameters.js';
import { Pincel } from './Pincel.js';

export class PincelAndiamo extends Pincel {
  constructor(
    id = 'andiamo',
    meta = {
      nombre: 'Andiamo',
      nombreEn: 'Andiamo',
      descripcion: 'Cinta spline suave clásica de Andiamo',
      descripcionEn: 'Classic smooth Andiamo B-spline ribbon',
      teclas: ['Q', 'q']
    }
  ) {
    super(id, meta);
    this.meta = meta;
    this.initRibbons();
    this.quads = [];
    this.quadCount = [];
    this.pendingBreak = false;
  }

  nuevoPincel() {
    return new PincelAndiamo(this.id, this.meta);
  }

  initRibbons() {
    this.ribbonDetail = RIBBON_DETAIL;
    this.nControl = 0;
    this.lspline = new BSpline(true);
    this.rspline = new BSpline(true);
    this.ribbonsWidth = (0.7 + 0.6 * Math.random()) * RIBBON_WIDTH;

    this.oldX = 0;
    this.oldY = 0;
    this.oldZ = 0;
    this.newX = 0;
    this.newY = 0;
    this.newZ = 0;
    this.oldVel = 0;
    this.newVel = 0;
    this.pX0 = 0;
    this.pY0 = 0;
    this.pX = 0;
    this.pY = 0;

    this.Sid1Point0 = { x: 0, y: 0, z: 0 };
    this.Sid1Point1 = { x: 0, y: 0, z: 0 };
    this.Sid2Point0 = { x: 0, y: 0, z: 0 };
    this.Sid2Point1 = { x: 0, y: 0, z: 0 };
  }

  pintar(p5, toques, tinta, escala) {
    if (!toques || toques.length === 0) return;

    if (this.quadCount.length < toques.length) {
      for (let i = this.quadCount.length; i < toques.length; i++) {
        this.addPointToRibbon(p5, toques[i].x, toques[i].y, escala, toques[i].primero);
        this.quadCount.push(this.quads.length);
      }
    }

    const totalQuads = this.quadCount[toques.length - 1] || 0;
    if (totalQuads <= 0) return;

    const r = Math.round(p5.red(tinta));
    const g = Math.round(p5.green(tinta));
    const b = Math.round(p5.blue(tinta));
    const a = Math.max(0, Math.min(1, p5.alpha(tinta) / 255));
    if (a <= 0) return;

    const ctx = p5.drawingContext;
    if (ctx) {
      ctx.save();
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
      let stretchStart = 0;
      while (stretchStart < totalQuads) {
        let stretchEnd = stretchStart + 1;
        while (stretchEnd < totalQuads && !this.quads[stretchEnd].breakBefore) {
          stretchEnd++;
        }
        this.drawStretchCtx(ctx, stretchStart, stretchEnd);
        stretchStart = stretchEnd;
      }
      ctx.restore();
    } else {
      p5.noStroke();
      p5.fill(tinta);
      for (let i = 0; i < totalQuads; i++) {
        const q = this.quads[i];
        p5.quad(q.x[0], q.y[0], q.x[1], q.y[1], q.x[2], q.y[2], q.x[3], q.y[3]);
      }
    }
  }

  drawStretchCtx(ctx, startIdx, endIdx) {
    const first = this.quads[startIdx];
    ctx.beginPath();
    ctx.moveTo(first.x[0], first.y[0]);
    for (let i = startIdx; i < endIdx; i++) {
      const q = this.quads[i];
      ctx.lineTo(q.x[3], q.y[3]);
    }
    for (let i = endIdx - 1; i >= startIdx; i--) {
      const q = this.quads[i];
      ctx.lineTo(q.x[2], q.y[2]);
    }
    ctx.lineTo(first.x[1], first.y[1]);
    ctx.closePath();
    ctx.fill();
  }

  addPointToRibbon(p5, x, y, escala, starting) {
    this.pX = x;
    this.pY = y;

    if (starting) {
      this.pX0 = this.pX;
      this.pY0 = this.pY;
      this.nControl = 0;
      this.pendingBreak = true;
      return;
    }

    if (
      Math.abs(this.pX - this.pX0) < MIN_POS_CHANGE &&
      Math.abs(this.pY - this.pY0) < MIN_POS_CHANGE
    ) {
      return;
    }
    this.pX0 = this.pX;
    this.pY0 = this.pY;

    if (this.nControl === 4) {
      this.lspline.shiftBSplineCPoints();
      this.rspline.shiftBSplineCPoints();
    } else {
      const p1 = { x: this.pX, y: this.pY, z: 0 };
      const p0 = { x: this.pX0, y: this.pY0, z: 0 };
      const p10 = { x: p0.x - p1.x, y: p0.y - p1.y, z: 0 };
      const p_1 = { x: p0.x + p10.x, y: p0.y + p10.y, z: 0 };
      const p_2 = { x: p_1.x + p10.x, y: p_1.y + p10.y, z: 0 };

      this.lspline.setCPoint(0, p_2);
      this.lspline.setCPoint(1, p_1);
      this.lspline.setCPoint(2, p0);
      this.lspline.setCPoint(3, p1);

      this.rspline.setCPoint(0, p_2);
      this.rspline.setCPoint(1, p_1);
      this.rspline.setCPoint(2, p0);
      this.rspline.setCPoint(3, p1);

      this.newX = this.pX;
      this.newY = this.pY;
      this.newZ = 0;
      this.nControl = 4;
    }

    this.oldX = this.newX;
    this.oldY = this.newY;
    this.oldZ = this.newZ;
    this.newX = SMOOTH_COEFF * this.oldX + (1 - SMOOTH_COEFF) * this.pX;
    this.newY = SMOOTH_COEFF * this.oldY + (1 - SMOOTH_COEFF) * this.pY;
    this.newZ = 0;

    const dX = this.newX - this.oldX;
    const dY = this.newY - this.oldY;
    const dZ = this.newZ - this.oldZ;

    const nX = +dY;
    const nY = -dX;
    const nZ = 0;

    const nor = { x: nX, y: nY, z: nZ };
    this.oldVel = this.newVel;
    const l = Math.sqrt(dX * dX + dY * dY + dZ * dZ);
    const mapped = 1 + (Math.min(Math.max(l, 0), 100) / 100) * (NORM_FACTOR + 0.1 - 1);
    this.newVel = (escala * this.ribbonsWidth) / mapped;

    this.addControlPoint(this.lspline, this.newX, this.newY, this.newZ, nor, +this.newVel);
    this.addControlPoint(this.rspline, this.newX, this.newY, this.newZ, nor, -this.newVel);

    this.addRibbonStretch(this.lspline, this.rspline);
  }

  addControlPoint(spline, newX, newY, newZ, nor, vel) {
    let addCP = true;
    const cp1 = {
      x: newX - vel * nor.x,
      y: newY - vel * nor.y,
      z: newZ - vel * nor.z
    };
    if (this.nControl > 1) {
      const cp0 = { x: 0, y: 0, z: 0 };
      spline.getCPoint(this.nControl - 2, cp0);
      const dx = cp1.x - cp0.x;
      const dy = cp1.y - cp0.y;
      const dz = cp1.z - cp0.z;
      addCP = Math.sqrt(dx * dx + dy * dy + dz * dz) > MIN_CTRL_CHANGE;
    }
    if (addCP) {
      spline.setCPoint(this.nControl - 1, cp1);
      return true;
    }
    return false;
  }

  evalSpline(spline, t, out) {
    spline.evalPoint(t);
    out.x = spline.pt[0];
    out.y = spline.pt[1];
    out.z = spline.pt[2];
  }

  addRibbonStretch(spline1, spline2) {
    this.evalSpline(spline1, 0, this.Sid1Point1);
    this.evalSpline(spline2, 0, this.Sid2Point1);

    for (let ti = 1; ti <= 10; ti++) {
      if (ti % this.ribbonDetail === 0) {
        const t = 0.1 * ti;

        this.Sid1Point0.x = this.Sid1Point1.x;
        this.Sid1Point0.y = this.Sid1Point1.y;
        this.Sid2Point0.x = this.Sid2Point1.x;
        this.Sid2Point0.y = this.Sid2Point1.y;

        this.evalSpline(spline1, t, this.Sid1Point1);
        this.evalSpline(spline2, t, this.Sid2Point1);

        this.quads.push({
          breakBefore: this.pendingBreak,
          x: [this.Sid1Point0.x, this.Sid2Point0.x, this.Sid2Point1.x, this.Sid1Point1.x],
          y: [this.Sid1Point0.y, this.Sid2Point0.y, this.Sid2Point1.y, this.Sid1Point1.y]
        });
        this.pendingBreak = false;
      }
    }
  }
}
