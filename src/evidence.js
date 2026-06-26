// Evidence layer: match the complaint to a transaction and judge consistency.
// Pure functions over the extracted signals + the provided transaction_history.
import { normalizePhone } from "./extract.js";

function txAmount(t) {
  const n = Number(t?.amount);
  return Number.isFinite(n) ? n : null;
}
function txHour(t) {
  const d = new Date(t?.timestamp);
  return Number.isNaN(d.getTime()) ? null : d.getUTCHours();
}
function txTime(t) {
  const d = new Date(t?.timestamp);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

// Does this transaction's counterparty match any phone/token from the complaint?
function counterpartyMatches(t, counterparties) {
  const cp = String(t?.counterparty || "");
  if (!cp) return false;
  const cpPhone = normalizePhone(cp);
  if (cpPhone && counterparties.phones.includes(cpPhone)) return true;
  const cpUpper = cp.toUpperCase();
  return counterparties.tokens.some((tok) => tok === cpUpper || cpUpper.includes(tok) || tok.includes(cpUpper));
}

// Count how many history entries share a (normalized) counterparty.
function counterpartyFrequency(history, counterparty) {
  const target = normalizePhone(counterparty) || String(counterparty || "").toUpperCase();
  if (!target) return 0;
  return history.filter((t) => {
    const c = t?.counterparty;
    if (!c) return false;
    return (normalizePhone(c) || String(c).toUpperCase()) === target;
  }).length;
}

// Detect a duplicate-payment group: >=2 non-failed entries with the same amount
// AND the same counterparty. Returns the latest entry's id as the relevant one
// (the suspected duplicate), per SAMPLE-10.
export function detectDuplicate(history) {
  const groups = new Map();
  for (const t of history) {
    const amt = txAmount(t);
    const cp = t?.counterparty;
    const status = String(t?.status || "");
    if (amt == null || !cp || status === "failed" || status === "reversed") continue;
    const key = `${amt}::${normalizePhone(cp) || String(cp).toUpperCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  for (const [, group] of groups) {
    if (group.length >= 2) {
      const sorted = [...group].sort((a, b) => (txTime(a) ?? 0) - (txTime(b) ?? 0));
      const latest = sorted[sorted.length - 1];
      return { isDuplicate: true, latestId: latest?.transaction_id ?? null, group: sorted };
    }
  }
  return { isDuplicate: false, latestId: null, group: [] };
}

// Match the complaint to the most plausible transaction.
// Returns the matched transaction, whether the match is ambiguous, and context
// flags used downstream for case_type and verdict.
export function matchTransactions(extracted, history) {
  const list = Array.isArray(history) ? history : [];
  const primaryAmount = extracted.amounts[0] ?? null;
  const { counterparties, time } = extracted;

  // Score every transaction.
  const scored = list.map((t) => {
    let score = 0;
    const amt = txAmount(t);
    const amountMatch = primaryAmount != null && amt === primaryAmount;
    if (amountMatch) score += 100;
    else if (amt != null && extracted.amounts.includes(amt)) score += 70;
    const cpMatch = counterpartyMatches(t, counterparties);
    if (cpMatch) score += 100;
    const h = txHour(t);
    if (time.hour != null && h != null && Math.abs(h - time.hour) <= 2) score += 25;
    // recency tiebreak (newer = slightly higher)
    const tt = txTime(t);
    if (tt != null) score += Math.min(20, tt / 1e13);
    return { t, score, amountMatch, cpMatch };
  });

  // How many transactions match the primary amount exactly?
  const amountMatches = scored.filter((s) => s.amountMatch);

  // Best by score.
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const best = ranked[0] && ranked[0].score >= 70 ? ranked[0] : null;

  // Ambiguity: 2+ transactions tie on the primary amount and no counterparty
  // signal singles one out (SAMPLE-08).
  let ambiguous = false;
  if (amountMatches.length >= 2) {
    const cpHits = amountMatches.filter((s) => s.cpMatch);
    if (cpHits.length !== 1) ambiguous = true;
  }

  const matched = best ? best.t : null;
  const matchedCounterpartyFreq = matched ? counterpartyFrequency(list, matched.counterparty) : 0;

  return {
    matched,
    matchedHasCounterpartyMatch: best?.cpMatch ?? false,
    matchedHasAmountMatch: best?.amountMatch ?? false,
    ambiguous,
    amountMatchCount: amountMatches.length,
    establishedRecipient: matchedCounterpartyFreq >= 2,
    historyEmpty: list.length === 0,
    hadAnySignal: extracted.amounts.length > 0 || counterparties.phones.length > 0 || counterparties.tokens.length > 0,
  };
}

// Compute evidence_verdict given the resolved case_type and match context.
export function computeVerdict(caseType, extracted, match) {
  // Safety-only / no-history / no-relevant-transaction situations.
  if (caseType === "phishing_or_social_engineering") return "insufficient_data";
  // Duplicate is evidenced by the matching pair itself (two equal charges),
  // so it is consistent even though >=2 amount matches would otherwise read as ambiguous.
  if (caseType === "duplicate_payment") return "consistent";
  if (match.historyEmpty) return "insufficient_data";
  if (match.ambiguous) return "insufficient_data";
  if (!match.matched) return "insufficient_data";

  const t = match.matched;
  const status = String(t.status || "");

  // wrong_transfer to an established recipient contradicts the "wrong" claim.
  if (caseType === "wrong_transfer" && match.establishedRecipient) return "inconsistent";

  // payment_failed: complaint says it failed — consistent iff status reflects a failure.
  if (caseType === "payment_failed") {
    if (status === "failed") return "consistent";
    if (status === "completed") return "inconsistent";
    return "consistent";
  }

  // Explicit failed-vs-completed contradiction for other transfer-type claims.
  if (extracted.signals.failed && status === "completed") return "inconsistent";

  // Default: the matched transaction plausibly supports the complaint.
  return "consistent";
}

// Resolve the final relevant_transaction_id.
export function resolveRelevantId(caseType, match, duplicate) {
  if (caseType === "duplicate_payment" && duplicate.isDuplicate) return duplicate.latestId;
  if (caseType === "phishing_or_social_engineering") return null;
  if (match.ambiguous) return null;
  if (!match.matched) return null;
  return match.matched.transaction_id ?? null;
}
