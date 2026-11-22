import { NumeroInterpolado } from './interpolacion.js';

export class CapaDibujo {
  constructor(indice) {
    this.indice = indice;
    this.trazos = [];
    this.opacidad = new NumeroInterpolado(1);
  }

  agregarTrazo(trazo, maxTrazos = 1000) {
    if (this.trazos.length >= maxTrazos) {
      this.trazos.shift();
    }
    this.trazos.push(trazo);
  }

  pintar(p5, nowMs) {
    this.opacidad.actualizar();
    if (!this.visible()) return;
    for (let i = this.trazos.length - 1; i >= 0; i--) {
      const trazo = this.trazos[i];
      trazo.dibujate(p5, this.opacidad.valor, nowMs);
      if (trazo.removido) {
        this.trazos.splice(i, 1);
      }
    }
  }

  borrarTrazos(nowMs) {
    for (const trazo of this.trazos) {
      trazo.remover(nowMs);
    }
  }

  borrarUltimoTrazo(nowMs) {
    for (let i = this.trazos.length - 1; i >= 0; i--) {
      if (!this.trazos[i].removiendo) {
        this.trazos[i].remover(nowMs);
        break;
      }
    }
  }

  mostrar() {
    this.opacidad.establecerObjetivo(1);
  }

  ocultar() {
    this.opacidad.establecerObjetivo(0);
  }

  visible() {
    return this.opacidad.valor >= 0.01;
  }
}
