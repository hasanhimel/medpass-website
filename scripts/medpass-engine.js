/**
 * Faithful browser-side simulation of MedPass backend rules.
 * Mirrors the real Java & SQL logic in https://github.com/hasanhimel/medpass:
 *   - application.yml (Asia/Dhaka, 60m early-window, 60m late-window)
 *   - DayChart.java
 *   - DoseService.java
 *   - RuleNoteReader.java
 *   - PartOfDay.java
 *   - NoteChecker.java
 *   - V1__core.sql & V1000__demo_people.sql
 *
 * All people, orders, and notes are made up. Runs purely in the browser.
 */

export const MEDPASS_DEFAULTS = Object.freeze({
  zone: "Asia/Dhaka",
  earlyWindowMin: 60,
  lateWindowMin: 60,
});

/** Made-up demo accounts from V1000__demo_people.sql */
export const DEMO_USERS = Object.freeze({
  nadia: { username: "nadia", role: "NURSE", label: "Nadia (Nurse)", assignedPersonIds: [1, 2] },
  karim: { username: "karim", role: "CAREGIVER", label: "Karim (Caregiver)", assignedPersonIds: [1] },
  salma: { username: "salma", role: "CAREGIVER", label: "Salma (Caregiver)", assignedPersonIds: [2] },
});

/** Made-up demo people from V1000__demo_people.sql */
export const DEMO_PEOPLE = Object.freeze([
  { id: 1, fullName: "Rahim Uddin", caregivers: ["karim"] },
  { id: 2, fullName: "Amina Khatun", caregivers: ["salma"] },
]);

export function parseTimeToMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function formatMinutes(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Exact port of PartOfDay.of(LocalTime) */
export function partOfDayOf(hhmm) {
  const hour = Number(hhmm.split(":")[0]);
  if (hour >= 4 && hour < 12) return "MORNING";
  if (hour >= 12 && hour < 17) return "AFTERNOON";
  return "EVENING";
}

/**
 * Exact port of DayChart.build(...) from DayChart.java.
 * @param {Array} orders - scheduled orders with { id, medicine, dose, asNeeded, times: ["08:00", ...] }
 * @param {Array} liveRecords - non-voided dose records { id, orderId, dueTime, outcome, happenedAt, recordedBy, replacesId }
 * @param {number} nowMinutes - simulated clock in minutes from 00:00 Asia/Dhaka
 * @param {number} earlyWindowMin - default 60
 * @param {number} lateWindowMin - default 60
 */
export function buildDayChart(
  orders,
  liveRecords,
  nowMinutes,
  earlyWindowMin = MEDPASS_DEFAULTS.earlyWindowMin,
  lateWindowMin = MEDPASS_DEFAULTS.lateWindowMin
) {
  const slots = [];
  for (const order of orders) {
    if (order.asNeeded) continue;
    for (const dueTime of order.times) {
      const dueMin = parseTimeToMinutes(dueTime);
      const record =
        liveRecords.find((r) => !r.voidedAt && r.orderId === order.id && r.dueTime === dueTime) || null;

      let status;
      if (record) {
        status = record.outcome;
      } else if (nowMinutes < dueMin - earlyWindowMin) {
        status = "UPCOMING";
      } else if (nowMinutes > dueMin + lateWindowMin) {
        status = "MISSED";
      } else {
        status = "DUE";
      }

      slots.push({
        orderId: order.id,
        medicine: order.medicine,
        dose: order.dose,
        dueTime,
        dueMin,
        status,
        record,
      });
    }
  }

  slots.sort((a, b) => a.dueMin - b.dueMin || a.medicine.localeCompare(b.medicine));
  return slots;
}

/** Exact port of DoseService.recordScheduled(...) */
export function evaluateScheduledDose(order, dueTime, outcome, nowMinutes, allRecords, earlyWindowMin = 60) {
  if (!dueTime || !order.times.includes(dueTime)) {
    return {
      ok: false,
      httpStatus: 400,
      reason: "INVALID_TIME",
      message: `This order has no dose due at ${dueTime}`,
    };
  }
  const dueMin = parseTimeToMinutes(dueTime);
  if (nowMinutes < dueMin - earlyWindowMin) {
    return {
      ok: false,
      httpStatus: 409,
      reason: "TOO_EARLY",
      message: "Too early: this dose is not due yet",
    };
  }
  const existing = allRecords.find(
    (r) => !r.voidedAt && r.orderId === order.id && r.dueTime === dueTime
  );
  if (existing) {
    return {
      ok: false,
      httpStatus: 409,
      reason: "ALREADY_RECORDED",
      message: "This dose already has a record",
    };
  }
  return {
    ok: true,
    httpStatus: 201,
    reason: null,
    message: `${order.medicine} ${order.dose}, due ${dueTime} recorded as ${outcome}`,
  };
}

/** Exact port of DoseService.recordAsNeeded(...) */
export function evaluateAsNeededDose(order, outcome, nowMinutes, allRecords) {
  if (outcome === "MISSED") {
    return {
      ok: false,
      httpStatus: 400,
      reason: "INVALID_OUTCOME",
      message: "An as-needed dose has no due time and cannot be missed",
    };
  }
  if (outcome === "GIVEN") {
    const givenRecords = allRecords
      .filter((r) => !r.voidedAt && r.orderId === order.id && r.outcome === "GIVEN")
      .sort((a, b) => b.happenedMin - a.happenedMin);

    if (givenRecords.length > 0) {
      const allowedFromMin = givenRecords[0].happenedMin + order.minHoursBetween * 60;
      if (nowMinutes < allowedFromMin) {
        return {
          ok: false,
          httpStatus: 409,
          reason: "TOO_SOON_SINCE_LAST_DOSE",
          message: `Too soon: next dose allowed from ${formatMinutes(allowedFromMin)}`,
        };
      }
    }
  }
  return {
    ok: true,
    httpStatus: 201,
    reason: null,
    message: `${order.medicine} ${order.dose} (as-needed) recorded as ${outcome}`,
  };
}

/* ==========================================================================
   Exact port of RuleNoteReader.java
   ========================================================================== */

const CLAUSE_BREAK = /(?<=[.!?;])\s+|,?\s+(?=but\b|however\b)|\n+/i;
const ANY_MEDICINE = /\b(?:tablets?|pills?|medicines?|medications?|meds|dose|doses|capsules?)\b/i;
const NOT_AN_EVENT = /\b(?:will|if|remember|needs? to|should|going to|tomorrow|order more)\b/i;
const WARNING_SIGN = /\b(?:fell|fall|dizzy|fainted|seizure|choked|choking|vomited|vomiting|bleeding|unconscious|rash|hit (?:his|her|their) head)\b/i;

/** Checked in this exact order, matching RuleNoteReader.java */
const OUTCOME_RULES = [
  { regex: /\b(?:did not|didn't)\s+refuse\b/i, outcome: "GIVEN" },
  { regex: /\b(?:held|hold|withheld|skip|skipped)\b/i, outcome: "HELD" },
  { regex: /\b(?:forgot|missed|not given|ran out)\b/i, outcome: "MISSED" },
  {
    regex: /\b(?:refused|refuses|refusing|spat|spit|threw|pushed|(?:did not|didn't|would not|wouldn't) (?:take|swallow|have))\b/i,
    outcome: "REFUSED",
  },
  { regex: /\b(?:gave|given|took|taken|swallowed|administered|had)\b/i, outcome: "GIVEN" },
];

const PART_RULES = [
  { regex: /\b(?:morning|breakfast)\b/i, part: "MORNING" },
  { regex: /\b(?:afternoon|lunch)\b/i, part: "AFTERNOON" },
  { regex: /\b(?:evening|tonight|night|dinner|bedtime)\b/i, part: "EVENING" },
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstRuleMatch(rules, clause, valueKey) {
  for (const rule of rules) {
    if (rule.regex.test(clause)) {
      return rule[valueKey];
    }
  }
  return null;
}

/**
 * Exact port of RuleNoteReader.read(String note, List<String> medicines).
 */
export function readNoteWithRules(note, medicines) {
  const doses = [];
  const warningSigns = [];
  const clauses = note.split(CLAUSE_BREAK);

  for (const part of clauses) {
    const clause = part.trim();
    if (!clause) continue;

    if (WARNING_SIGN.test(clause)) {
      warningSigns.push(clause);
    }

    const outcome = firstRuleMatch(OUTCOME_RULES, clause, "outcome");
    if (!outcome || NOT_AN_EVENT.test(clause)) {
      continue;
    }

    const partOfDay = firstRuleMatch(PART_RULES, clause, "part");
    const named = medicines
      .filter((m) => new RegExp(`\\b${escapeRegex(m)}\\b`, "i").test(clause))
      .map((m) => ({ medicine: m, outcome, partOfDay, evidence: clause }));

    if (named.length > 0) {
      doses.push(...named);
    } else if (ANY_MEDICINE.test(clause)) {
      doses.push({ medicine: null, outcome, partOfDay, evidence: clause });
    }
  }

  return { doses, warningSigns };
}

/* ==========================================================================
   Exact port of NoteChecker.java
   ========================================================================== */

function isQuote(note, words) {
  return Boolean(words && words.trim() && note.includes(words));
}

function makeReviewFinding(evidence, message) {
  return {
    kind: "NEEDS_REVIEW",
    evidence,
    message,
    orderId: null,
    dueTime: null,
    doseId: null,
    outcome: null,
  };
}

/**
 * Exact port of NoteChecker.check(...)
 */
export function checkNoteAgainstChart(note, reading, chart, asNeededOrders, liveRecords) {
  const findings = [];

  for (const claim of reading.doses || []) {
    if (!claim || !claim.outcome || !isQuote(note, claim.evidence)) {
      findings.push(makeReviewFinding(note, "A claim could not be traced to the words of the note"));
      continue;
    }

    const asNeededOrder = claim.medicine
      ? asNeededOrders.find((o) => o.medicine.toLowerCase() === claim.medicine.toLowerCase())
      : null;

    if (asNeededOrder) {
      const agrees = liveRecords.some(
        (r) => !r.voidedAt && r.orderId === asNeededOrder.id && r.outcome === claim.outcome
      );
      if (!agrees) {
        findings.push(
          makeReviewFinding(
            claim.evidence,
            `The note says ${asNeededOrder.medicine} was ${claim.outcome}, but no as-needed record today says so`
          )
        );
      }
      continue;
    }

    const candidates = chart.filter((slot) => {
      if (slot.status === "UPCOMING") return false;
      if (claim.medicine != null && slot.medicine.toLowerCase() !== claim.medicine.toLowerCase()) {
        return false;
      }
      if (claim.partOfDay != null && claim.partOfDay !== partOfDayOf(slot.dueTime)) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0 || (claim.medicine == null && candidates.length > 1)) {
      findings.push(
        makeReviewFinding(
          claim.evidence,
          candidates.length === 0
            ? "No dose on today's chart fits this note"
            : "This could mean more than one dose"
        )
      );
      continue;
    }

    // Pick latest due slot among candidates
    const slot = candidates.reduce((latest, cur) => (cur.dueMin > latest.dueMin ? cur : latest));
    if (!slot.record) {
      findings.push({
        kind: "MISSING_RECORD",
        evidence: claim.evidence,
        message: `The note says ${slot.medicine} was ${claim.outcome}, but there is no record`,
        orderId: slot.orderId,
        dueTime: slot.dueTime,
        doseId: null,
        outcome: claim.outcome,
      });
    } else if (slot.record.outcome !== claim.outcome) {
      findings.push({
        kind: "MISMATCH",
        evidence: claim.evidence,
        message: `The record says ${slot.medicine} was ${slot.record.outcome}, but the note says ${claim.outcome}`,
        orderId: slot.orderId,
        dueTime: slot.dueTime,
        doseId: slot.record.id,
        outcome: claim.outcome,
      });
    }
  }

  for (const sign of reading.warningSigns || []) {
    if (isQuote(note, sign)) {
      findings.push({
        kind: "POSSIBLE_INCIDENT",
        evidence: sign,
        message: "Possible incident. Consider an incident report.",
        orderId: null,
        dueTime: null,
        doseId: null,
        outcome: null,
      });
    } else {
      findings.push(makeReviewFinding(note, "A warning sign could not be traced to the words of the note"));
    }
  }

  return findings;
}

/* ==========================================================================
   AccessGuard simulation (matches SecurityConfig.java + AccessGuard.java)
   ========================================================================== */

export function simulateApiAccess(username, endpointKey) {
  const user = DEMO_USERS[username];
  if (!user) {
    return { status: 401, label: "401 Unauthorized", body: { title: "Unauthorized", detail: "HTTP Basic login required" } };
  }

  const isNurse = user.role === "NURSE";
  const canSeePerson = (personId) => isNurse || user.assignedPersonIds.includes(personId);

  switch (endpointKey) {
    case "list-people": {
      const visible = DEMO_PEOPLE.filter((p) => canSeePerson(p.id)).map((p) => ({
        id: p.id,
        fullName: p.fullName,
      }));
      return { status: 200, label: "200 OK", body: visible };
    }
    case "chart-rahim": {
      if (!canSeePerson(1)) {
        return {
          status: 403,
          label: "403 Forbidden",
          body: { title: "Forbidden", detail: "You are not assigned to person 1 (Rahim Uddin)" },
        };
      }
      return {
        status: 200,
        label: "200 OK",
        auditAction: "CHART_VIEWED",
        auditDetail: "2026-03-10 (Rahim Uddin)",
        body: [
          { orderId: 1, medicine: "Metformin", dose: "500 mg", dueAt: "2026-03-10T20:00:00+06:00", status: "GIVEN" },
        ],
      };
    }
    case "chart-amina": {
      if (!canSeePerson(2)) {
        return {
          status: 403,
          label: "403 Forbidden",
          body: { title: "Forbidden", detail: "You are not assigned to person 2 (Amina Khatun)" },
        };
      }
      return {
        status: 200,
        label: "200 OK",
        auditAction: "CHART_VIEWED",
        auditDetail: "2026-03-10 (Amina Khatun)",
        body: [
          { orderId: 2, medicine: "Amlodipine", dose: "5 mg", dueAt: "2026-03-10T08:00:00+06:00", status: "DUE" },
        ],
      };
    }
    case "correct-dose": {
      if (!isNurse) {
        return {
          status: 403,
          label: "403 Forbidden",
          body: { title: "Forbidden", detail: "Only users with role NURSE may correct a dose" },
        };
      }
      return {
        status: 200,
        label: "200 OK",
        body: {
          id: 2,
          orderId: 1,
          outcome: "REFUSED",
          replacesId: 1,
          recordedBy: "nadia",
          comment: "Old record #1 voided, never deleted",
        },
      };
    }
    case "get-findings": {
      if (!isNurse) {
        return {
          status: 403,
          label: "403 Forbidden",
          body: { title: "Forbidden", detail: "Only users with role NURSE may view or decide on findings" },
        };
      }
      return {
        status: 200,
        label: "200 OK",
        body: [
          {
            findingId: 1,
            person: "Rahim Uddin",
            kind: "MISMATCH",
            evidence: "Rahim spat out his Metformin.",
            message: "The record says Metformin was GIVEN, but the note says REFUSED",
          },
        ],
      };
    }
    case "get-history": {
      if (!isNurse) {
        return {
          status: 403,
          label: "403 Forbidden",
          body: { title: "Forbidden", detail: "Only users with role NURSE may read the history log" },
        };
      }
      return {
        status: 200,
        label: "200 OK",
        body: [
          { username: "nadia", action: "FINDING_APPROVED", detail: "The record says Metformin was GIVEN, but the note says REFUSED" },
          { username: "nadia", action: "DOSE_CORRECTED", detail: "Metformin: GIVEN -> REFUSED" },
          { username: "karim", action: "NOTE_ADDED", detail: "note 1" },
          { username: "karim", action: "DOSE_BLOCKED", detail: "Metformin 500 mg: This dose already has a record (x19)" },
          { username: "karim", action: "DOSE_GIVEN", detail: "Metformin 500 mg" },
        ],
      };
    }
    default:
      return { status: 404, label: "404 Not Found", body: { title: "Not Found" } };
  }
}
