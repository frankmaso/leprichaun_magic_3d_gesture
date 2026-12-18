/**
 * Qualità adattiva: Alto (PC), Medio, Basso (telefono).
 * Parte da una stima del dispositivo e scende/sale in base agli FPS misurati.
 */
export const LEVELS = ['low', 'medium', 'high'];

export function isMobile() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches);
}

export class QualityManager {
  constructor(config, onChange) {
    this.config = config;
    this.onChange = onChange;
    const saved = localStorage.getItem('quality') || 'auto';
    this.mode = saved; // 'auto' | 'high' | 'medium' | 'low'
    this.level = saved === 'auto' ? (isMobile() ? 'low' : 'high') : saved;
    // Limita il carico iniziale sui monitor ad alta risoluzione.
    if (saved === 'auto' && !isMobile() && innerWidth * innerHeight * devicePixelRatio ** 2 > 2000000) this.level = 'medium';
    this.scale = 1;
    this.samples = [];
    this.fps = 60;
    this.timer = 0;
    this.goodTime = 0;
    this.cooldown = 4; // secondi di attesa dopo l'avvio o un cambio
  }

  get preset() {
    return this.config.presets[this.level];
  }

  pixelRatio(w, h) {
    const cap = Math.min(devicePixelRatio, this.preset.pixelRatio);
    if (this.mode !== 'auto') return cap;
    const pixels = { high: 2100000, medium: 1450000, low: 920000 }[this.level];
    return Math.min(cap, Math.max(0.4, Math.sqrt(pixels / (w * h)) * this.scale));
  }

  setMode(mode) {
    this.mode = mode;
    localStorage.setItem('quality', mode);
    this.scale = 1;
    if (mode !== 'auto' && this.level !== mode) this._set(mode);
    else this.onChange?.(this.preset, this.level);
  }

  _set(level) {
    if (level === this.level) return;
    this.scale = 1;
    this.level = level;
    this.samples.length = 0;
    this.cooldown = 4;
    this.goodTime = 0;
    this.onChange?.(this.preset, level);
  }

  /** Chiamata ogni fotogramma con il dt reale. */
  update(dt) {
    if (dt <= 0) return;
    this.samples.push(dt);
    if (this.samples.length > 120) this.samples.shift();
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.fps = 1 / avg;
    if (this.mode !== 'auto' || document.hidden) return;
    if (this.cooldown > 0) { this.cooldown -= dt; return; }
    const a = this.config.auto;
    const idx = LEVELS.indexOf(this.level);
    if (this.fps < a.minFps) {
      this.timer += dt;
      if (this.timer > a.window) {
        this.timer = 0;
        if (idx > 0) this._set(LEVELS[idx - 1]);
        else if (this.scale > 0.7 && this.fps < 30) {
          this.scale = Math.max(0.7, this.scale - 0.15);
          this.cooldown = 4;
          this.onChange?.(this.preset, this.level);
        }
      }
    } else this.timer = Math.max(0, this.timer - dt);
    if (this.fps > a.upFps) {
      this.goodTime += dt;
      if (this.goodTime > a.upWindow && idx < LEVELS.length - 1) {
        this.goodTime = 0;
        if (this.scale < 1) {
          this.scale = 1;
          this.onChange?.(this.preset, this.level);
        } else this._set(LEVELS[idx + 1]);
      }
    } else this.goodTime = 0;
  }
}
