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
    this.samples = [];
    this.fps = 60;
    this.timer = 0;
    this.goodTime = 0;
    this.cooldown = 4; // secondi di attesa dopo l'avvio o un cambio
  }

  get preset() {
    return this.config.presets[this.level];
  }

  setMode(mode) {
    this.mode = mode;
    localStorage.setItem('quality', mode);
    if (mode !== 'auto') this._set(mode);
  }

  _set(level) {
    if (level === this.level) return;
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
      if (this.timer > a.window && idx > 0) { this.timer = 0; this._set(LEVELS[idx - 1]); }
    } else this.timer = Math.max(0, this.timer - dt);
    if (this.fps > a.upFps) {
      this.goodTime += dt;
      if (this.goodTime > a.upWindow && idx < LEVELS.length - 1) { this.goodTime = 0; this._set(LEVELS[idx + 1]); }
    } else this.goodTime = 0;
  }
}
