/**
 * Sovraimpressione 2D: mano luminosa, anello di conferma della posa,
 * carica del colpo, punto di presa del pizzico, rune che si accendono.
 * Legge lo stato del GestureEngine a ogni fotogramma (non usa eventi).
 */
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const POSE_COLORS = {
  palm: '#ffe9a8',
  fist: '#ff9a4a',
  pinch: '#9fe8ff',
  two: '#c9a6ff',
  point: '#b8ffcf',
  none: '#d8f0d0',
};

/** Glifi delle rune: segmenti in coordinate -1..1. */
export const RUNE_GLYPHS = {
  sight: [[[-1,0],[0,-0.65],[1,0],[0,0.65],[-1,0]],[[0,-0.3],[0.2,0],[0,0.3],[-0.2,0],[0,-0.3]]],
  shield: [[[0, -1], [0, 1]], [[-0.7, -0.4], [0, -1], [0.7, -0.4]], [[-0.6, 0.6], [0.6, 0.6]]],
  bolt: [[[-0.2, -1], [0.3, -0.1], [-0.3, 0.1], [0.2, 1]], [[-0.6, -0.5], [0.6, 0.5]]],
  gust: [[[-0.9, -0.4], [0.5, -0.4], [0.8, -0.7]], [[-0.9, 0.1], [0.7, 0.1]], [[-0.9, 0.6], [0.4, 0.6], [0.7, 0.9]]],
  telekinesis: [[[0, -1], [0, 1]], [[-0.7, -0.2], [0, 0.4], [0.7, -0.2]], [[-0.5, -0.8], [0.5, -0.8]]],
  nova: [[[-1, 0], [1, 0]], [[0, -1], [0, 1]], [[-0.7, -0.7], [0.7, 0.7]], [[-0.7, 0.7], [0.7, -0.7]]],
  wisp: [[[0, -1], [0.6, 0], [0, 1], [-0.6, 0], [0, -1]], [[0, -0.4], [0, 0.4]]],
  tree: [[[0, 1], [0, -1]], [[0, -0.2], [-0.7, -0.8]], [[0, -0.2], [0.7, -0.8]], [[0, 0.3], [-0.5, -0.1]], [[0, 0.3], [0.5, -0.1]]],
  water: [[[-0.9, -0.3], [-0.45, -0.6], [0, -0.3], [0.45, -0.6], [0.9, -0.3]], [[-0.9, 0.3], [-0.45, 0], [0, 0.3], [0.45, 0], [0.9, 0.3]]],
  default: [[[-0.6, -0.8], [0.6, 0.8]], [[0.6, -0.8], [-0.6, 0.8]]],
};

export class HandOverlay {
  /** @param {HTMLCanvasElement} canvas @param {import('../gestures/GestureEngine.js').GestureEngine} engine */
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.runes = [];
    this.visible = true;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const c = this.canvas;
    c.width = Math.round(c.clientWidth * this.dpr);
    c.height = Math.round(c.clientHeight * this.dpr);
  }

  /** Accende una runa nel punto dato (coordinate 0..1). */
  flashRune(glyph, x = 0.5, y = 0.45, color = '#ffd27a') {
    this.runes.push({ glyph: RUNE_GLYPHS[glyph] || RUNE_GLYPHS.default, x, y, color, age: 0, life: 1.1 });
  }

  /** @param {number} dt */
  draw(dt) {
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!this.visible) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const scale = Math.min(W, H);

    for (const h of this.engine.hands) {
      if (!h.present) continue;
      // con l'indice teso la mano diventa un puntatore (disegnato dall'interfaccia)
      if (h.pinching && this.pointerMode) continue;
      const p = h.img;
      const X = (i) => p[i * 3] * W;
      const Y = (i) => p[i * 3 + 1] * H;
      const col = POSE_COLORS[h.pose] || POSE_COLORS.none;

      // scheletro luminoso (due passate: alone + linea)
      for (const [w, a] of [[scale * 0.02, 0.12], [scale * 0.006, 0.7]]) {
        ctx.strokeStyle = col;
        ctx.globalAlpha = a;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (const [i, j] of BONES) { ctx.moveTo(X(i), Y(i)); ctx.lineTo(X(j), Y(j)); }
        ctx.stroke();
      }
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = col;
      for (const tip of [4, 8, 12, 16, 20]) {
        ctx.beginPath();
        ctx.arc(X(tip), Y(tip), scale * 0.008, 0, Math.PI * 2);
        ctx.fill();
      }

      const f = h.features;
      if (!f) continue;
      const cx = f.center.x * W;
      const cy = f.center.y * H;
      const r = Math.max(scale * 0.05, f.palmSize * H * 0.9);

      // anello di conferma della posa
      const target = h.candidate !== 'none' && h.candidate !== h.pose ? h.candidate : h.pose;
      const progress = h.candidate === 'two' && !h.sightSent
        ? Math.min(1, (h.lastSeen - h.candidateSince) / 1.5)
        : h.candidate !== h.pose ? h.holdProgress : (h.pose !== 'none' ? 1 : 0);
      if (target !== 'none') {
        ctx.globalAlpha = 0.25;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = scale * 0.006;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = POSE_COLORS[target];
        ctx.lineWidth = scale * 0.012;
        ctx.beginPath();
        ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
        ctx.stroke();
      }

      // carica del colpo di energia
      if (h.fist.active && h.fist.charge > 0) {
        const c = h.fist.charge;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * (0.6 + c));
        g.addColorStop(0, `rgba(255,190,90,${0.5 + 0.4 * c})`);
        g.addColorStop(1, 'rgba(255,120,40,0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r * (0.6 + c), 0, Math.PI * 2);
        ctx.fill();
      }

      // presa del pizzico
      if (h.pinching) {
        const gp = h.grabMode === 'point' ? f.indexTip : f.pinchPoint;
        const px = gp.x * W;
        const py = gp.y * H;
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = POSE_COLORS.pinch;
        ctx.lineWidth = scale * 0.005;
        ctx.beginPath();
        ctx.arc(px, py, scale * 0.03, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // due mani pronte all'esplosione
    if (this.engine.spreadReady > 0.05) {
      const [a, b] = this.engine.hands;
      if (a.features && b.features) {
        const cx = ((a.features.center.x + b.features.center.x) / 2) * W;
        const cy = ((a.features.center.y + b.features.center.y) / 2) * H;
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#ffb3ff';
        ctx.lineWidth = scale * 0.01;
        ctx.beginPath();
        ctx.arc(cx, cy, scale * 0.09, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.engine.spreadReady);
        ctx.stroke();
      }
    }

    // rune
    for (const rn of this.runes) {
      rn.age += dt;
      const k = rn.age / rn.life;
      const size = scale * (0.08 + 0.06 * k);
      ctx.globalAlpha = Math.max(0, 1 - k) * 0.95;
      ctx.strokeStyle = rn.color;
      ctx.shadowColor = rn.color;
      ctx.shadowBlur = 20 * this.dpr;
      ctx.lineWidth = scale * 0.008;
      ctx.beginPath();
      for (const stroke of rn.glyph) {
        stroke.forEach(([gx, gy], i) => {
          const x = rn.x * W + gx * size;
          const y = rn.y * H + gy * size;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rn.x * W, rn.y * H, size * 1.35, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    this.runes = this.runes.filter((r) => r.age < r.life);
    ctx.restore();
  }
}
