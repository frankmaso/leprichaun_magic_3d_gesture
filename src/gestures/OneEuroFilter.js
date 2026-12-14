/**
 * Filtro "One Euro" (Casiez, Roussel, Vogel 2012).
 * Elimina il tremolio quando la mano è ferma, ma segue subito i movimenti veloci:
 * la frequenza di taglio cresce con la velocità.
 */
function alpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  /**
   * @param {{minCutoff?:number, beta?:number, dCutoff?:number}} [opts]
   */
  constructor({ minCutoff = 1.0, beta = 0.02, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.x = null;
    this.dx = 0;
    this.t = null;
  }

  /**
   * @param {number} value
   * @param {number} t tempo in secondi
   */
  filter(value, t) {
    if (this.x === null || this.t === null) {
      this.x = value;
      this.t = t;
      this.dx = 0;
      return value;
    }
    let dt = t - this.t;
    if (dt <= 0) dt = 1 / 60;
    if (dt > 0.5) {
      // Mano persa a lungo: ripartiamo senza trascinare il vecchio valore.
      this.x = value;
      this.t = t;
      this.dx = 0;
      return value;
    }
    this.t = t;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/** Filtra un array piatto di numeri (es. 21 punti × 3 coordinate). */
export class OneEuroArrayFilter {
  constructor(size, opts) {
    this.filters = Array.from({ length: size }, () => new OneEuroFilter(opts));
  }
  setParams(opts) {
    for (const f of this.filters) Object.assign(f, opts);
  }
  reset() {
    for (const f of this.filters) f.reset();
  }
  /** @param {ArrayLike<number>} values @param {number} t @param {Float32Array} out */
  filter(values, t, out) {
    for (let i = 0; i < this.filters.length; i++) out[i] = this.filters[i].filter(values[i], t);
    return out;
  }
}
