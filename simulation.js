(() => {
  const TAU = Math.PI * 2;
  const SCATTER = 90;
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const themeBtn = document.getElementById("themeBtn");
  const speedSlider = document.getElementById("speedSlider");
  const speedVal = document.getElementById("speedVal");
  const pauseBtn = document.getElementById("pauseBtn");
  const resetBtn = document.getElementById("resetBtn");

  function rng(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Batch {
    constructor() { this.b = new Map(); }
    add(color, alpha, x, y, r, ptr) {
      if (alpha <= 0.02 || r <= 0.2) return;
      if (ptr.k > 0) {
        const dx = x - ptr.x, dy = y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < SCATTER * SCATTER) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / SCATTER) ** 2 * 24 * ptr.k;
          x += (dx / d) * f;
          y += (dy / d) * f;
        }
      }
      const key = color + "|" + Math.round(Math.min(1, alpha) * 20) / 20;
      let arr = this.b.get(key);
      if (!arr) this.b.set(key, (arr = []));
      arr.push(x, y, r);
    }
    flush(c) {
      for (const [key, arr] of this.b) {
        const [color, a] = key.split("|");
        c.globalAlpha = Number(a);
        c.fillStyle = color;
        c.beginPath();
        for (let i = 0; i < arr.length; i += 3) {
          c.moveTo(arr[i] + arr[i + 2], arr[i + 1]);
          c.arc(arr[i], arr[i + 1], arr[i + 2], 0, TAU);
        }
        c.fill();
      }
      c.globalAlpha = 1;
      this.b.clear();
    }
  }

  const inLens = (x, y, g, pad = 1.0) => (x - g.px) ** 2 + (y - g.py) ** 2 < (g.R * pad) ** 2;
  const inCardZone = (x, y, g) => g.w >= 640 && x < g.w * 0.34 && y > g.h * 0.56;
  function drawHudText(c, text, x, y, color, alpha = 0.85, align = "left") {
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.textAlign = align;
    c.textBaseline = "top";
    c.fillText(text, x, y);
    c.restore();
  }

  function markov() {
  const edges = [[0, 1, true], [1, 2, true], [2, 3, true], [3, 4, false], [4, 0, false], [0, 2, true]];
  const batch = new Batch();
  return {
    build() {},
    draw(ctx, geo, col, t, ptr) {
      const { w, h, px, py, R, g } = geo;
      const nodes = Array.from({ length: 5 }, (_, i) => {
        const a = -Math.PI / 2 + (i / 5) * TAU;
        return { x: px + Math.cos(a) * R * 1.85, y: py + Math.sin(a) * R * 1.75 };
      });
      edges.forEach(([ai, bi, hot], ei) => {
        const a = nodes[ai], b = nodes[bi];
        const cx = (a.x + b.x) / 2 + (px - (a.x + b.x) / 2) * 0.25;
        const cy = (a.y + b.y) / 2 + (py - (a.y + b.y) / 2) * 0.25;
        for (let k = 1; k < 16; k++) {
          const u = (k / 16 + (hot ? t * 0.24 : t * 0.1) + ei * 0.13) % 1;
          const v = 1 - u;
          const x = v * v * a.x + 2 * v * u * cx + u * u * b.x;
          const y = v * v * a.y + 2 * v * u * cy + u * u * b.y;
          if (!inLens(x, y, geo, 1.03)) batch.add(hot ? col.accent : col.dot, hot ? 0.78 : 0.26, x, y, hot ? g * 0.17 : g * 0.1, ptr);
        }
      });
      nodes.forEach((n) => batch.add(col.accent, 1, n.x, n.y, g * 0.34, ptr));
      batch.flush(ctx);
      ctx.save();
      ctx.strokeStyle = col.accent;
      ctx.globalAlpha = 0.6;
      nodes.forEach((n) => { ctx.beginPath(); ctx.arc(n.x, n.y, g * 0.75, 0, TAU); ctx.stroke(); });
      ctx.restore();
      const gutter = w >= 1024 ? 96 : w >= 768 ? 64 : 24;
      if (h > 260) drawHudText(ctx, `P(Xₜ₊₁ | Xₜ) · 5-STATE CHAIN`, gutter, 28, col.accent, 0.84);
    },
  };
}

  const scene = markov();
  let geo = { w: 0, h: 0, px: 0, py: 0, R: 80, g: 12 };
  let speed = 1.0, paused = false, simTime = 2.4, lastNow = performance.now();
  const ptr = { x: -1e4, y: -1e4, k: 0, inside: false };

  const getColors = () => {
    const cs = getComputedStyle(document.documentElement);
    return {
      dot: cs.getPropertyValue("--chalk").trim(),
      accent: cs.getPropertyValue("--signal").trim(),
      dim: cs.getPropertyValue("--rule").trim(),
    };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const desktop = w >= 720;
    geo = {
      w, h,
      px: desktop ? w * 0.62 : w * 0.5,
      py: desktop ? h * 0.5 : h * 0.42,
      R: Math.min(w, h) * (desktop ? 0.17 : 0.19),
      g: Math.max(10, Math.min(15, Math.min(w, h) / 46)),
    };
    scene.build(geo);
  };

  const frame = (now) => {
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    if (!paused) simTime += dt * speed;
    ptr.k += ((ptr.inside ? 1 : 0) - ptr.k) * 0.12;
    const col = getColors();
    ctx.clearRect(0, 0, geo.w, geo.h);

    ctx.save();
    ctx.strokeStyle = col.dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, geo.R, 0, TAU);
    ctx.stroke();
    ctx.restore();

    scene.draw(ctx, geo, col, simTime, ptr);
    ctx.save();
    ctx.fillStyle = col.accent;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, 3.2, 0, TAU);
    ctx.fill();
    ctx.restore();

    requestAnimationFrame(frame);
  };

  speedSlider.addEventListener("input", () => {
    speed = Number(speedSlider.value);
    speedVal.textContent = speed.toFixed(1) + "×";
  });
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "Resume" : "Pause";
  });
  resetBtn.addEventListener("click", () => {
    speed = 1.0;
    speedSlider.value = "1.0";
    speedVal.textContent = "1.0×";
    simTime = 2.4;
    scene.build(geo);
  });
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "day" ? "night" : "day";
    document.documentElement.dataset.theme = next;
    themeBtn.textContent = next === "day" ? "Night mode" : "Day mode";
  });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    ptr.x = e.clientX - r.left;
    ptr.y = e.clientY - r.top;
    ptr.inside = true;
  });
  canvas.addEventListener("pointerleave", () => { ptr.inside = false; });

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);
})();
