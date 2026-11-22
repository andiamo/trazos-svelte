export function distintos(ptoque, toque) {
  if (!ptoque || !toque) return false;
  return ptoque.x !== toque.x || ptoque.y !== toque.y;
}

export class Pincel {
  constructor(id, { nombre = '', nombreEn = '', descripcion = '', descripcionEn = '', teclas = [] } = {}) {
    this.id = id;
    this.nombre = nombre;
    this.nombreEn = nombreEn || nombre;
    this.descripcion = descripcion;
    this.descripcionEn = descripcionEn || descripcion;
    this.teclas = teclas;
    this.animarOpacidad = true;
  }

  nuevoPincel() {
    throw new Error('nuevoPincel() debe ser implementado por cada subclase de Pincel');
  }

  pintar() {
    throw new Error('pintar() debe ser implementado por cada subclase de Pincel');
  }
}
