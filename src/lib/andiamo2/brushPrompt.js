export function buildBrushPrompt({
  lang = 'es',
  nombre = '',
  trailMode = 'trail',
  speedReaction = 'none',
  afterRelease = 'fade',
  description = ''
} = {}) {
  const safeName = (nombre || 'MiPincel').trim();
  const className =
    'Pincel' +
    (safeName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]/g, '') || 'Personalizado');

  if (lang === 'en') {
    const trailText =
      trailMode === 'tip'
        ? 'Moving tip/head only (draws around the latest point toques[toques.length - 1]).'
        : 'Full trail (iterates over the active prefix toques[0..n]).';
    const speedText =
      speedReaction === 'thicker'
        ? 'Faster movement (higher toque.p) makes strokes/shapes larger.'
        : speedReaction === 'thinner'
          ? 'Faster movement (higher toque.p) makes strokes/shapes thinner.'
          : 'Uniform thickness/size regardless of speed.';
    const releaseText =
      afterRelease === 'continuous'
        ? 'Continuous animation after release (set this.animarOpacidad = false if it should not fade each cycle, or keep true for normal fade).'
        : 'Standard loop replay with smooth fade-out at the end (this.animarOpacidad = true).';

    return `Write a custom brush class in JavaScript (p5.js) for Trazos.club (Andiamo 2 engine).
Return ONLY the JavaScript class code (no import/export statements, no markdown explanation unless asked).

=== ARTIST SPECIFICATION ===
- Brush name: "${safeName}" (class name: ${className})
- Trail behavior: ${trailText}
- Speed reaction: ${speedText}
- Loop / after-release behavior: ${releaseText}
- Visual idea: ${description || 'Expressive animated brush matching the behavior above.'}

=== TECHNICAL CONTRACT (MANDATORY) ===
1. Extend Pincel:
   class ${className} extends Pincel {
     constructor(id, meta) { super(id, meta); this.meta = meta; }
     nuevoPincel() { return new ${className}(this.id, this.meta); }
     pintar(p5, toques, tinta, escala) { ... }
   }
2. Each Toque in \`toques\` has: { x, y, p (speed/distance), t (relative ms), primero (boolean), ultimo (boolean) }.
3. \`pintar(p5, toques, tinta, escala)\` runs EVERY FRAME after background(0) clears the canvas:
   - Never call unseeded random() inside pintar() (causes strobing). Cache per-touch random values in an array as \`toques.length\` grows, or use deterministic math / \`p5.noise()\`.
   - Always use \`tinta\` (e.g. \`p5.fill(tinta)\` / \`p5.stroke(tinta)\` or scale \`p5.alpha(tinta)\`) so layer/stroke/fade opacity works.
   - Always scale sizes/weights by \`escala\`.
   - Respect joined sequences ("Unir"): whenever \`toque.primero\` is true, break continuous lines/shapes so separate strokes never connect with a straight jump line.
   - Guard \`toques.length === 1\` and zero-distance segments (\`distintos(ptoque, toque)\` and \`d > 0.001\`) because closed strokes append a duplicate-coordinate \`fakeToque\` at the end.
4. Allowed \`p5\` sandbox API ONLY (no window, document, fetch, setTimeout, localStorage):
   width, height, frameCount, millis(), color(), red(), green(), blue(), alpha(), lerpColor(),
   fill(), noFill(), stroke(), noStroke(), strokeWeight(), strokeCap(), strokeJoin(), rectMode(), ellipseMode(),
   push(), pop(), translate(), rotate(), scale(), point(), line(), rect(), square(), ellipse(), circle(),
   arc(), triangle(), quad(), bezier(), curve(), beginShape(), vertex(), curveVertex(), bezierVertex(), endShape(),
   noise(), map(), constrain(), dist(), lerp(), norm(), mag(), abs(), ceil(), floor(), round(), min(), max(), pow(), sqrt(), sq(), sin(), cos(), tan(), atan2(), Math.*`;
  }

  const trailText =
    trailMode === 'tip'
      ? 'Solo punta móvil (dibuja alrededor del último toque `toques[toques.length - 1]`).'
      : 'Estela completa (recorre el prefijo activo `toques[0..n]`).';
  const speedText =
    speedReaction === 'thicker'
      ? 'Más velocidad (mayor `toque.p`) hace el trazo/forma más grande.'
      : speedReaction === 'thinner'
        ? 'Más velocidad (mayor `toque.p`) hace el trazo/forma más fino.'
        : 'Tamaño/grosor uniforme independiente de la velocidad.';
  const releaseText =
    afterRelease === 'continuous'
      ? 'Animación orgánica o continua en cada cuadro (usá `p5.noise(...)` o estado interno por trazo).'
      : 'Reproducción estándar en bucle con desvanecimiento suave al final (`this.animarOpacidad = true`).';

  return `Escribí una clase de pincel en JavaScript (p5.js) para Trazos.club (motor Andiamo 2).
Devolvé ÚNICAMENTE el código JavaScript de la clase (sin \`import\` ni \`export\`).

=== ESPECIFICACIÓN DEL ARTISTA ===
- Nombre del pincel: "${safeName}" (clase: ${className})
- Tipo de trazo: ${trailText}
- Reacción a la velocidad: ${speedText}
- Comportamiento del bucle: ${releaseText}
- Idea visual: ${description || 'Pincel animado expresivo acorde a los puntos anteriores.'}

=== CONTRATO TÉCNICO OBLIGATORIO ===
1. Heredar de Pincel:
   class ${className} extends Pincel {
     constructor(id, meta) { super(id, meta); this.meta = meta; }
     nuevoPincel() { return new ${className}(this.id, this.meta); }
     pintar(p5, toques, tinta, escala) { ... }
   }
2. Cada \`Toque\` en \`toques\` tiene: \`{ x, y, p (distancia/velocidad), t (ms relativos), primero (boolean), ultimo (boolean) }\`.
3. \`pintar(p5, toques, tinta, escala)\` se ejecuta EN CADA CUADRO luego de limpiar el lienzo con \`background(0)\`:
   - Nunca uses \`Math.random()\` directo dentro de \`pintar()\` (genera parpadeo). Guardá valores aleatorios por toque en un arreglo interno a medida que crece \`toques.length\`, o usá matemática determinista / \`p5.noise()\`.
   - Respetá siempre \`tinta\` (\`p5.fill(tinta)\` / \`p5.stroke(tinta)\` o multiplicando \`p5.alpha(tinta)\`) para que funcionen la opacidad y el borrado suave.
   - Escalá grosores, radios y distancias con \`escala\`.
   - Respetá las secuencias unidas ("Unir"): cuando \`toque.primero\` sea \`true\`, cortá las líneas/formas para no conectar pinceladas separadas.
   - Protegé \`toques.length === 1\` y distancias cero (\`distintos(ptoque, toque)\` y \`d > 0.001\`), ya que al cerrar el trazo se agrega un \`fakeToque\` con coordenadas duplicadas.
4. API permitida en el sandbox \`p5\` (prohibido usar window, document, fetch, setTimeout, localStorage):
   width, height, frameCount, millis(), color(), red(), green(), blue(), alpha(), lerpColor(),
   fill(), noFill(), stroke(), noStroke(), strokeWeight(), strokeCap(), strokeJoin(), rectMode(), ellipseMode(),
   push(), pop(), translate(), rotate(), scale(), point(), line(), rect(), square(), ellipse(), circle(),
   arc(), triangle(), quad(), bezier(), curve(), beginShape(), vertex(), curveVertex(), bezierVertex(), endShape(),
   noise(), map(), constrain(), dist(), lerp(), norm(), mag(), abs(), ceil(), floor(), round(), min(), max(), pow(), sqrt(), sq(), sin(), cos(), tan(), atan2(), Math.*`;
}
