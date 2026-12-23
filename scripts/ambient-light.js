/**
 * Ambient dappled botanical canopy for the MedPass home screen.
 * Multi-leaf sprigs drawn onto two lightweight 480x300 canvases masked with
 * engraved diagonal hatches, framing the upper corners cleanly.
 */
(() => {
  const host = document.querySelector(".leaf-light");
  if (!host) return;

  const near = host.querySelector(".leaf-light__layer--near");
  const far = host.querySelector(".leaf-light__layer--far");
  if (!near || !far) return;

  const ctxNear = near.getContext("2d");
  const ctxFar = far.getContext("2d");
  if (!ctxNear || !ctxFar) return;

  const W = near.width;
  const H = near.height;

  // Delicate clustered sprigs framing upper edges on both desktop and portrait mobile
  const sprigs = [
    // Far soft sprigs
    { layer: "far", x: 0.88, y: 0.08, dir: 2.35, leaves: 6, step: 15, rx: 17, ry: 7.5, phase: 0.3, speed: 0.30, alpha: 0.34 },
    { layer: "far", x: 0.96, y: 0.24, dir: 2.65, leaves: 5, step: 16, rx: 18, ry: 8, phase: 1.4, speed: 0.27, alpha: 0.30 },
    { layer: "far", x: 0.64, y: 0.02, dir: 2.25, leaves: 5, step: 14, rx: 15, ry: 6.5, phase: 2.1, speed: 0.32, alpha: 0.26 },
    { layer: "far", x: 0.36, y: 0.03, dir: 0.92, leaves: 5, step: 13, rx: 14, ry: 6.2, phase: 1.7, speed: 0.28, alpha: 0.22 },
    { layer: "far", x: 0.08, y: 0.05, dir: 0.75, leaves: 6, step: 15, rx: 16, ry: 7, phase: 0.9, speed: 0.29, alpha: 0.28 },
    { layer: "far", x: 0.01, y: 0.22, dir: 0.50, leaves: 5, step: 14, rx: 15, ry: 6.5, phase: 2.4, speed: 0.26, alpha: 0.24 },

    // Near crisp sprigs
    { layer: "near", x: 0.92, y: 0.14, dir: 2.48, leaves: 6, step: 13, rx: 14, ry: 5.5, phase: 0.6, speed: 0.38, alpha: 0.42 },
    { layer: "near", x: 0.72, y: 0.02, dir: 2.30, leaves: 5, step: 13, rx: 13, ry: 5.2, phase: 1.8, speed: 0.35, alpha: 0.34 },
    { layer: "near", x: 0.58, y: 0.04, dir: 2.38, leaves: 4, step: 12, rx: 12, ry: 4.8, phase: 0.2, speed: 0.34, alpha: 0.26 },
    { layer: "near", x: 0.99, y: 0.34, dir: 2.75, leaves: 4, step: 13, rx: 13, ry: 5.2, phase: 2.9, speed: 0.34, alpha: 0.34 },
    { layer: "near", x: 0.14, y: 0.04, dir: 0.88, leaves: 5, step: 13, rx: 13, ry: 5.2, phase: 1.1, speed: 0.36, alpha: 0.34 },
    { layer: "near", x: 0.03, y: 0.14, dir: 0.58, leaves: 5, step: 12, rx: 12, ry: 5, phase: 2.5, speed: 0.33, alpha: 0.30 },
  ];

  function getInk() {
    return getComputedStyle(document.documentElement).getPropertyValue("--leaf-ink").trim() || "rgba(38,34,28,0.42)";
  }

  function drawLeaf(ctx, x, y, rx, ry, angle, alpha, ink) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.quadraticCurveTo(0, -ry * 1.4, rx, 0);
    ctx.quadraticCurveTo(0, ry * 1.4, -rx, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function render(timeSec) {
    const ink = getInk();
    ctxNear.clearRect(0, 0, W, H);
    ctxFar.clearRect(0, 0, W, H);

    ctxFar.filter = "blur(5px)";
    ctxNear.filter = "blur(1.8px)";

    for (const s of sprigs) {
      const ctx = s.layer === "near" ? ctxNear : ctxFar;
      const sway = Math.sin(timeSec * s.speed + s.phase) * 0.045;
      const dx = Math.cos(s.dir + sway);
      const dy = Math.sin(s.dir + sway);
      const px = -dy;
      const py = dx;

      for (let i = 0; i < s.leaves; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const along = i * s.step;
        const scale = 1 - i * 0.06;
        const lx = s.x * W + dx * along + px * side * 9;
        const ly = s.y * H + dy * along + py * side * 9;
        const angle = s.dir + sway + side * 0.58;
        drawLeaf(ctx, lx, ly, s.rx * scale, s.ry * scale, angle, s.alpha * scale, ink);
      }
    }

    ctxFar.filter = "none";
    ctxNear.filter = "none";
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let rafId = 0;

  function tick(now) {
    render(now * 0.001);
    if (!reduced.matches) rafId = requestAnimationFrame(tick);
  }

  function start() {
    cancelAnimationFrame(rafId);
    render(0);
    host.classList.add("is-ready");
    if (!reduced.matches) rafId = requestAnimationFrame(tick);
  }

  reduced.addEventListener("change", start);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelAnimationFrame(rafId);
    else start();
  });

  start();
})();
