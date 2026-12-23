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

const announcer = document.getElementById("sr-announcer");
function announce(text) {
  if (!announcer) return;
  announcer.textContent = "";
  requestAnimationFrame(() => {
    announcer.textContent = text;
  });
}

const LABELS = {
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
const label = (k) => LABELS[k] || k;

/* ==========================================================================
   Tabs (selection follows focus + URL sync + beforematch)
   ========================================================================== */
function initTabs() {
  const list = document.getElementById("demo-tablist");
  if (!list) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((t) => document.getElementById(t.dataset.panel));

  function select(target, { moveFocus = false, syncUrl = true } = {}) {
    tabs.forEach((tab, i) => {
      const active = tab === target;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      tab.toggleAttribute("focusgroupstart", active);
      if (panels[i]) {
        if (active) panels[i].removeAttribute("hidden");
        else panels[i].hidden = "until-found";
      }
    });
    if (moveFocus) target.focus();
    if (syncUrl) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("tab", target.id.replace("tab-", ""));
        history.replaceState(null, "", url.pathname + url.search);
      } catch {
        // ignore
      }
    }
  }

  list.addEventListener("click", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) select(tab);
  });

  list.addEventListener("keydown", (e) => {
    const cur = e.target.closest('[role="tab"]');
    if (!cur) return;
    const i = tabs.indexOf(cur);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    select(tabs[next], { moveFocus: true });
  });

  panels.forEach((p, i) => p?.addEventListener("beforematch", () => select(tabs[i])));

  try {
    const q = new URLSearchParams(window.location.search).get("tab");
    const match = q && tabs.find((t) => t.id === `tab-${q}`);
    if (match) select(match, { syncUrl: false });
  } catch {
    // ignore
  }
}

/* ==========================================================================
   Shared Append-Only History
   ========================================================================== */
const historyLog = [];
const historyList = document.getElementById("history-list");
const historyCount = document.getElementById("history-count");

function addHistory(time, user, action, detail) {
  historyLog.unshift({ time, user, action, detail });
  if (!historyList || !historyCount) return;
  historyCount.textContent = `${historyLog.length} ${historyLog.length === 1 ? "entry" : "entries"}`;
  historyList.replaceChildren(
    ...historyLog.slice(0, 50).map((e) => {
      const li = document.createElement("li");
      li.className = "history-item";
      const t = document.createElement("span");
      t.textContent = e.time;
      const u = document.createElement("span");
      u.textContent = e.user;
      const a = document.createElement("strong");
      a.textContent = e.action;
      const d = document.createElement("span");
      d.textContent = e.detail;
      li.append(t, u, a, d);
      return li;
    })
  );
}

/* ==========================================================================
   1. 20-Request Race
   ========================================================================== */
function initRace() {
  const grid = document.getElementById("race-grid");
  const out = document.getElementById("race-console");
  const okEl = document.getElementById("race-ok");
  const errEl = document.getElementById("race-err");
  const guardEl = document.getElementById("race-guard");
  const fireBtn = document.getElementById("race-fire");
  const resetBtn = document.getElementById("race-reset");
  const schedBtn = document.getElementById("race-scheduled");
  const prnBtn = document.getElementById("race-prn");
  if (!grid || !fireBtn) return;

  let mode = "scheduled";
  let running = false;
  let timers = [];

  const clear = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };

  function idle() {
    clear();
    running = false;
    fireBtn.disabled = false;
    okEl.textContent = "201 Created: 0";
    errEl.textContent = "409 Conflict: 0";
    guardEl.textContent =
      mode === "scheduled"
        ? "Partial unique index on (order_id, due_at) where voided_at IS NULL"
        : "SELECT … FOR UPDATE row lock + 6-hour minimum gap";

    grid.replaceChildren(
      ...Array.from({ length: 20 }, (_, i) => {
        const div = document.createElement("div");
        div.className = "race-cell";
        const a = document.createElement("span");
        a.textContent = `#${String(i + 1).padStart(2, "0")}`;
        const b = document.createElement("span");
        b.textContent = "Ready";
        div.append(a, b);
        return div;
      })
    );

    const payload =
      mode === "scheduled"
        ? '{"dueAt":"2026-03-10T20:00:00+06:00","outcome":"GIVEN"}'
        : '{"dueAt":null,"outcome":"GIVEN"}';
    out.textContent =
      `# Browser simulation of scripts/demo.sh\n` +
      `for _ in $(seq 20); do\n` +
      `  curl -u karim:demo -X POST /api/orders/${mode === "scheduled" ? 1 : 2}/doses -d '${payload}' &\n` +
      `done`;
  }

  function fire() {
    if (running) return;
    idle();
    running = true;
    fireBtn.disabled = true;

    const cells = [...grid.querySelectorAll(".race-cell")];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const winner = Math.floor(Math.random() * 20);
    const reason = mode === "scheduled" ? "ALREADY_RECORDED" : "TOO_SOON_SINCE_LAST_DOSE";
    const med = mode === "scheduled" ? "Metformin 500 mg (20:00)" : "Paracetamol 500 mg (as-needed)";

    const rest = Array.from({ length: 20 }, (_, i) => i).filter((i) => i !== winner);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    const order = [winner, ...rest];

    cells.forEach((c) => {
      c.classList.add("is-racing");
      c.lastElementChild.textContent = "Sent";
    });

    let ok = 0;
    let err = 0;
    order.forEach((idx, step) => {
      const tid = setTimeout(() => {
        const c = cells[idx];
        c.classList.remove("is-racing");
        if (idx === winner) {
          ok += 1;
          c.classList.add("is-won");
          c.lastElementChild.textContent = "201 Saved";
        } else {
          err += 1;
          c.classList.add("is-blocked");
          c.lastElementChild.textContent = "409 Blocked";
        }
        okEl.textContent = `201 Created: ${ok}`;
        errEl.textContent = `409 Conflict: ${err}`;
        if (step === order.length - 1) {
          running = false;
          fireBtn.disabled = false;
          out.textContent =
            `   1 201 Created   (#${String(winner + 1).padStart(2, "0")} committed)\n` +
            `  19 409 Conflict  (${reason})\n` +
            `karim  DOSE_GIVEN    x1  (${med})\n` +
            `karim  DOSE_BLOCKED  x19`;
          addHistory("20:00", "karim", "DOSE_GIVEN", `${med} (#${winner + 1})`);
          addHistory("20:00", "karim", "DOSE_BLOCKED", `${med}: ${reason} (x19)`);
          announce(`Race complete: 1 created, 19 blocked (${reason}).`);
        }
      }, reduced ? 0 : 45 + step * 20);
      timers.push(tid);
    });
  }

  schedBtn.addEventListener("click", () => {
    mode = "scheduled";
    schedBtn.setAttribute("aria-pressed", "true");
    prnBtn.setAttribute("aria-pressed", "false");
    idle();
  });
  prnBtn.addEventListener("click", () => {
    mode = "prn";
    schedBtn.setAttribute("aria-pressed", "false");
    prnBtn.setAttribute("aria-pressed", "true");
    idle();
  });
  fireBtn.addEventListener("click", fire);
  resetBtn.addEventListener("click", idle);
  idle();
}

/* ==========================================================================
   2. Day Chart
   ========================================================================== */
function initChart() {
  const slider = document.getElementById("chart-slider");
  const clockEl = document.getElementById("chart-time");
  const slotsEl = document.getElementById("chart-slots");
  const msgEl = document.getElementById("chart-msg");
  const prnMeta = document.getElementById("prn-meta");
  const prnGive = document.getElementById("prn-give");
  const resetBtn = document.getElementById("chart-reset");
  if (!slider || !slotsEl) return;

  const sched = { id: 1, medicine: "Metformin", dose: "500 mg", asNeeded: false, times: ["08:00", "12:00", "20:00", "23:00"] };
  const prn = { id: 2, medicine: "Paracetamol", dose: "500 mg", asNeeded: true, minHoursBetween: 6, times: [] };

  let nextId = 10;
  let now = parseTimeToMinutes("20:10");
  let records = [];

  const setMsg = (tone, text) => {
    msgEl.className = `note-bar${tone ? ` is-${tone}` : ""}`;
    msgEl.textContent = text;
  };

  function reset() {
    nextId = 10;
    now = parseTimeToMinutes("20:10");
    slider.value = String(now);
    records = [
      { id: 1, orderId: 1, dueTime: "08:00", outcome: "GIVEN", happenedMin: parseTimeToMinutes("08:05"), recordedBy: "karim", replacesId: null, voidedAt: null },
      { id: 2, orderId: 2, dueTime: null, outcome: "GIVEN", happenedMin: parseTimeToMinutes("08:00"), recordedBy: "karim", replacesId: null, voidedAt: null },
    ];
    setMsg("", "At 20:10 Asia/Dhaka: Given (08:00), Missed (12:00), Due (20:00), Upcoming (23:00).");
    render();
  }

  function render() {
    clockEl.textContent = formatMinutes(now);
    const chart = buildDayChart([sched], records, now);
    slotsEl.replaceChildren(
      ...chart.map((slot) => {
        const row = document.createElement("div");
        row.className = "slot-item";

        const left = document.createElement("div");
        left.className = "slot-left";
        const time = document.createElement("span");
        time.className = "slot-time tabular";
        time.textContent = slot.dueTime;

        const tone = slot.status === "GIVEN" ? "tag--ok" : slot.status === "MISSED" || slot.status === "REFUSED" ? "tag--err" : slot.status === "DUE" ? "tag--warn" : "";
        const chip = document.createElement("span");
        chip.className = `tag ${tone}`.trim();
        chip.textContent = label(slot.status);

        const text = document.createElement("div");
        const med = document.createElement("strong");
        med.textContent = `${slot.medicine} ${slot.dose}`;
        const sub = document.createElement("div");
        sub.className = "slot-meta";
        sub.textContent = slot.record
          ? slot.record.replacesId
            ? `Record #${slot.record.id} · replaced #${slot.record.replacesId} by ${slot.record.recordedBy}`
            : `Record #${slot.record.id} · ${slot.record.recordedBy} at ${formatMinutes(slot.record.happenedMin)}`
          : `Opens ${formatMinutes(slot.dueMin - 60)} · Missed after ${formatMinutes(slot.dueMin + 60)}`;
        text.append(med, sub);
        left.append(time, chip, text);

        const acts = document.createElement("div");
        acts.className = "demo-actions";
        if (!slot.record) {
          const g = document.createElement("button");
          g.type = "button";
          g.className = "s-btn s-btn--solid";
          g.textContent = "Record Given";
          g.addEventListener("click", () => record(slot.dueTime, "GIVEN"));

          const r = document.createElement("button");
          r.type = "button";
          r.className = "s-btn";
          r.textContent = "Refused";
          r.addEventListener("click", () => record(slot.dueTime, "REFUSED"));
          acts.append(g, r);
        } else {
          const dup = document.createElement("button");
          dup.type = "button";
          dup.className = "s-btn";
          dup.textContent = "Try Duplicate";
          dup.addEventListener("click", () => record(slot.dueTime, "GIVEN"));

          const next = slot.record.outcome === "GIVEN" ? "REFUSED" : "GIVEN";
          const corr = document.createElement("button");
          corr.type = "button";
          corr.className = "s-btn";
          corr.textContent = `Void → ${label(next)}`;
          corr.addEventListener("click", () => correct(slot.record, next));
          acts.append(dup, corr);
        }

        row.append(left, acts);
        return row;
      })
    );

    const lastPrn = records.filter((r) => !r.voidedAt && r.orderId === 2 && r.outcome === "GIVEN").sort((a, b) => b.happenedMin - a.happenedMin)[0];
    if (!lastPrn) {
      prnMeta.textContent = "No doses today · Allowed now";
    } else {
      const nextOk = lastPrn.happenedMin + 360;
      prnMeta.textContent =
        now >= nextOk
          ? `Last given ${formatMinutes(lastPrn.happenedMin)} · Allowed now`
          : `Last given ${formatMinutes(lastPrn.happenedMin)} · Blocked until ${formatMinutes(nextOk)}`;
    }
  }

  function record(dueTime, outcome) {
    const t = formatMinutes(now);
    const res = evaluateScheduledDose(sched, dueTime, outcome, now, records);
    if (res.ok) {
      records.push({ id: nextId++, orderId: 1, dueTime, outcome, happenedMin: now, recordedBy: "karim", replacesId: null, voidedAt: null });
      setMsg("ok", `201 Created — ${res.message} at ${t}.`);
      addHistory(t, "karim", `DOSE_${outcome}`, `Metformin 500 mg (${dueTime})`);
    } else {
      setMsg("err", `${res.httpStatus} Conflict (${res.reason}) — ${res.message}.`);
      addHistory(t, "karim", "DOSE_BLOCKED", `Metformin (${dueTime}): ${res.message}`);
    }
    render();
  }

  function correct(oldRec, outcome) {
    const t = formatMinutes(now);
    oldRec.voidedAt = t;
    const rep = { id: nextId++, orderId: oldRec.orderId, dueTime: oldRec.dueTime, outcome, happenedMin: oldRec.happenedMin, recordedBy: "nadia", replacesId: oldRec.id, voidedAt: null };
    records.push(rep);
    setMsg("warn", `200 OK — Voided #${oldRec.id}; live #${rep.id} (${label(outcome)}) links via replaces_id=${oldRec.id}.`);
    addHistory(t, "nadia", "DOSE_CORRECTED", `#${oldRec.id} → #${rep.id} (${outcome})`);
    render();
  }

  prnGive.addEventListener("click", () => {
    const t = formatMinutes(now);
    const res = evaluateAsNeededDose(prn, "GIVEN", now, records);
    if (res.ok) {
      records.push({ id: nextId++, orderId: 2, dueTime: null, outcome: "GIVEN", happenedMin: now, recordedBy: "karim", replacesId: null, voidedAt: null });
      setMsg("ok", `201 Created — ${res.message} at ${t}.`);
      addHistory(t, "karim", "DOSE_GIVEN", `Paracetamol 500 mg at ${t}`);
    } else {
      setMsg("err", `${res.httpStatus} Conflict (${res.reason}) — ${res.message}.`);
      addHistory(t, "karim", "DOSE_BLOCKED", `Paracetamol: ${res.message}`);
    }
    render();
  });

  slider.addEventListener("input", () => {
    now = Number(slider.value);
    render();
  });

  document.querySelectorAll("#panel-chart .preset[data-time]").forEach((b) => {
    b.addEventListener("click", () => {
      now = parseTimeToMinutes(b.dataset.time);
      slider.value = String(now);
      render();
    });
  });

  resetBtn.addEventListener("click", reset);
  reset();
}

/* ==========================================================================
   3. Note Check
   ========================================================================== */
function initNotes() {
  const input = document.getElementById("note-text");
  const runBtn = document.getElementById("note-run");
  const resetBtn = document.getElementById("note-reset");
  const jsonEl = document.getElementById("note-json");
  const chartEl = document.getElementById("note-chart");
  const findingsEl = document.getElementById("note-findings");
  const pendingEl = document.getElementById("note-pending");
  if (!input || !runBtn) return;

  const orders = [
    { id: 1, medicine: "Metformin", dose: "500 mg", asNeeded: false, times: ["20:00"] },
    { id: 2, medicine: "Amlodipine", dose: "5 mg", asNeeded: false, times: ["20:00"] },
  ];

  let nextRec = 100;
  let live = [];
  let findings = [];

  function reset() {
    nextRec = 100;
    live = [
      { id: 10, orderId: 1, dueTime: "20:00", outcome: "GIVEN", recordedBy: "karim", replacesId: null, voidedAt: null },
      { id: 11, orderId: 2, dueTime: "20:00", outcome: "GIVEN", recordedBy: "karim", replacesId: null, voidedAt: null },
    ];
    findings = [];
    input.value = "Rahim spat out his Metformin. He also felt dizzy.";
    check(false);
  }

  function render() {
    const chart = buildDayChart(orders, live, parseTimeToMinutes("20:15"));
    chartEl.replaceChildren(
      ...chart.map((s) => {
        const row = document.createElement("div");
        row.className = "slot-item";
        const left = document.createElement("div");
        const b = document.createElement("strong");
        b.textContent = `${s.medicine} ${s.dose}`;
        const m = document.createElement("span");
        m.className = "slot-meta";
        m.textContent = s.record?.replacesId ? ` · replaced #${s.record.replacesId}` : ` · 20:00`;
        left.append(b, m);
        const tag = document.createElement("span");
        tag.className = `tag ${s.status === "GIVEN" ? "tag--ok" : "tag--err"}`;
        tag.textContent = label(s.status);
        row.append(left, tag);
        return row;
      })
    );

    const open = findings.filter((f) => f.status === "PENDING").length;
    pendingEl.textContent = `${open} pending`;

    if (!findings.length) {
      const ok = document.createElement("div");
      ok.className = "note-bar is-ok";
      ok.textContent = "No findings — note agrees with chart or no rule matched.";
      findingsEl.replaceChildren(ok);
      return;
    }

    findingsEl.replaceChildren(
      ...findings.map((f) => {
        const card = document.createElement("article");
        card.className = `finding${f.status !== "PENDING" ? " is-closed" : ""}`;

        const head = document.createElement("div");
        head.className = "demo-intro";
        const k = document.createElement("span");
        k.className = `tag ${f.kind === "MISMATCH" || f.kind === "POSSIBLE_INCIDENT" ? "tag--err" : "tag--warn"}`;
        k.textContent = label(f.kind);
        const st = document.createElement("span");
        st.className = `tag ${f.status === "APPROVED" ? "tag--ok" : ""}`.trim();
        st.textContent = label(f.status);
        head.append(k, st);

        const q = document.createElement("blockquote");
        q.textContent = `“${f.evidence}”`;
        const p = document.createElement("p");
        p.textContent = f.message;
        card.append(head, q, p);

        if (f.status === "PENDING") {
          const acts = document.createElement("div");
          acts.className = "demo-actions";
          const app = document.createElement("button");
          app.type = "button";
          app.className = "s-btn s-btn--solid";
          app.textContent = f.kind === "MISMATCH" ? `Approve (${label(f.outcome)})` : "Approve";
          app.addEventListener("click", () => decide(f, "APPROVED"));

          const dis = document.createElement("button");
          dis.type = "button";
          dis.className = "s-btn";
          dis.textContent = "Dismiss";
          dis.addEventListener("click", () => decide(f, "DISMISSED"));
          acts.append(app, dis);
          card.append(acts);
        }
        return card;
      })
    );
  }

  function decide(f, decision) {
    f.status = decision;
    if (decision === "APPROVED" && f.kind === "MISMATCH" && f.doseId != null) {
      const old = live.find((r) => !r.voidedAt && r.id === f.doseId);
      if (old) {
        old.voidedAt = "20:18";
        const rep = { id: nextRec++, orderId: old.orderId, dueTime: old.dueTime, outcome: f.outcome, recordedBy: "nadia", replacesId: old.id, voidedAt: null };
        live.push(rep);
        addHistory("20:18", "nadia", "DOSE_CORRECTED", `#${old.id} → #${rep.id} (${f.outcome})`);
      }
    }
    addHistory("20:18", "nadia", `FINDING_${decision}`, f.message);
    render();
  }

  function check(log = true) {
    const text = input.value.trim();
    if (!text) {
      jsonEl.textContent = "{}";
      findings = [];
      render();
      return;
    }
    const reading = readNoteWithRules(text, orders.map((o) => o.medicine));
    jsonEl.textContent = JSON.stringify(reading, null, 2);
    const chart = buildDayChart(orders, live, parseTimeToMinutes("20:15"));
    findings = checkNoteAgainstChart(text, reading, chart, [], live).map((item) => ({ ...item, status: "PENDING" }));
    if (log) addHistory("20:15", "karim", "NOTE_ADDED", `${findings.length} finding(s)`);
    render();
  }

  runBtn.addEventListener("click", () => check(true));
  resetBtn.addEventListener("click", reset);
  document.querySelectorAll("#panel-notes .preset[data-note]").forEach((b) => {
    b.addEventListener("click", () => {
      input.value = b.dataset.note;
      check(true);
    });
  });
  reset();
}

/* ==========================================================================
   4. Access & Trigger
   ========================================================================== */
function initAccess() {
  const userBtns = [...document.querySelectorAll("#panel-access [data-user]")];
  const routeBtns = [...document.querySelectorAll("#panel-access [data-endpoint]")];
  const whoEl = document.getElementById("access-who");
  const statusEl = document.getElementById("access-status");
  const outEl = document.getElementById("access-out");
  const tamperBtn = document.getElementById("tamper-btn");
  const tamperMsg = document.getElementById("tamper-msg");
  if (!whoEl) return;

  let user = "nadia";
  let ep = "list-people";

  function run(log = false) {
    const res = simulateApiAccess(user, ep);
    const u = DEMO_USERS[user];
    whoEl.textContent = `Response as ${u.username} (${u.role})`;
    statusEl.textContent = res.label;
    statusEl.className = `tag ${res.status === 200 ? "tag--ok" : "tag--err"}`;
    outEl.textContent = JSON.stringify(res.body, null, 2);
    if (log) {
      if (res.auditAction) addHistory("20:20", user, res.auditAction, res.auditDetail);
      else if (res.status === 403) addHistory("20:20", user, "ACCESS_DENIED", `${ep} → 403`);
    }
  }

  userBtns.forEach((b) =>
    b.addEventListener("click", () => {
      user = b.dataset.user;
      userBtns.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      run(true);
    })
  );
  routeBtns.forEach((b) =>
    b.addEventListener("click", () => {
      ep = b.dataset.endpoint;
      routeBtns.forEach((x) => (x === b ? x.setAttribute("aria-current", "true") : x.removeAttribute("aria-current")));
      run(true);
    })
  );
  tamperBtn?.addEventListener("click", () => {
    tamperMsg.hidden = false;
    tamperMsg.textContent = "PostgreSQL ERROR: history is append-only (trigger history_is_append_only).";
    addHistory("20:21", user, "DELETE_BLOCKED", "Trigger refused DELETE FROM history");
  });
  run(false);
}

addHistory("20:00", "karim", "DOSE_GIVEN", "Metformin 500 mg (initial simulation)");
initTabs();
initRace();
initChart();
initNotes();
initAccess();
