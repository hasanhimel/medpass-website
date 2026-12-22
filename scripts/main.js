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
   1. Progressive Popover Polyfill (only loaded if native Popover is missing)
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

/* ==========================================================================
   2. Adaptive Navbar (Inline vs. Popover via ResizeObserver)
   ========================================================================== */
function initAdaptiveNavbar() {
  const header = document.getElementById("site-header");
  const inner = document.getElementById("header-inner");
  const menu = document.getElementById("site-menu");
  if (!header || !inner || !menu) return;

  let lastCollapsedWidth = 0;

  function updateNavLayout() {
    const wasWide = header.classList.contains("is-wide");
    if (!wasWide && header.clientWidth <= lastCollapsedWidth) {
      return;
    }

    const wasOpen = !wasWide && menu.matches(":popover-open");
    header.classList.add("is-measuring");
    menu.removeAttribute("popover");
    header.classList.add("is-wide");

    const fitsInline = inner.scrollWidth <= inner.clientWidth + 1;

    if (fitsInline) {
      header.classList.add("is-wide");
      menu.removeAttribute("popover");
      lastCollapsedWidth = 0;
    } else {
      header.classList.remove("is-wide");
      menu.setAttribute("popover", "auto");
      lastCollapsedWidth = header.clientWidth;
      if (wasOpen && typeof menu.showPopover === "function") {
        try {
          menu.showPopover();
        } catch {
          // ignore if polyfill not loaded yet
        }
      }
    }

    requestAnimationFrame(() => {
      header.classList.remove("is-measuring");
    });
  }

  const menuBtn = document.getElementById("menu-button");
  if (menuBtn) {
    menu.addEventListener("toggle", (e) => {
      menuBtn.setAttribute("aria-expanded", String(e.newState === "open"));
    });
  }

  // Close mobile popover when clicking an anchor link
  menu.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (link && !header.classList.contains("is-wide") && typeof menu.hidePopover === "function") {
      try {
        menu.hidePopover();
      } catch {
        // ignore
      }
    }
  });

  const ro = new ResizeObserver(() => updateNavLayout());
  ro.observe(header);
  ro.observe(menu);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(updateNavLayout);
  }
  updateNavLayout();

  // Scrollspy for active section indication
  const navLinks = [...menu.querySelectorAll('a[href^="#"]')];
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  if (sections.length) {
    const spy = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const id = `#${visible.target.id}`;
        for (const link of navLinks) {
          if (link.getAttribute("href") === id) {
            link.setAttribute("aria-current", "location");
          } else {
            link.removeAttribute("aria-current");
          }
        }
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: [0.1, 0.4] }
    );
    sections.forEach((sec) => spy.observe(sec));
  }
}

/* ==========================================================================
   3. Scroll Reveal Fallback (only if native scroll-driven animation absent)
   ========================================================================== */
function initScrollRevealFallback() {
  const supportsViewTimeline = CSS.supports("(animation-timeline: view()) and (animation-range: entry)");
  const prefersMotion = matchMedia("(prefers-reduced-motion: no-preference)").matches;
  if (supportsViewTimeline || !prefersMotion) return;

  const targets = [...document.querySelectorAll(".reveal")];
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("reveal-fallback-visible");
          entry.target.classList.remove("reveal-fallback-hidden");
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08 }
  );

  for (const el of targets) {
    el.classList.add("reveal-fallback-hidden");
    observer.observe(el);
  }
}

/* ==========================================================================
   4. Accessible Workbench Tabs (Selection Follows Focus + beforematch)
   ========================================================================== */
function initTabs() {
  const tablist = document.getElementById("sim-tablist");
  if (!tablist) return;

  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((t) => document.getElementById(t.dataset.panel)).filter(Boolean);

  function selectTab(targetTab, { moveFocus = false } = {}) {
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i];
      const panel = panels[i];
      const isSelected = tab === targetTab;
      tab.setAttribute("aria-selected", String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
      tab.toggleAttribute("focusgroupstart", isSelected);
      if (panel) {
        if (isSelected) {
          panel.removeAttribute("hidden");
        } else {
          panel.hidden = "until-found";
        }
      }
    }
    targetTab.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (moveFocus) targetTab.focus();
  }

  tablist.addEventListener("click", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  });

  tablist.addEventListener("keydown", (e) => {
    const current = e.target.closest('[role="tab"]');
    if (!current) return;
    const index = tabs.indexOf(current);
    let next = -1;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;

    e.preventDefault();
    selectTab(tabs[next], { moveFocus: true });
  });

  // Sync tab selection if browser find-in-page matches inside a hidden=until-found panel
  panels.forEach((panel, i) => {
    panel.addEventListener("beforematch", () => {
      selectTab(tabs[i]);
    });
  });
}

/* ==========================================================================
   5. Shared Simulated Append-Only History Log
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
      } else if (entry.action.includes("CORRECTED") || entry.action.includes("APPROVED") || entry.action.includes("GIVEN")) {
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
   6. Simulation 1: 20-Request Double-Dose Race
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

  let mode = "scheduled"; // 'scheduled' | 'prn'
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
    guardLabel.textContent =
      mode === "scheduled"
        ? "Guard: partial unique index one_live_record_per_scheduled_dose"
        : "Guard: SELECT … FOR UPDATE row lock + 6-hour minimum gap";

    grid.replaceChildren(
      ...Array.from({ length: 20 }, (_, i) => {
        const div = document.createElement("div");
        div.className = "race-slot";
        div.dataset.index = String(i);
        div.innerHTML = `<span>Req #${String(i + 1).padStart(2, "0")}</span><span>READY</span>`;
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
      `<span class="t-dim"># Click "Fire 20 concurrent requests" to run the race.</span>`;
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
    const medLabel = mode === "scheduled" ? "Metformin 500 mg, due 20:00" : "Paracetamol 500 mg (as-needed)";

    let ok = 0;
    let err = 0;

    // Shuffle arrival order while guaranteeing the winner arrives first
    const order = Array.from({ length: 20 }, (_, i) => i).filter((i) => i !== winnerIndex);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const arrivalOrder = [winnerIndex, ...order];

    slots.forEach((slot) => {
      slot.classList.add("is-racing");
      slot.lastElementChild.textContent = "SENT";
    });

    arrivalOrder.forEach((slotIdx, step) => {
      const delay = reducedMotion ? 0 : 70 + step * 28;
      const tid = setTimeout(() => {
        const slot = slots[slotIdx];
        slot.classList.remove("is-racing");
        if (slotIdx === winnerIndex) {
          ok += 1;
          slot.classList.add("is-won");
          slot.lastElementChild.textContent = "201 OK";
        } else {
          err += 1;
          slot.classList.add("is-blocked");
          slot.lastElementChild.textContent = "409 BLK";
        }
        countOk.textContent = `201 Created: ${ok}`;
        countErr.textContent = `409 Conflict: ${err}`;

        if (step === arrivalOrder.length - 1) {
          running = false;
          fireBtn.disabled = false;
          terminal.innerHTML =
            `<span class="t-dim"># Simulated result (matches CI assertion on real PostgreSQL)</span>\n` +
            `<span class="t-ok">   1 201 Created</span>   (Req #${String(winnerIndex + 1).padStart(2, "0")} committed)\n` +
            `<span class="t-err">  19 409 Conflict (blocked: ${reasonCode})</span>\n\n` +
            `<span class="t-dim"># History entries written in the same transactions:</span>\n` +
            `karim  DOSE_GIVEN    x1   (${medLabel})\n` +
            `karim  DOSE_BLOCKED  x19  (${reasonMsg})`;

          addHistory("20:00", "karim", "DOSE_GIVEN", `${medLabel} (winner: Req #${winnerIndex + 1})`);
          addHistory("20:00", "karim", "DOSE_BLOCKED", `${medLabel}: ${reasonMsg} (x19 concurrent attempts)`);
          announce(`Race simulation complete: 1 request returned 201 Created and 19 returned 409 Conflict (${reasonCode}).`);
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
   7. Simulation 2: Day Chart & Time Window Simulator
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
    // Initial state mirrors DoseRulesTest.theChartShowsWhatWasGivenMissedDueAndUpcoming
    // + DoseRulesTest.asNeededDoseIsAllowedAgainExactlyWhenTheGapHasPassed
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

  function statusBadgeClass(status) {
    if (status === "GIVEN") return "badge-ok";
    if (status === "REFUSED" || status === "MISSED") return "badge-err";
    if (status === "DUE") return "badge-warn";
    return "badge-neutral";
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

        const badge = document.createElement("span");
        badge.className = `badge ${statusBadgeClass(slot.status)}`;
        badge.textContent = slot.status;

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
        main.append(t, badge, info);

        const actions = document.createElement("div");
        actions.className = "slot-actions";

        if (!slot.record) {
          const btnGive = document.createElement("button");
          btnGive.type = "button";
          btnGive.className = "btn btn-primary btn-sm";
          btnGive.textContent = "Record GIVEN";
          btnGive.setAttribute("aria-label", `Record Metformin ${slot.dueTime} as given`);
          btnGive.addEventListener("click", () => attemptScheduled(slot.dueTime, "GIVEN"));

          const btnRefuse = document.createElement("button");
          btnRefuse.type = "button";
          btnRefuse.className = "btn btn-secondary btn-sm";
          btnRefuse.textContent = "Refused";
          btnRefuse.setAttribute("aria-label", `Record Metformin ${slot.dueTime} as refused`);
          btnRefuse.addEventListener("click", () => attemptScheduled(slot.dueTime, "REFUSED"));

          actions.append(btnGive, btnRefuse);
        } else {
          const btnDup = document.createElement("button");
          btnDup.type = "button";
          btnDup.className = "btn btn-secondary btn-sm";
          btnDup.textContent = "Try double dose";
          btnDup.setAttribute("aria-label", `Attempt duplicate Metformin ${slot.dueTime}`);
          btnDup.addEventListener("click", () => attemptScheduled(slot.dueTime, "GIVEN"));

          const nextOutcome = slot.record.outcome === "GIVEN" ? "REFUSED" : "GIVEN";
          const btnCorrect = document.createElement("button");
          btnCorrect.type = "button";
          btnCorrect.className = "btn btn-secondary btn-sm";
          btnCorrect.textContent = `Nurse void → ${nextOutcome}`;
          btnCorrect.setAttribute("aria-label", `Nurse Nadia voids record ${slot.record.id} and replaces with ${nextOutcome}`);
          btnCorrect.addEventListener("click", () => correctRecord(slot.record, nextOutcome));

          actions.append(btnDup, btnCorrect);
        }

        row.append(main, actions);
        return row;
      })
    );

    // As-needed summary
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
      const newRec = {
        id: nextRecordId++,
        orderId: scheduledOrder.id,
        dueTime,
        outcome,
        happenedMin: nowMinutes,
        recordedBy: "karim",
        replacesId: null,
        voidedAt: null,
        voidReason: null,
      };
      records.push(newRec);
      setFeedback("ok", `201 Created — ${result.message} at ${timeStr} Asia/Dhaka.`);
      addHistory(timeStr, "karim", `DOSE_${outcome}`, `Metformin 500 mg, due ${dueTime}`);
      announce(`201 Created: Metformin ${dueTime} recorded as ${outcome}.`);
    } else {
      setFeedback("err", `${result.httpStatus} Conflict (${result.reason}) — ${result.message}`);
      addHistory(timeStr, "karim", "DOSE_BLOCKED", `Metformin 500 mg, due ${dueTime}: ${result.message}`);
      announce(`409 Conflict: ${result.message}`);
    }
    renderChart();
  }

  function correctRecord(oldRec, newOutcome) {
    const timeStr = formatMinutes(nowMinutes);
    const reason = "Corrected after nurse review";
    oldRec.voidedAt = timeStr;
    oldRec.voidReason = reason;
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
      `Metformin ${oldRec.dueTime}: ${oldRec.outcome} -> ${newOutcome} (voided #${oldRec.id}, new #${replacement.id})`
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
      setFeedback("err", `${result.httpStatus} Conflict (${result.reason}) — ${result.message}`);
      addHistory(timeStr, "karim", "DOSE_BLOCKED", `Paracetamol 500 mg: ${result.message}`);
      announce(`409 Conflict: ${result.message}`);
    }
    renderChart();
  });

  slider.addEventListener("input", () => {
    nowMinutes = Number(slider.value);
    renderChart();
  });

  document.querySelectorAll("#panel-chart .preset-btn[data-time]").forEach((btn) => {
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
   8. Simulation 3: Note Reader, Mismatch Checker & Nurse Approval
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
        const badgeCls =
          slot.status === "GIVEN"
            ? "badge-ok"
            : slot.status === "REFUSED" || slot.status === "MISSED"
              ? "badge-err"
              : "badge-warn";
        div.innerHTML =
          `<strong>${slot.medicine}</strong> <span>${slot.dueTime}</span> ` +
          `<span class="badge ${badgeCls}">${slot.status}</span>` +
          (slot.record?.replacesId ? `<span class="slot-sub">(replaced #${slot.record.replacesId})</span>` : "");
        return div;
      })
    );
  }

  function renderFindings() {
    const openCount = findings.filter((f) => f.status === "PENDING").length;
    pendingCount.textContent = `${openCount} pending`;

    if (findings.length === 0) {
      findingsList.innerHTML =
        `<div class="sim-feedback is-ok">No findings — either the note agrees with today’s chart or no dose event was matched by the offline word rules.</div>`;
      return;
    }

    findingsList.replaceChildren(
      ...findings.map((f) => {
        const card = document.createElement("article");
        card.className = `finding-card${f.status !== "PENDING" ? " is-closed" : ""}`;

        const kindBadgeCls =
          f.kind === "MISMATCH" || f.kind === "POSSIBLE_INCIDENT"
            ? "badge-err"
            : f.kind === "MISSING_RECORD"
              ? "badge-warn"
              : "badge-info";

        const head = document.createElement("div");
        head.className = "race-summary-row";
        head.style.paddingBlockEnd = "0.45rem";
        head.innerHTML =
          `<span class="badge ${kindBadgeCls}">${f.kind}</span>` +
          `<span class="badge ${f.status === "APPROVED" ? "badge-ok" : f.status === "DISMISSED" ? "badge-neutral" : "badge-warn"}">${f.status}</span>`;

        const quote = document.createElement("blockquote");
        quote.className = "finding-quote";
        quote.style.margin = "0";
        quote.textContent = `“${f.evidence}”`;

        const msg = document.createElement("p");
        msg.style.fontSize = "0.9rem";
        msg.textContent = f.message;

        card.append(head, quote, msg);

        if (f.status === "PENDING") {
          const actions = document.createElement("div");
          actions.className = "finding-actions";

          const btnApprove = document.createElement("button");
          btnApprove.type = "button";
          btnApprove.className = "btn btn-accent btn-sm";
          btnApprove.textContent =
            f.kind === "MISMATCH"
              ? `Nurse Nadia: Approve (change to ${f.outcome})`
              : "Nurse Nadia: Approve (acknowledge)";
          btnApprove.addEventListener("click", () => decideFinding(f, "APPROVED"));

          const btnDismiss = document.createElement("button");
          btnDismiss.type = "button";
          btnDismiss.className = "btn btn-secondary btn-sm";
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
        oldRec.voidedAt = "20:16";
        const newRec = {
          id: nextRecId++,
          orderId: oldRec.orderId,
          dueTime: oldRec.dueTime,
          outcome: finding.outcome,
          recordedBy: "nadia",
          replacesId: oldRec.id,
          voidedAt: null,
        };
        liveRecords.push(newRec);
        addHistory(
          "20:16",
          "nadia",
          "DOSE_CORRECTED",
          `Metformin/chart: ${oldRec.outcome} -> ${finding.outcome}, because: "${finding.evidence}"`
        );
      }
    }
    addHistory("20:16", "nadia", `FINDING_${decision}`, finding.message);
    renderNoteChart();
    renderFindings();
    announce(`Finding ${decision.toLowerCase()} by Nurse Nadia.`);
  }

  function runCheck(logToHistory = true) {
    const text = noteInput.value.trim();
    if (!text) return;

    const medicines = orders.map((o) => o.medicine);
    const reading = readNoteWithRules(text, medicines);
    const chart = buildDayChart(orders, liveRecords, parseTimeToMinutes("20:15"));
    const rawFindings = checkNoteAgainstChart(text, reading, chart, [], liveRecords);

    findings = rawFindings.map((f) => ({
      ...f,
      id: nextFindingId++,
      status: "PENDING",
    }));

    readerJson.textContent =
      `// RuleNoteReader.read() output (offline word rules)\n` +
      JSON.stringify(reading, null, 2);

    if (logToHistory) {
      addHistory("20:15", "karim", "NOTE_ADDED", `"${text.slice(0, 72)}${text.length > 72 ? "…" : ""}" (${findings.length} finding${findings.length === 1 ? "" : "s"})`);
      announce(`Note checked: ${findings.length} finding${findings.length === 1 ? "" : "s"} created.`);
    }

    renderNoteChart();
    renderFindings();
  }

  submitBtn.addEventListener("click", () => runCheck(true));
  resetBtn.addEventListener("click", resetNoteSim);

  document.querySelectorAll("#panel-notes .preset-btn[data-note]").forEach((btn) => {
    btn.addEventListener("click", () => {
      noteInput.value = btn.dataset.note;
      runCheck(true);
    });
  });

  resetNoteSim();
}

/* ==========================================================================
   9. Simulation 4: Access Control & Append-Only Trigger
   ========================================================================== */
function initAccessSimulator() {
  const userBtns = [...document.querySelectorAll("#panel-access .seg-btn[data-user]")];
  const endpointBtns = [...document.querySelectorAll("#panel-access .endpoint-btn[data-endpoint]")];
  const reqLabel = document.getElementById("access-request-label");
  const statusBadge = document.getElementById("access-status-badge");
  const responseOut = document.getElementById("access-response-out");
  const tamperBtn = document.getElementById("tamper-history-btn");
  const tamperFeedback = document.getElementById("tamper-feedback");
  if (!userBtns.length || !responseOut) return;

  let activeUser = "nadia";
  let activeEndpoint = "list-people";

  function runAccessCheck(logAudit = false) {
    const res = simulateApiAccess(activeUser, activeEndpoint);
    const userInfo = DEMO_USERS[activeUser];
    reqLabel.textContent = `Simulated HTTP response as ${userInfo.username} (${userInfo.role})`;
    statusBadge.textContent = res.label;
    statusBadge.className = `badge ${res.status === 200 ? "badge-ok" : "badge-err"}`;
    responseOut.textContent = JSON.stringify(res.body, null, 2);

    if (logAudit && res.auditAction) {
      addHistory("20:20", activeUser, res.auditAction, res.auditDetail);
    } else if (logAudit && res.status === 403) {
      addHistory("20:20", activeUser, "ACCESS_DENIED", `403 on ${activeEndpoint}`);
    }
  }

  userBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeUser = btn.dataset.user;
      userBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      runAccessCheck(true);
      announce(`Switched simulated user to ${activeUser}.`);
    });
  });

  endpointBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeEndpoint = btn.dataset.endpoint;
      endpointBtns.forEach((b) => {
        if (b === btn) b.setAttribute("aria-current", "true");
        else b.removeAttribute("aria-current");
      });
      runAccessCheck(true);
    });
  });

  tamperBtn.addEventListener("click", () => {
    tamperFeedback.hidden = false;
    tamperFeedback.className = "sim-feedback is-err";
    tamperFeedback.textContent =
      "PostgreSQL ERROR: history is append-only (blocked by BEFORE UPDATE OR DELETE OR TRUNCATE trigger history_is_append_only in V1__core.sql).";
    announce("PostgreSQL blocked the delete attempt: history is append-only.");
  });

  runAccessCheck(false);
}

/* ==========================================================================
   10. Copy-to-Clipboard Buttons
   ========================================================================== */
function initCopyButtons() {
  document.querySelectorAll(".copy-btn[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent);
        const orig = btn.textContent;
        btn.textContent = "Copied";
        announce("Code copied to clipboard.");
        setTimeout(() => {
          btn.textContent = orig;
        }, 1600);
      } catch {
        btn.textContent = "Copy failed";
      }
    });
  });
}

/* ==========================================================================
   Boot
   ========================================================================== */
initAdaptiveNavbar();
initScrollRevealFallback();
initTabs();
initRaceSimulator();
initDayChartSimulator();
initNoteCheckerSimulator();
initAccessSimulator();
initCopyButtons();

// Seed the simulated history drawer with a clean initial line
addHistory("20:00", "nadia", "ORDER_ADDED", "Metformin 500 mg for Rahim Uddin (made-up demo)");
