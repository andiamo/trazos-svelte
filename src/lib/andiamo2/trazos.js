import {
  DEFAULT_ERASE_DURATION_MS,
  DELETE_FADE_MAX_MS,
  MAX_TOQUES
} from './parameters.js';

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function generateGestureId(length = 10) {
  let result = '';
  for (let i = 0; i < length; i++) {
    result += ID_CHARS.charAt(Math.floor(Math.random() * ID_CHARS.length));
  }
  return result;
}

export class Toque {
  constructor(x, y, p, t, primero = false, ultimo = false) {
    this.x = x;
    this.y = y;
    this.p = p;
    this.t = Math.max(0, t);
    this.primero = Boolean(primero);
    this.ultimo = Boolean(ultimo);
  }
}

export function crearToque(x, y, px, py, tRel, primero = false) {
  const dx = x - px;
  const dy = y - py;
  const p = Math.sqrt(dx * dx + dy * dy);
  return new Toque(x, y, p, tRel, primero, false);
}

export class Trazo {
  constructor({
    capaIndex = 0,
    pincel,
    tinta = [255, 255, 255],
    factorOpacidad = 1,
    factorEscala = 1,
    repetir = true,
    duracionBorrado = DEFAULT_ERASE_DURATION_MS,
    tiempoComienzo = 0,
    gestureId = null,
    ownerId = null
  }) {
    this.capa = capaIndex;
    this.layer = capaIndex;
    this.pincel = pincel;
    this.tinta = Array.isArray(tinta) ? [...tinta] : [255, 255, 255];
    this.factorOpacidad = factorOpacidad;
    this.factorEscala = factorEscala;

    this.toques = [];
    this.tiempoComienzo = tiempoComienzo;
    this.tiempoBorrado = 0;
    this.tiempoFinal = 0;
    this.tiempoInicioRemocion = -1;
    this.duracionBorrado = Math.max(0, Number(duracionBorrado) || 0);

    this.repetir = Boolean(repetir);
    this.cerrado = false;
    this.removiendo = false;
    this.removido = false;
    this.indicePrevio = 0;

    this.gestureId = gestureId || generateGestureId(10);
    this.id = this.gestureId;
    this.ownerId = ownerId;
    this.remoteComplete = true;
  }

  agregarUnToque(toque) {
    if (this.toques.length >= MAX_TOQUES) {
      this.toques.shift();
    }
    this.toques.push(toque);
    this.tiempoFinal = toque.t;
  }

  toquePrevioEsUltimo() {
    if (this.toques.length > 0) {
      this.toques[this.toques.length - 1].ultimo = true;
    }
  }

  cerrate(unico = false, duracionBorrado = this.duracionBorrado) {
    if (this.toques.length === 0) {
      this.cerrado = true;
      this.removido = true;
      return;
    }
    this.cerrado = true;
    this.duracionBorrado = Math.max(0, Number(duracionBorrado) || 0);
    const ultimoToque = this.toques[this.toques.length - 1];
    ultimoToque.ultimo = true;
    this.tiempoBorrado = ultimoToque.t;

    const fakeToque = new Toque(
      ultimoToque.x,
      ultimoToque.y,
      ultimoToque.p,
      ultimoToque.t + this.duracionBorrado,
      false,
      false
    );
    this.agregarUnToque(fakeToque);
    this.removiendo = Boolean(unico);
  }

  remover(nowMs) {
    if (!this.removiendo) {
      this.removiendo = true;
      this.tiempoInicioRemocion = nowMs;
    } else if (this.tiempoInicioRemocion < 0) {
      this.tiempoInicioRemocion = nowMs;
    }
  }

  buscarIndice(tiempoRel) {
    const n = this.toques.length;
    if (n === 0) return -1;
    let mini = 0;
    let maxi = n - 1;

    while (mini <= maxi) {
      const idx = mini + Math.floor((maxi - mini) / 2);
      const t0 = this.toques[idx].t;
      const t1 = idx < n - 1 ? this.toques[idx + 1].t : tiempoRel + 1;
      if (t0 <= tiempoRel && tiempoRel < t1) {
        return idx;
      } else if (tiempoRel < t0) {
        maxi = idx - 1;
      } else {
        mini = idx + 1;
      }
    }
    return n - 1;
  }

  dibujate(p5, opacidadCapa, nowMs) {
    if (this.removido || this.toques.length === 0) return;
    if (this.factorOpacidad <= 0 || this.factorEscala <= 0) return;

    let indice = this.toques.length - 1;
    let factorBorrado = 1;
    const duracionCiclo = Math.max(1, this.tiempoFinal + 1);
    const elapsed = Math.max(0, nowMs - this.tiempoComienzo);

    if (this.cerrado && this.repetir) {
      const t = elapsed % duracionCiclo;
      indice = this.buscarIndice(t);
      if (this.pincel.animarOpacidad && this.tiempoBorrado <= t && this.duracionBorrado > 0) {
        factorBorrado = 1 - (t - this.tiempoBorrado) / this.duracionBorrado;
      }
    }

    if (this.removiendo) {
      if (this.tiempoInicioRemocion >= 0) {
        const durFade = Math.max(1, Math.min(this.duracionBorrado, DELETE_FADE_MAX_MS));
        const transcurrido = Math.max(0, nowMs - this.tiempoInicioRemocion);
        if (transcurrido >= durFade) {
          this.removido = true;
          this.removiendo = false;
          return;
        }
        factorBorrado *= 1 - transcurrido / durFade;
      } else if (this.cerrado) {
        const t = elapsed % duracionCiclo;
        const indiceCorriente = this.buscarIndice(t);
        if (!this.repetir) {
          indice = indiceCorriente;
        }
        if (this.tiempoBorrado <= t && this.duracionBorrado > 0) {
          factorBorrado = 1 - (t - this.tiempoBorrado) / this.duracionBorrado;
        }
        if (
          (this.duracionBorrado <= 0 && this.tiempoBorrado <= t) ||
          indiceCorriente < this.indicePrevio ||
          factorBorrado < 0.01
        ) {
          this.removido = true;
          this.removiendo = false;
          return;
        }
        this.indicePrevio = indiceCorriente;
      }
    }

    if (indice < 0) return;
    const atoques = this.toques.slice(0, indice + 1);
    this.atoques = atoques;
    const alpha = Math.max(
      0,
      Math.min(255, opacidadCapa * this.factorOpacidad * factorBorrado * 255)
    );
    const tintaColor = p5.color(this.tinta[0], this.tinta[1], this.tinta[2], alpha);

    p5.push();
    this.pincel.pintar(p5, atoques, tintaColor, this.factorEscala);
    p5.pop();
  }
}
