export class NumeroInterpolado {
  constructor(v) {
    this.atraccion = 0.1;
    this.atenuacion = 0.5;
    this.umbral = 0.01;

    this.valor = v;
    this.objetivo = v;
    this.velocidad = 0;
    this.aceleracion = 0;
    this.interpolando = false;
  }

  actualizar() {
    if (this.interpolando) {
      this.aceleracion += this.atraccion * (this.objetivo - this.valor);
      this.velocidad = (this.velocidad + this.aceleracion) * this.atenuacion;
      this.valor += this.velocidad;
      this.aceleracion = 0;
      if (Math.abs(this.objetivo - this.valor) >= this.umbral) {
        return true;
      }
      this.valor = this.objetivo;
      this.interpolando = false;
    }
    return false;
  }

  establecerObjetivo(obj) {
    this.objetivo = obj;
    this.interpolando = Math.abs(this.objetivo - this.valor) >= this.umbral;
    if (!this.interpolando) {
      this.valor = this.objetivo;
    }
  }
}
