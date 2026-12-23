import {
  DEMO_USERS,
  buildDayChart,
  checkNoteAgainstChart,
  evaluateAsNeededDose,
  evaluateScheduledDose,
  formatMinutes,
  parseTimeToMinutes,
  readNoteWithRules,
  simulateApiAccess,
} from "./medpass-engine.js";

/* ==========================================================================
   0. Progressive Popover Polyfill (only loaded if native Popover is missing)
   ========================================================================== */
if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  import("https://unpkg.com/@oddbird/popover-polyfill@0.4.0/dist/popover.min.js").catch(() => {});
}

const announcer = document.getElementById("sr-announcer");
function announce(text) {
  if (!announcer) return;
  announcer.textContent = "";
  requestAnimationFrame(() => {
    announcer.textContent = text;
  });
}

function syncUrlParam(key, value) {
  try {
    const url = new URL(window.location.href);
    if (value == null || value === "") url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  } catch {
    // ignore in restricted file:// contexts
  }
}

/* ==========================================================================
   1. Opening Shift Handover Timeline (Playhead across 5 real demo moments)
   ========================================================================== */
const HANDOVER_MOMENTS = [
  {
    time: "08:05",
    senderActor: "Caregiver karim",
    senderChip: "201 Created",
    senderTone: "status-ok",
    senderHeadline: "Morning Metformin recorded on time",
    senderQuote: "POST /api/orders/1/doses → Metformin 500 mg (08:00) given",
    senderDetail: "Morning shift records Metformin 500 mg and as-needed Paracetamol 500 mg.",
    receiverActor: "Nurse nadia",
    receiverChip: "Chart current",
    receiverTone: "status-ok",
    receiverHeadline: "No exceptions on morning chart",
    records: [
      { med: "Metformin 500 mg", meta: "08:00 · live #1", chip: "Given", tone: "status-ok" },
      { med: "Paracetamol 500 mg", meta: "As-needed · 08:00", chip: "6h lock active", tone: "status-accent" },
    ],
    receiverDetail: "Later doses stay upcoming until their 60-minute early windows open.",
    nextActor: "Next: Noon shift.",
    nextDetail: "Metformin 12:00 opens at 11:00 and turns missed after 13:00.",
  },
  {
    time: "13:01",
    senderActor: "DayChart.build()",
    senderChip: "No record found",
    senderTone: "status-err",
    senderHeadline: "Noon tablet crossed the 60-minute late window",
    senderQuote: "GET /api/people/1/chart?day=2026-03-10 → 12:00 missed",
    senderDetail: "DayChart computes missed doses directly from orders, records, and the clock.",
    receiverActor: "Nurse nadia",
    receiverChip: "1 missed dose",
    receiverTone: "status-err",
    receiverHeadline: "Missed noon dose surfaced automatically",
    records: [
      { med: "Metformin 500 mg", meta: "08:00 · live #1", chip: "Given", tone: "status-ok" },
      { med: "Metformin 500 mg", meta: "12:00 · ended 13:00", chip: "Missed", tone: "status-err" },
    ],
    receiverDetail: "Opening a chart also appends CHART_VIEWED to the history log.",
    nextActor: "Next: Evening shift.",
    nextDetail: "Metformin 20:00 opens at 19:00 Asia/Dhaka.",
  },
  {
    time: "20:00",
    senderActor: "20 concurrent requests",
    senderChip: "1 saved · 19 blocked",
    senderTone: "status-accent",
    senderHeadline: "Partial unique index decides the race",
    senderQuote: "1 × 201 Created · 19 × 409 Conflict (already recorded)",
    senderDetail: "The unique index accepts one row; DoseService commits all 19 blocked rows.",
    receiverActor: "Audit history",
    receiverChip: "20 rows committed",
    receiverTone: "status-ok",
    receiverHeadline: "Every blocked attempt stays visible",
    records: [
      { med: "Metformin 500 mg", meta: "20:00 · live #10", chip: "201 Given", tone: "status-ok" },
      { med: "19 duplicate attempts", meta: "karim · logged", chip: "409 Blocked", tone: "status-err" },
    ],
    receiverDetail: "Blocked doses return values instead of exceptions, preserving the audit log.",
    nextActor: "Next: Caregiver note at 20:10.",
    nextDetail: "Karim writes a shift note after Rahim spits out the evening tablet.",
  },
  {
    time: "20:10",
    senderActor: "Caregiver karim",
    senderChip: "Note saved",
    senderTone: "status-warn",
    senderHeadline: "Note saved first, then checked offline",
    senderQuote: "“Rahim spat out his Metformin. He also felt dizzy.”",
    senderDetail: "Exact clauses are extracted offline without altering live record #10.",
    receiverActor: "Nurse nadia",
    receiverChip: "2 findings pending",
    receiverTone: "status-err",
    receiverHeadline: "Chart says given; note says refused",
    records: [
      { med: "Metformin 500 mg", meta: "20:00 · live #10", chip: "Mismatch", tone: "status-err" },
      { med: "Warning sign quoted", meta: "“He also felt dizzy.”", chip: "Possible incident", tone: "status-warn" },
    ],
    receiverDetail: "Both sides see the exact quote alongside record #10 until Nurse Nadia decides.",
    nextActor: "Next: Nurse nadia decides.",
    nextDetail: "Approve to void #10 and write #11, or dismiss and log it.",
  },
  {
    time: "20:18",
    senderActor: "Nurse nadia",
    senderChip: "Approved",
    senderTone: "status-ok",
    senderHeadline: "Old record voided; replacement linked",
    senderQuote: "POST /api/findings/1/approve → voided #10, live #11 (replaces #10)",
    senderDetail: "MedPass never edits or deletes a dose row; #11 links back to #10.",
    receiverActor: "Append-only history",
    receiverChip: "Immutable chain",
    receiverTone: "status-ok",
    receiverHeadline: "Full handover preserved in PostgreSQL",
    records: [
      { med: "Metformin 500 mg", meta: "20:00 · live #11", chip: "Refused", tone: "status-err" },
      { med: "History trigger", meta: "Correction + approval", chip: "Append-only", tone: "status-ok" },
    ],
    receiverDetail: "A PostgreSQL trigger blocks UPDATE, DELETE, and TRUNCATE on history.",
    nextActor: "Handover complete.",
    nextDetail: "Scroll down to test races, time windows, note rules, and role checks.",
  },
];

const STATUS_LABELS = {
  GIVEN: "Given",
  REFUSED: "Refused",
  MISSED: "Missed",
  DUE: "Due",
  UPCOMING: "Upcoming",
  HELD: "Held",
  PENDING: "Pending",
  APPROVED: "Approved",
  DISMISSED: "Dismissed",
  MISMATCH: "Mismatch",
  MISSING_RECORD: "Missing record",
  POSSIBLE_INCIDENT: "Possible incident",
  NEEDS_REVIEW: "Needs review",
};

function labelStatus(code) {
  return STATUS_LABELS[code] || code;
}

function initOpeningHandover() {
  const scrubber = document.getElementById("ho-scrubber");
  const playBtn = document.getElementById("ho-play-btn");
  const stopBtns = [...document.querySelectorAll(".filmstrip-stop[data-moment]")];
  if (!scrubber || !playBtn) return;

  const els = {
    clock: document.getElementById("ho-clock"),
    stepLabel: document.getElementById("ho-step-label"),
    senderActor: document.getElementById("ho-sender-actor"),
    senderChip: document.getElementById("ho-sender-chip"),
    senderHeadline: document.getElementById("ho-sender-headline"),
    senderQuote: document.getElementById("ho-sender-quote"),
    senderDetail: document.getElementById("ho-sender-detail"),
    receiverActor: document.getElementById("ho-receiver-actor"),
    receiverChip: document.getElementById("ho-receiver-chip"),
    receiverHeadline: document.getElementById("ho-receiver-headline"),
    receiverRecords: document.getElementById("ho-receiver-records"),
    receiverDetail: document.getElementById("ho-receiver-detail"),
    nextActor: document.getElementById("ho-next-actor"),
    nextDetail: document.getElementById("ho-next-detail"),
  };

  let current = 3; // Default paused at 20:10
  let timer = null;

  try {
    const initial = new URLSearchParams(window.location.search).get("moment");
    if (initial !== null) {
      const parsed = Number(initial);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < HANDOVER_MOMENTS.length) {
        current = parsed;
      }
    }
  } catch {
    // ignore
  }

  function renderMoment(index, { syncUrl = false } = {}) {
    current = Math.max(0, Math.min(HANDOVER_MOMENTS.length - 1, index));
    const m = HANDOVER_MOMENTS[current];
    scrubber.value = String(current);

    els.clock.textContent = m.time;
    els.stepLabel.textContent = `Moment ${current + 1} of ${HANDOVER_MOMENTS.length} · ${m.time}`;
    els.senderActor.textContent = m.senderActor;
    els.senderChip.textContent = m.senderChip;
    els.senderChip.className = `status-chip ${m.senderTone}`;
    els.senderHeadline.textContent = m.senderHeadline;
    els.senderQuote.textContent = m.senderQuote;
    els.senderDetail.textContent = m.senderDetail;

    els.receiverActor.textContent = m.receiverActor;
    els.receiverChip.textContent = m.receiverChip;
    els.receiverChip.className = `status-chip ${m.receiverTone}`;
    els.receiverHeadline.textContent = m.receiverHeadline;
    els.receiverDetail.textContent = m.receiverDetail;

    els.nextActor.textContent = m.nextActor;
    els.nextDetail.textContent = m.nextDetail;

    els.receiverRecords.replaceChildren(
      ...m.records.map((rec) => {
        const li = document.createElement("li");
        li.className = `pane-record-row${rec.hl ? " is-highlighted" : ""}`;

        const left = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = rec.med;
        const meta = document.createElement("span");
        meta.className = "pane-record-time";
        meta.textContent = ` ${rec.meta}`;
        left.append(strong, meta);

        const chip = document.createElement("span");
        chip.className = `status-chip ${rec.tone}`;
        chip.textContent = rec.chip;

        li.append(left, chip);
        return li;
      })
    );

    stopBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.moment) === current));
    });

    if (syncUrl) {
      syncUrlParam("moment", current);
    }
  }

  function stopPlayback() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    playBtn.textContent = "Play Shift Handover";
  }

  function startPlayback() {
    if (timer) {
      stopPlayback();
      return;
    }
    if (current >= HANDOVER_MOMENTS.length - 1) {
      renderMoment(0, { syncUrl: true });
    }
    playBtn.textContent = "Pause Handover";
    const intervalMs = matchMedia("(prefers-reduced-motion: reduce)").matches ? 3200 : 2400;
    timer = setInterval(() => {
      if (current >= HANDOVER_MOMENTS.length - 1) {
        stopPlayback();
        announce("Shift handover playback reached 20:18.");
        return;
      }
      renderMoment(current + 1, { syncUrl: true });
    }, intervalMs);
  }

  playBtn.addEventListener("click", startPlayback);

  scrubber.addEventListener("input", () => {
    stopPlayback();
    renderMoment(Number(scrubber.value), { syncUrl: true });
  });

  stopBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      stopPlayback();
      renderMoment(Number(btn.dataset.moment), { syncUrl: true });
      announce(`Showing shift handover at ${HANDOVER_MOMENTS[current].time} Asia/Dhaka.`);
    });
  });

  renderMoment(current);
}

/* ==========================================================================
   2. Shared Simulated Append-Only History Log
   ========================================================================== */
const historyEntries = [];
const historyFeed = document.getElementById("history-feed");
const historyCount = document.getElementById("history-count");

function addHistory(timeLabel, username, action, detail) {
  historyEntries.unshift({ timeLabel, username, action, detail });
  renderHistory();
}

function renderHistory() {
  if (!historyFeed || !historyCount) return;
  historyCount.textContent = `${historyEntries.length} ${historyEntries.length === 1 ? "entry" : "entries"}`;

  historyFeed.replaceChildren(
    ...historyEntries.slice(0, 60).map((entry) => {
      const li = document.createElement("li");
      li.className = "history-row";

      const t = document.createElement("span");
      t.className = "slot-sub";
      t.textContent = entry.timeLabel;

      const u = document.createElement("span");
      u.textContent = entry.username;

      const a = document.createElement("span");
      a.textContent = entry.action;
      if (entry.action.includes("BLOCKED") || entry.action.includes("DENIED")) {
        a.className = "history-action-err";
      } else if (
        entry.action.includes("CORRECTED") ||
        entry.action.includes("APPROVED") ||
        entry.action.includes("GIVEN")
      ) {
        a.className = "history-action-ok";
      } else {
        a.className = "history-action-warn";
      }

      const d = document.createElement("span");
      d.className = "history-detail";
      d.textContent = entry.detail;

      li.append(t, u, a, d);
      return li;
    })
  );
}

/* ==========================================================================
   3. Simulation 1: 20-Request Double-Dose Race
   ========================================================================== */
function initRaceSimulator() {
  const grid = document.getElementById("race-grid");
  const terminal = document.getElementById("race-terminal");
  const countOk = document.getElementById("race-count-ok");
  const countErr = document.getElementById("race-count-err");
  const guardLabel = document.getElementById("race-guard-label");
  const fireBtn = document.getElementById("race-fire-btn");
  const resetBtn = document.getElementById("race-reset-btn");
  const btnScheduled = document.getElementById("race-mode-scheduled");
  const btnPrn = document.getElementById("race-mode-prn");
  if (!grid || !terminal || !fireBtn) return;

  let mode = "scheduled";
  let running = false;
  let raceTimerIds = [];

  function clearTimers() {
    raceTimerIds.forEach((id) => clearTimeout(id));
    raceTimerIds = [];
  }

  function renderIdle() {
    clearTimers();
    running = false;
    fireBtn.disabled = false;
    countOk.textContent = "201 Created: 0";
    countErr.textContent = "409 Conflict: 0";
    guardLabel.innerHTML =
      mode === "scheduled"
        ? 'Guard: partial unique index <code translate="no">one_live_record_per_scheduled_dose</code>'
        : 'Guard: <code translate="no">SELECT … FOR UPDATE</code> row lock + 6-hour minimum gap';

    grid.replaceChildren(
      ...Array.from({ length: 20 }, (_, i) => {
        const div = document.createElement("div");
        div.className = "race-slot";
        div.dataset.index = String(i);
        const idSpan = document.createElement("span");
        idSpan.textContent = `Req #${String(i + 1).padStart(2, "0")}`;
        const stSpan = document.createElement("span");
        stSpan.textContent = "Ready";
        div.append(idSpan, stSpan);
        return div;
      })
    );

    const payload =
      mode === "scheduled"
        ? '{"dueAt":"2026-03-10T20:00:00+06:00","outcome":"GIVEN"}'
        : '{"dueAt":null,"outcome":"GIVEN"}';

    terminal.innerHTML =
      `<span class="t-dim"># Browser simulation of scripts/demo.sh &amp; DoseRulesTest.java</span>\n` +
      `for _ in $(seq 20); do\n` +
      `  curl -u karim:demo -X POST /api/orders/${mode === "scheduled" ? "1" : "2"}/doses \\\n` +
      `    -d '${payload}' &amp;\n` +
      `done\n` +
      `<span class="t-dim"># Press “Fire 20 Concurrent Requests” to run the race.</span>`;
  }

  function fireRace() {
    if (running) return;
    renderIdle();
    running = true;
    fireBtn.disabled = true;

    const slots = [...grid.querySelectorAll(".race-slot")];
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const winnerIndex = Math.floor(Math.random() * 20);
    const reasonCode = mode === "scheduled" ? "ALREADY_RECORDED" : "TOO_SOON_SINCE_LAST_DOSE";
    const reasonMsg =
      mode === "scheduled"
        ? "This dose already has a record"
        : "Too soon: next dose allowed from 02:00";
    const medLabel =
      mode === "scheduled" ? "Metformin 500 mg, due 20:00" : "Paracetamol 500 mg (as-needed)";

    let ok = 0;
    let err = 0;

    const order = Array.from({ length: 20 }, (_, i) => i).filter((i) => i !== winnerIndex);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const arrivalOrder = [winnerIndex, ...order];

    slots.forEach((slot) => {
      slot.classList.add("is-racing");
      slot.lastElementChild.textContent = "Sent";
    });

    arrivalOrder.forEach((slotIdx, step) => {
      const delay = reducedMotion ? 0 : 60 + step * 24;
      const tid = setTimeout(() => {
        const slot = slots[slotIdx];
        slot.classList.remove("is-racing");
        if (slotIdx === winnerIndex) {
          ok += 1;
          slot.classList.add("is-won");
          slot.lastElementChild.textContent = "201 Saved";
        } else {
          err += 1;
          slot.classList.add("is-blocked");
          slot.lastElementChild.textContent = "409 Blocked";
        }
        countOk.textContent = `201 Created: ${ok}`;
        countErr.textContent = `409 Conflict: ${err}`;

        if (step === arrivalOrder.length - 1) {
          running = false;
          fireBtn.disabled = false;
          terminal.innerHTML =
            `<span class="t-dim"># Simulated result (matches CI assertion on PostgreSQL)</span>\n` +
            `<span class="t-ok">   1 201 Created</span>   (Req #${String(winnerIndex + 1).padStart(2, "0")} committed)\n` +
            `<span class="t-err">  19 409 Conflict (blocked: ${reasonCode})</span>\n\n` +
            `<span class="t-dim"># History entries written in the same transactions:</span>\n` +
            `karim  DOSE_GIVEN    x1   (${medLabel})\n` +
            `karim  DOSE_BLOCKED  x19  (${reasonMsg})`;

          addHistory("20:00", "karim", "DOSE_GIVEN", `${medLabel} (winner: Req #${winnerIndex + 1})`);
          addHistory("20:00", "karim", "DOSE_BLOCKED", `${medLabel}: ${reasonMsg} (x19 concurrent attempts)`);
          announce(`Race simulation finished: 1 request returned 201 Created and 19 returned 409 Conflict (${reasonCode}).`);
        }
      }, delay);
      raceTimerIds.push(tid);
    });
  }

  btnScheduled.addEventListener("click", () => {
    mode = "scheduled";
    btnScheduled.setAttribute("aria-pressed", "true");
    btnPrn.setAttribute("aria-pressed", "false");
    renderIdle();
  });

  btnPrn.addEventListener("click", () => {
    mode = "prn";
    btnScheduled.setAttribute("aria-pressed", "false");
    btnPrn.setAttribute("aria-pressed", "true");
    renderIdle();
  });

  fireBtn.addEventListener("click", fireRace);
  resetBtn.addEventListener("click", renderIdle);

  renderIdle();
}

/* ==========================================================================
   4. Simulation 2: Day Chart & Time Window Simulator
   ========================================================================== */
function initDayChartSimulator() {
  const slider = document.getElementById("chart-clock-slider");
  const clockDisplay = document.getElementById("chart-clock-display");
  const slotsContainer = document.getElementById("chart-slots-list");
  const feedback = document.getElementById("chart-feedback");
  const prnStatusText = document.getElementById("prn-status-text");
  const prnGiveBtn = document.getElementById("prn-give-btn");
  const resetBtn = document.getElementById("chart-reset-btn");
  if (!slider || !slotsContainer) return;

  const scheduledOrder = {
    id: 1,
    medicine: "Metformin",
    dose: "500 mg",
    asNeeded: false,
    times: ["08:00", "12:00", "20:00", "23:00"],
  };
  const prnOrder = {
    id: 2,
    medicine: "Paracetamol",
    dose: "500 mg",
    asNeeded: true,
    minHoursBetween: 6,
    times: [],
  };

  let nextRecordId = 10;
  let nowMinutes = parseTimeToMinutes("20:10");
  let records = [];

  function resetChartState() {
    nextRecordId = 10;
    nowMinutes = parseTimeToMinutes("20:10");
    slider.value = String(nowMinutes);
    records = [
      {
        id: 1,
        orderId: 1,
        dueTime: "08:00",
        outcome: "GIVEN",
        happenedMin: parseTimeToMinutes("08:05"),
        recordedBy: "karim",
        replacesId: null,
        voidedAt: null,
        voidReason: null,
      },
      {
        id: 2,
        orderId: 2,
        dueTime: null,
        outcome: "GIVEN",
        happenedMin: parseTimeToMinutes("08:00"),
        recordedBy: "karim",
        replacesId: null,
        voidedAt: null,
        voidReason: null,
      },
    ];
    setFeedback(
      "neutral",
      "At 20:10 Asia/Dhaka, Metformin shows all four statuses from DoseRulesTest: GIVEN (08:00), MISSED (12:00), DUE (20:00), and UPCOMING (23:00)."
    );
    renderChart();
  }

  function setFeedback(tone, text) {
    feedback.className = "sim-feedback";
    if (tone === "ok") feedback.classList.add("is-ok");
    else if (tone === "err") feedback.classList.add("is-err");
    else if (tone === "warn") feedback.classList.add("is-warn");
    feedback.textContent = text;
  }

  function statusChipClass(status) {
    if (status === "GIVEN") return "status-ok";
    if (status === "REFUSED" || status === "MISSED") return "status-err";
    if (status === "DUE") return "status-warn";
    return "";
  }

  function renderChart() {
    const timeStr = formatMinutes(nowMinutes);
    clockDisplay.textContent = timeStr;

    const chart = buildDayChart([scheduledOrder], records, nowMinutes);
    slotsContainer.replaceChildren(
      ...chart.map((slot) => {
        const row = document.createElement("div");
        row.className = "slot-row";

        const main = document.createElement("div");
        main.className = "slot-main";

        const t = document.createElement("span");
        t.className = "slot-time tabular";
        t.textContent = slot.dueTime;

        const chip = document.createElement("span");
        chip.className = `status-chip ${statusChipClass(slot.status)}`.trim();
        chip.textContent = labelStatus(slot.status);

        const info = document.createElement("div");
        info.className = "slot-info";
        const med = document.createElement("span");
        med.className = "slot-med";
        med.textContent = `${slot.medicine} ${slot.dose}`;
        const sub = document.createElement("span");
        sub.className = "slot-sub";
        if (slot.record) {
          const replacedNote = slot.record.replacesId
            ? ` · corrected by ${slot.record.recordedBy} (replaces voided #${slot.record.replacesId})`
            : ` · recorded by ${slot.record.recordedBy} at ${formatMinutes(slot.record.happenedMin)}`;
          sub.textContent = `Live record #${slot.record.id}${replacedNote}`;
        } else {
          const openAt = formatMinutes(slot.dueMin - 60);
          const missAfter = formatMinutes(slot.dueMin + 60);
          sub.textContent = `Window: opens ${openAt}, missed after ${missAfter}`;
        }
        info.append(med, sub);
        main.append(t, chip, info);

        const actions = document.createElement("div");
        actions.className = "slot-actions";

        if (!slot.record) {
          const btnGive = document.createElement("button");
          btnGive.type = "button";
          btnGive.className = "btn btn-primary btn-sm";
          btnGive.textContent = "Record Given";
          btnGive.setAttribute("aria-label", `Record Metformin ${slot.dueTime} as given`);
          btnGive.addEventListener("click", () => attemptScheduled(slot.dueTime, "GIVEN"));

          const btnRefuse = document.createElement("button");
          btnRefuse.type = "button";
          btnRefuse.className = "btn btn-sm";
          btnRefuse.textContent = "Record Refused";
          btnRefuse.setAttribute("aria-label", `Record Metformin ${slot.dueTime} as refused`);
          btnRefuse.addEventListener("click", () => attemptScheduled(slot.dueTime, "REFUSED"));

          actions.append(btnGive, btnRefuse);
        } else {
          const btnDup = document.createElement("button");
          btnDup.type = "button";
          btnDup.className = "btn btn-sm";
          btnDup.textContent = "Try Double Dose";
          btnDup.setAttribute("aria-label", `Attempt duplicate Metformin ${slot.dueTime}`);
          btnDup.addEventListener("click", () => attemptScheduled(slot.dueTime, "GIVEN"));

          const nextOutcome = slot.record.outcome === "GIVEN" ? "REFUSED" : "GIVEN";
          const btnCorrect = document.createElement("button");
          btnCorrect.type = "button";
          btnCorrect.className = "btn btn-sm";
          btnCorrect.textContent = `Void → ${labelStatus(nextOutcome)}`;
          btnCorrect.setAttribute(
            "aria-label",
            `Nurse Nadia voids record ${slot.record.id} and replaces with ${nextOutcome}`
          );
          btnCorrect.addEventListener("click", () => correctRecord(slot.record, nextOutcome));

          actions.append(btnDup, btnCorrect);
        }

        row.append(main, actions);
        return row;
      })
    );

    const prnGiven = records
      .filter((r) => !r.voidedAt && r.orderId === prnOrder.id && r.outcome === "GIVEN")
      .sort((a, b) => b.happenedMin - a.happenedMin);

    if (prnGiven.length === 0) {
      prnStatusText.textContent = "No doses given yet today · Allowed now";
    } else {
      const last = prnGiven[0];
      const nextAllowed = last.happenedMin + prnOrder.minHoursBetween * 60;
      const canGive = nowMinutes >= nextAllowed;
      prnStatusText.textContent = canGive
        ? `Last given at ${formatMinutes(last.happenedMin)} · 6h gap passed (${formatMinutes(nextAllowed)}) — allowed now`
        : `Last given at ${formatMinutes(last.happenedMin)} · Blocked until ${formatMinutes(nextAllowed)} (6h minimum gap)`;
    }
  }

  function attemptScheduled(dueTime, outcome) {
    const timeStr = formatMinutes(nowMinutes);
    const result = evaluateScheduledDose(scheduledOrder, dueTime, outcome, nowMinutes, records);
    if (result.ok) {
      records.push({
        id: nextRecordId++,
        orderId: scheduledOrder.id,
        dueTime,
        outcome,
        happenedMin: nowMinutes,
        recordedBy: "karim",
        replacesId: null,
        voidedAt: null,
        voidReason: null,
      });
      setFeedback("ok", `201 Created — ${result.message} at ${timeStr} Asia/Dhaka.`);
      addHistory(timeStr, "karim", `DOSE_${outcome}`, `Metformin 500 mg, due ${dueTime}`);
      announce(`201 Created: Metformin ${dueTime} recorded as ${outcome}.`);
    } else {
      setFeedback("err", `${result.httpStatus} Conflict (${result.reason}) — ${result.message}.`);
      addHistory(timeStr, "karim", "DOSE_BLOCKED", `Metformin 500 mg, due ${dueTime}: ${result.message}`);
      announce(`409 Conflict: ${result.message}`);
    }
    renderChart();
  }

  function correctRecord(oldRec, newOutcome) {
    const timeStr = formatMinutes(nowMinutes);
    oldRec.voidedAt = timeStr;
    oldRec.voidReason = "Corrected after nurse review";
    const replacement = {
      id: nextRecordId++,
      orderId: oldRec.orderId,
      dueTime: oldRec.dueTime,
      outcome: newOutcome,
      happenedMin: oldRec.happenedMin,
      recordedBy: "nadia",
      replacesId: oldRec.id,
      voidedAt: null,
      voidReason: null,
    };
    records.push(replacement);
    setFeedback(
      "warn",
      `200 OK — Record #${oldRec.id} (${oldRec.outcome}) voided and kept; replacement #${replacement.id} (${newOutcome}) points back via replaces_id=${oldRec.id}.`
    );
    addHistory(
      timeStr,
      "nadia",
      "DOSE_CORRECTED",
      `Metformin ${oldRec.dueTime}: ${oldRec.outcome} → ${newOutcome} (voided #${oldRec.id}, new #${replacement.id})`
    );
    announce(`Nurse Nadia corrected record ${oldRec.id} from ${oldRec.outcome} to ${newOutcome}.`);
    renderChart();
  }

  prnGiveBtn.addEventListener("click", () => {
    const timeStr = formatMinutes(nowMinutes);
    const result = evaluateAsNeededDose(prnOrder, "GIVEN", nowMinutes, records);
    if (result.ok) {
      records.push({
        id: nextRecordId++,
        orderId: prnOrder.id,
        dueTime: null,
        outcome: "GIVEN",
        happenedMin: nowMinutes,
        recordedBy: "karim",
        replacesId: null,
        voidedAt: null,
        voidReason: null,
      });
      setFeedback("ok", `201 Created — ${result.message} at ${timeStr} Asia/Dhaka.`);
      addHistory(timeStr, "karim", "DOSE_GIVEN", `Paracetamol 500 mg (as-needed) at ${timeStr}`);
      announce("201 Created: Paracetamol as-needed dose recorded.");
    } else {
      setFeedback("err", `${result.httpStatus} Conflict (${result.reason}) — ${result.message}.`);
      addHistory(timeStr, "karim", "DOSE_BLOCKED", `Paracetamol 500 mg: ${result.message}`);
      announce(`409 Conflict: ${result.message}`);
    }
    renderChart();
  });

  slider.addEventListener("input", () => {
    nowMinutes = Number(slider.value);
    renderChart();
  });

  document.querySelectorAll("#chart .preset-btn[data-time]").forEach((btn) => {
    btn.addEventListener("click", () => {
      nowMinutes = parseTimeToMinutes(btn.dataset.time);
      slider.value = String(nowMinutes);
      renderChart();
      announce(`Simulated clock set to ${btn.dataset.time} Asia/Dhaka.`);
    });
  });

  resetBtn.addEventListener("click", resetChartState);
  resetChartState();
}

/* ==========================================================================
   5. Simulation 3: Note Reader, Mismatch Checker & Nurse Approval
   ========================================================================== */
function initNoteCheckerSimulator() {
  const chartPills = document.getElementById("note-chart-pills");
  const noteInput = document.getElementById("note-input");
  const submitBtn = document.getElementById("note-submit-btn");
  const resetBtn = document.getElementById("note-reset-btn");
  const readerJson = document.getElementById("note-reader-json");
  const findingsList = document.getElementById("note-findings-list");
  const pendingCount = document.getElementById("note-pending-count");
  if (!noteInput || !submitBtn || !findingsList) return;

  const orders = [
    { id: 1, medicine: "Metformin", dose: "500 mg", asNeeded: false, times: ["20:00"] },
    { id: 2, medicine: "Amlodipine", dose: "5 mg", asNeeded: false, times: ["20:00"] },
  ];

  let nextFindingId = 1;
  let nextRecId = 100;
  let liveRecords = [];
  let findings = [];

  function resetNoteSim() {
    nextFindingId = 1;
    nextRecId = 100;
    liveRecords = [
      { id: 10, orderId: 1, dueTime: "20:00", outcome: "GIVEN", recordedBy: "karim", replacesId: null, voidedAt: null },
      { id: 11, orderId: 2, dueTime: "20:00", outcome: "GIVEN", recordedBy: "karim", replacesId: null, voidedAt: null },
    ];
    findings = [];
    noteInput.value = "Rahim spat out his Metformin. He also felt dizzy.";
    runCheck(false);
  }

  function renderNoteChart() {
    const chart = buildDayChart(orders, liveRecords, parseTimeToMinutes("20:15"));
    chartPills.replaceChildren(
      ...chart.map((slot) => {
        const div = document.createElement("div");
        div.className = "chart-mini-item";

        const left = document.createElement("div");
        const med = document.createElement("strong");
        med.textContent = `${slot.medicine} ${slot.dose}`;
        const time = document.createElement("span");
        time.className = "slot-sub";
        time.textContent = slot.record?.replacesId
          ? ` · ${slot.dueTime} · replaced #${slot.record.replacesId}`
          : ` · ${slot.dueTime} · live #${slot.record ? slot.record.id : "—"}`;
        left.append(med, time);

        const chip = document.createElement("span");
        const cls =
          slot.status === "GIVEN"
            ? "status-ok"
            : slot.status === "REFUSED" || slot.status === "MISSED"
              ? "status-err"
              : "status-warn";
        chip.className = `status-chip ${cls}`;
        chip.textContent = labelStatus(slot.status);

        div.append(left, chip);
        return div;
      })
    );
  }

  function renderFindings() {
    const openCount = findings.filter((f) => f.status === "PENDING").length;
    pendingCount.textContent = `${openCount} pending`;

    if (findings.length === 0) {
      findingsList.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "sim-feedback is-ok";
      empty.textContent =
        "No findings — either the note agrees with today’s chart or no dose event was matched by the offline word rules.";
      findingsList.append(empty);
      return;
    }

    findingsList.replaceChildren(
      ...findings.map((f) => {
        const card = document.createElement("article");
        card.className = `finding-card${f.status !== "PENDING" ? " is-closed" : ""}`;

        const kindCls =
          f.kind === "MISMATCH" || f.kind === "POSSIBLE_INCIDENT"
            ? "status-err"
            : f.kind === "MISSING_RECORD"
              ? "status-warn"
              : "status-accent";

        const statusCls =
          f.status === "APPROVED"
            ? "status-ok"
            : f.status === "DISMISSED"
              ? ""
              : "status-warn";

        const head = document.createElement("div");
        head.className = "note-subhead";
        const kindChip = document.createElement("span");
        kindChip.className = `status-chip ${kindCls}`;
        kindChip.textContent = labelStatus(f.kind);
        const statusChip = document.createElement("span");
        statusChip.className = `status-chip ${statusCls}`.trim();
        statusChip.textContent = labelStatus(f.status);
        head.append(kindChip, statusChip);

        const quote = document.createElement("blockquote");
        quote.className = "finding-quote";
        quote.textContent = `“${f.evidence}”`;

        const msg = document.createElement("p");
        msg.className = "finding-msg";
        msg.textContent = f.message;

        card.append(head, quote, msg);

        if (f.status === "PENDING") {
          const actions = document.createElement("div");
          actions.className = "finding-actions";

          const btnApprove = document.createElement("button");
          btnApprove.type = "button";
          btnApprove.className = "btn btn-primary btn-sm";
          btnApprove.textContent =
            f.kind === "MISMATCH"
              ? `Approve as Nurse (${f.outcome})`
              : "Approve & Acknowledge";
          btnApprove.addEventListener("click", () => decideFinding(f, "APPROVED"));

          const btnDismiss = document.createElement("button");
          btnDismiss.type = "button";
          btnDismiss.className = "btn btn-sm";
          btnDismiss.textContent = "Dismiss";
          btnDismiss.addEventListener("click", () => decideFinding(f, "DISMISSED"));

          actions.append(btnApprove, btnDismiss);
          card.append(actions);
        }

        return card;
      })
    );
  }

  function decideFinding(finding, decision) {
    finding.status = decision;
    if (decision === "APPROVED" && finding.kind === "MISMATCH" && finding.doseId != null) {
      const oldRec = liveRecords.find((r) => !r.voidedAt && r.id === finding.doseId);
      if (oldRec) {
        oldRec.voidedAt = "20:18";
        const replacement = {
          id: nextRecId++,
          orderId: oldRec.orderId,
          dueTime: oldRec.dueTime,
          outcome: finding.outcome,
          recordedBy: "nadia",
          replacesId: oldRec.id,
          voidedAt: null,
        };
        liveRecords.push(replacement);
        addHistory(
          "20:18",
          "nadia",
          "DOSE_CORRECTED",
          `Voided #${oldRec.id} (${oldRec.outcome}) → #${replacement.id} (${finding.outcome})`
        );
      }
    }
    addHistory("20:18", "nadia", `FINDING_${decision}`, finding.message);
    announce(`Finding ${decision.toLowerCase()} by Nurse Nadia.`);
    renderNoteChart();
    renderFindings();
  }

  function runCheck(logToHistory = true) {
    const noteText = noteInput.value.trim();
    if (!noteText) {
      readerJson.textContent = "// Enter a caregiver note above to run RuleNoteReader.";
      findings = [];
      renderNoteChart();
      renderFindings();
      return;
    }

    const reading = readNoteWithRules(noteText, orders.map((o) => o.medicine));
    readerJson.textContent = JSON.stringify(reading, null, 2);

    const chart = buildDayChart(orders, liveRecords, parseTimeToMinutes("20:15"));
    const checked = checkNoteAgainstChart(noteText, reading, chart, [], liveRecords);
    findings = checked.map((item) => ({
      ...item,
      id: nextFindingId++,
      status: "PENDING",
    }));

    if (logToHistory) {
      addHistory("20:15", "karim", "NOTE_ADDED", `“${noteText}” → ${findings.length} finding(s)`);
      announce(`Note checked: ${findings.length} finding${findings.length === 1 ? "" : "s"} queued for Nurse Nadia.`);
    }

    renderNoteChart();
    renderFindings();
  }

  submitBtn.addEventListener("click", () => runCheck(true));
  resetBtn.addEventListener("click", resetNoteSim);

  document.querySelectorAll("#notes .preset-btn[data-note]").forEach((btn) => {
    btn.addEventListener("click", () => {
      noteInput.value = btn.dataset.note;
      runCheck(true);
    });
  });

  resetNoteSim();
}

/* ==========================================================================
   6. Simulation 4: Role-Scoped Access & Append-Only Trigger
   ========================================================================== */
function initAccessSimulator() {
  const userBtns = [...document.querySelectorAll("#access .seg-btn[data-user]")];
  const endpointBtns = [...document.querySelectorAll("#access .endpoint-btn[data-endpoint]")];
  const requestLabel = document.getElementById("access-request-label");
  const statusBadge = document.getElementById("access-status-badge");
  const responseOut = document.getElementById("access-response-out");
  const tamperBtn = document.getElementById("tamper-history-btn");
  const tamperFeedback = document.getElementById("tamper-feedback");
  if (!requestLabel || !responseOut) return;

  let currentUser = "nadia";
  let currentEndpoint = "list-people";

  function runAccess(logHistory = false) {
    const res = simulateApiAccess(currentUser, currentEndpoint);
    const user = DEMO_USERS[currentUser];
    requestLabel.textContent = `Simulated HTTP response as ${user.username} (${user.role})`;
    statusBadge.textContent = res.label;
    statusBadge.className = `status-chip ${res.status === 200 ? "status-ok" : "status-err"}`;
    responseOut.textContent = JSON.stringify(res.body, null, 2);

    if (logHistory) {
      if (res.auditAction) {
        addHistory("20:20", currentUser, res.auditAction, res.auditDetail);
      } else if (res.status === 403) {
        addHistory("20:20", currentUser, "ACCESS_DENIED", `${currentEndpoint} → 403 Forbidden`);
      }
    }
  }

  userBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentUser = btn.dataset.user;
      userBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      runAccess(true);
      announce(`Switched simulated account to ${currentUser}.`);
    });
  });

  endpointBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentEndpoint = btn.dataset.endpoint;
      endpointBtns.forEach((b) => {
        if (b === btn) b.setAttribute("aria-current", "true");
        else b.removeAttribute("aria-current");
      });
      runAccess(true);
    });
  });

  if (tamperBtn && tamperFeedback) {
    tamperBtn.addEventListener("click", () => {
      tamperFeedback.hidden = false;
      tamperFeedback.className = "sim-feedback is-err";
      tamperFeedback.textContent =
        "PostgreSQL ERROR: history is append-only (blocked by trigger history_is_append_only in V1__core.sql).";
      addHistory("20:21", currentUser, "DELETE_BLOCKED", "PostgreSQL trigger refused DELETE FROM history");
      announce("PostgreSQL trigger blocked DELETE FROM history.");
    });
  }

  runAccess(false);
}

/* ==========================================================================
   7. Copy Buttons & Environment Variables Disclosure
   ========================================================================== */
function initCopyButtons() {
  document.querySelectorAll(".copy-btn[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      const original = btn.textContent;
      try {
        await navigator.clipboard.writeText(target.textContent);
        btn.textContent = "Copied";
        announce("Code copied to clipboard.");
      } catch {
        btn.textContent = "Copy failed";
      }
      setTimeout(() => {
        btn.textContent = original;
      }, 1800);
    });
  });
}

function initEnvDisclosure() {
  const toggle = document.getElementById("env-toggle-btn");
  const panel = document.getElementById("env-config-panel");
  if (!toggle || !panel) return;

  toggle.addEventListener("click", () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
    toggle.textContent = expanded ? "Show Environment Variables" : "Hide Environment Variables";
    panel.hidden = expanded;
  });
}

/* ==========================================================================
   8. Boot
   ========================================================================== */
addHistory("20:00", "karim", "DOSE_GIVEN", "Metformin 500 mg, due 20:00 (initial simulation state)");
initOpeningHandover();
initRaceSimulator();
initDayChartSimulator();
initNoteCheckerSimulator();
initAccessSimulator();
initCopyButtons();
initEnvDisclosure();
