/**
 * MedPass bespoke engraved backdrop.
 * Renders soft, sun-dappled shadow geometry unique to MedPass's domain:
 *   - Upper-right: 24-hour shift dial with radial hour ticks, four 60m dose-window arcs,
 *                  and a single committed-dose marker at 20:00
 *   - Upper-left:  blister-pack slot rings, scored circular tablet, and two-part capsule
 *                  (evoking one live record per scheduled dose)
 *   - Lower-left:  whisper-soft horizontal MAR timeline tracks with single dose nodes
 *
 * Uses two aspect-preserving canvases masked with 45-degree diagonal engraved hatch lines,
 * keeping circles geometrically true and leaving the center hero completely unobstructed.
 */
(() => {
  const host = document.querySelector(".dose-light");
  if (!host) return;

  const near = host.querySelector(".dose-light__layer--near");
  const far = host.querySelector(".dose-light__layer--far");
  if (!near || !far) return;

  const ctxNear = near.getContext("2d");
  const ctxFar = far.getContext("2d");
  if (!ctxNear || !ctxFar) return;

  let W = 640;
  let H = 400;

  function resize() {
    const rect = host.getBoundingClientRect();
    const scale = 0.58;
    W = Math.max(260, Math.min(860, Math.round(rect.width * scale)));
    H = Math.max(260, Math.min(860, Math.round(rect.height * scale)));
    near.width = W;
    near.height = H;
    far.width = W;
    far.height = H;
  }

  function getInk() {
    return (
      getComputedStyle(document.documentElement).getPropertyValue("--ambient-ink").trim() ||
      "rgba(38, 34, 28, 0.42)"
    );
  }

  /** Draw a two-part rounded capsule with a clean center seam */
  function drawCapsule(ctx, x, y, len, rad, angle, alpha, ink) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = ink;

    const half = len / 2;
    const gap = Math.max(1.2, rad * 0.14);

    // Left solid half-capsule
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(-half + rad, 0, rad, Math.PI * 0.5, Math.PI * 1.5);
    ctx.lineTo(-gap, -rad);
    ctx.lineTo(-gap, rad);
    ctx.closePath();
    ctx.fill();

    // Right softer translucent half-capsule
    ctx.globalAlpha = alpha * 0.48;
    ctx.beginPath();
    ctx.moveTo(gap, -rad);
    ctx.lineTo(half - rad, -rad);
    ctx.arc(half - rad, 0, rad, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.lineTo(gap, rad);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /** Draw a circular tablet with a clean bisection score line */
  function drawScoredTablet(ctx, x, y, r, angle, alpha, ink) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = ink;

    const gap = Math.max(1.2, r * 0.085);

    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, -gap * 0.5, r, Math.PI, 0, false);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = alpha * 0.76;
    ctx.beginPath();
    ctx.arc(0, gap * 0.5, r, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /** Draw a blister-slot ring (one dose per scheduled slot) */
  function drawSlotRing(ctx, x, y, r, thickness, alpha, ink) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ink;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Draw MedPass 24-hour shift dial with radial hour ticks and 60-minute dose-window arcs */
  function drawShiftDial(ctx, cx, cy, baseR, rot, alpha, ink, detailed) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;

    // Outer track ring
    ctx.globalAlpha = alpha * 0.44;
    ctx.lineWidth = Math.max(1.8, baseR * 0.014);
    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, Math.PI * 2);
    ctx.stroke();

    // Inner track ring
    ctx.globalAlpha = alpha * 0.28;
    ctx.lineWidth = Math.max(1.3, baseR * 0.01);
    ctx.beginPath();
    ctx.arc(0, 0, baseR * 0.73, 0, Math.PI * 2);
    ctx.stroke();

    // 24 radial hour ticks
    const tickOuter = baseR * 0.96;
    const tickInnerMinor = baseR * 0.90;
    const tickInnerMajor = baseR * 0.835;
    for (let h = 0; h < 24; h++) {
      const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
      const major = h % 4 === 0;
      ctx.globalAlpha = alpha * (major ? 0.62 : 0.28);
      ctx.lineWidth = major ? Math.max(2.1, baseR * 0.016) : Math.max(1.1, baseR * 0.009);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(
        Math.cos(a) * (major ? tickInnerMajor : tickInnerMinor),
        Math.sin(a) * (major ? tickInnerMajor : tickInnerMinor)
      );
      ctx.lineTo(Math.cos(a) * tickOuter, Math.sin(a) * tickOuter);
      ctx.stroke();
    }

    // Four scheduled dose-window arcs (08:00, 12:00, 20:00, 23:00 — 60m early / 60m late)
    const doseHours = [8, 12, 20, 23];
    for (const hour of doseHours) {
      const centerAngle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
      const span = (1.8 / 24) * Math.PI * 2;
      const active = hour === 20;
      ctx.globalAlpha = alpha * (active ? 0.84 : 0.5);
      ctx.lineWidth = Math.max(5.5, baseR * (active ? 0.07 : 0.048));
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 0.845, centerAngle - span / 2, centerAngle + span / 2);
      ctx.stroke();
    }

    // Single committed-dose node & halo on the active 20:00 schedule axis
    if (detailed) {
      const a20 = (20 / 24) * Math.PI * 2 - Math.PI / 2;
      const rNode = baseR * 0.61;
      const nx = Math.cos(a20) * rNode;
      const ny = Math.sin(a20) * rNode;

      // Subtle radial pointer from inner ring toward the 20:00 window
      ctx.globalAlpha = alpha * 0.34;
      ctx.lineWidth = Math.max(1.4, baseR * 0.01);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(Math.cos(a20) * baseR * 0.34, Math.sin(a20) * baseR * 0.34);
      ctx.lineTo(Math.cos(a20) * baseR * 0.54, Math.sin(a20) * baseR * 0.54);
      ctx.stroke();

      // Halo ring ("one live record" lock)
      ctx.globalAlpha = alpha * 0.48;
      ctx.lineWidth = Math.max(1.6, baseR * 0.012);
      ctx.beginPath();
      ctx.arc(nx, ny, Math.max(8, baseR * 0.068), 0, Math.PI * 2);
      ctx.stroke();

      // Committed dose dot
      ctx.globalAlpha = alpha * 0.9;
      ctx.beginPath();
      ctx.arc(nx, ny, Math.max(3.8, baseR * 0.032), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** Draw whisper-soft horizontal MAR timeline tracks (scheduled slots + single committed node) */
  function drawChartTracks(ctx, x, y, width, rowGap, alpha, ink, detailed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = "round";

    const rows = [
      { len: 0.92, slots: [0.22, 0.56, 0.84], given: 0 },
      { len: 0.78, slots: [0.22, 0.56], given: 1 },
      { len: 0.64, slots: [0.22, 0.56], given: 0 },
    ];

    rows.forEach((row, idx) => {
      const ry = idx * rowGap;
      // Quiet horizontal MAR ruling
      ctx.globalAlpha = alpha * 0.36;
      ctx.lineWidth = Math.max(1.4, rowGap * 0.07);
      ctx.beginPath();
      ctx.moveTo(0, ry);
      ctx.lineTo(width * row.len, ry);
      ctx.stroke();

      // Slot ticks / dose nodes
      row.slots.forEach((pos, sIdx) => {
        const sx = width * pos;
        const isGiven = sIdx === row.given;
        if (isGiven) {
          ctx.globalAlpha = alpha * 0.82;
          ctx.beginPath();
          ctx.arc(sx, ry, Math.max(3.2, rowGap * 0.18), 0, Math.PI * 2);
          ctx.fill();
        } else if (detailed) {
          ctx.globalAlpha = alpha * 0.48;
          ctx.lineWidth = Math.max(1.4, rowGap * 0.075);
          ctx.beginPath();
          ctx.arc(sx, ry, Math.max(3.2, rowGap * 0.17), 0, Math.PI * 2);
          ctx.stroke();
        }
      });
    });

    ctx.restore();
  }

  function render(timeSec) {
    const ink = getInk();
    const minDim = Math.min(W, H);
    const portrait = H > W * 1.15;

    ctxFar.clearRect(0, 0, W, H);
    ctxNear.clearRect(0, 0, W, H);

    // Very slow, calm sunlit breathing motion
    const drift1 = Math.sin(timeSec * 0.22) * 3.5;
    const drift2 = Math.cos(timeSec * 0.18) * 3.0;
    const dialRot = timeSec * 0.012;

    // Layout anchors tailored to desktop landscape vs mobile portrait
    const dialX = portrait ? W * 1.04 : W * 0.945;
    const dialY = portrait ? H * 0.065 : H * 0.145;
    const dialR = portrait ? minDim * 0.41 : minDim * 0.455;

    const u = portrait ? minDim * 0.82 : minDim;
    const leftX = portrait ? W * 0.095 : W * 0.085;
    const leftY = portrait ? H * 0.13 : H * 0.22;

    const marX = portrait ? W * 0.065 : W * 0.045;
    const marY = portrait ? H * 0.805 : H * 0.775;
    const marW = portrait ? W * 0.36 : W * 0.195;
    const marGap = portrait ? minDim * 0.056 : minDim * 0.054;

    /* ---------------- FAR LAYER (soft depth shadows) ---------------- */
    ctxFar.filter = "blur(4.5px)";

    // Upper-right 24-hour shift dial cast shadow
    drawShiftDial(
      ctxFar,
      dialX + minDim * 0.018 + drift1 * 0.45,
      dialY + minDim * 0.018 + drift2 * 0.4,
      dialR * 1.04,
      dialRot * 0.65,
      0.34,
      ink,
      false
    );

    // Upper-left blister-pack rings & soft capsule shadow
    drawSlotRing(ctxFar, leftX + drift2 * 0.7, leftY + drift1 * 0.4, u * 0.098, Math.max(2.6, u * 0.013), 0.34, ink);
    drawSlotRing(
      ctxFar,
      leftX + u * 0.17 + drift1 * 0.35,
      leftY - u * 0.065 + drift2 * 0.35,
      u * 0.064,
      Math.max(2.2, u * 0.01),
      0.28,
      ink
    );
    drawCapsule(
      ctxFar,
      leftX + u * 0.145 - drift1 * 0.35,
      leftY + u * 0.135 + drift2 * 0.4,
      u * 0.145,
      u * 0.031,
      -0.52 + Math.sin(timeSec * 0.2) * 0.025,
      0.26,
      ink
    );

    // Lower-left ghost MAR track shadow
    drawChartTracks(ctxFar, marX + drift1 * 0.35, marY + drift2 * 0.25, marW, marGap, portrait ? 0.2 : 0.26, ink, false);

    ctxFar.filter = "none";

    /* ---------------- NEAR LAYER (crisper engraved silhouettes) ---------------- */
    ctxNear.filter = "blur(1.2px)";

    // Upper-right primary 24-hour shift dial
    drawShiftDial(
      ctxNear,
      dialX + drift2 * 0.35,
      dialY - drift1 * 0.35,
      dialR * 0.87,
      dialRot,
      0.52,
      ink,
      true
    );

    // Upper-left scored circular tablet seated inside the primary blister ring
    drawScoredTablet(
      ctxNear,
      leftX + drift2 * 0.5,
      leftY + drift1 * 0.35,
      u * 0.055,
      0.62 + Math.sin(timeSec * 0.24) * 0.035,
      0.5,
      ink
    );

    // Upper-left crisp two-part capsule drifting cleanly below-right
    drawCapsule(
      ctxNear,
      leftX + u * 0.135 + drift1 * 0.4,
      leftY + u * 0.115 - drift2 * 0.35,
      u * 0.13,
      u * 0.027,
      -0.54 + Math.cos(timeSec * 0.2) * 0.025,
      0.46,
      ink
    );

    // Upper-left secondary crisp empty blister slot ring (already administered slot)
    drawSlotRing(
      ctxNear,
      leftX + u * 0.165 + drift1 * 0.25,
      leftY - u * 0.062 + drift2 * 0.25,
      u * 0.048,
      Math.max(1.8, u * 0.008),
      0.34,
      ink
    );

    // Lower-left crisp whisper-soft MAR timeline tracks
    drawChartTracks(
      ctxNear,
      marX + drift2 * 0.25,
      marY - drift1 * 0.2,
      marW,
      marGap,
      portrait ? 0.28 : 0.38,
      ink,
      true
    );

    ctxNear.filter = "none";
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const darkScheme = matchMedia("(prefers-color-scheme: dark)");
  let rafId = 0;

  function tick(now) {
    render(now * 0.001);
    if (!reduced.matches) rafId = requestAnimationFrame(tick);
  }

  function start() {
    cancelAnimationFrame(rafId);
    resize();
    render(0);
    host.classList.add("is-ready");
    if (!reduced.matches) rafId = requestAnimationFrame(tick);
  }

  let resizeQueued = 0;
  window.addEventListener("resize", () => {
    if (resizeQueued) return;
    resizeQueued = requestAnimationFrame(() => {
      resizeQueued = 0;
      resize();
      render(performance.now() * 0.001);
    });
  });

  reduced.addEventListener("change", start);
  darkScheme.addEventListener("change", () => render(performance.now() * 0.001));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelAnimationFrame(rafId);
    else start();
  });

  start();
})();
