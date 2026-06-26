// Schema, enums, and request validation for QueueStorm Investigator.
// Enum values MUST match the problem statement exactly (case/plural/spelling).
//
// Validation philosophy:
//  - STRICT on the two required fields (ticket_id, complaint): a missing/blank
//    one yields a controlled 400 (or 422 for a present-but-empty complaint).
//  - PERMISSIVE on everything optional: odd-but-non-critical values are tolerated
//    and sanitized rather than rejected, because the engine must never crash and
//    a brittle 400 on an optional field is a low-value failure mode.
// Implemented with plain JS (no schema lib) for predictable behavior and a
// smaller dependency surface.

// ---- Canonical enum value sets (exact spelling — do not change) ----
export const LANGUAGE = ["en", "bn", "mixed"];
export const CHANNEL = ["in_app_chat", "call_center", "email", "merchant_portal", "field_agent"];
export const USER_TYPE = ["customer", "merchant", "agent", "unknown"];
export const TXN_TYPE = ["transfer", "payment", "cash_in", "cash_out", "settlement", "refund"];
export const TXN_STATUS = ["completed", "failed", "pending", "reversed"];

export const EVIDENCE_VERDICT = ["consistent", "inconsistent", "insufficient_data"];
export const CASE_TYPE = [
  "wrong_transfer",
  "payment_failed",
  "refund_request",
  "duplicate_payment",
  "merchant_settlement_delay",
  "agent_cash_in_issue",
  "phishing_or_social_engineering",
  "other",
];
export const SEVERITY = ["low", "medium", "high", "critical"];
export const DEPARTMENT = [
  "customer_support",
  "dispute_resolution",
  "payments_ops",
  "merchant_operations",
  "agent_operations",
  "fraud_risk",
];

const MAX_COMPLAINT = 20000;
const MAX_HISTORY = 200;

function optionalString(v) {
  return typeof v === "string" ? v : undefined;
}

// Validate + normalize a request body.
// Returns { ok:true, data } or { ok:false, code, message }.
export function validateRequest(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: 400, message: "Request body must be a JSON object." };
  }

  // ticket_id: required. Accept string or number (normalize to string).
  let ticketId = body.ticket_id;
  if (typeof ticketId === "number" && Number.isFinite(ticketId)) ticketId = String(ticketId);
  if (typeof ticketId !== "string" || ticketId.trim().length === 0) {
    return { ok: false, code: 400, message: "Missing or invalid required field: ticket_id." };
  }

  // complaint: required. Must be a string. Missing/non-string → 400; empty → 422.
  const complaintRaw = body.complaint;
  if (typeof complaintRaw !== "string") {
    return { ok: false, code: 400, message: "Missing or invalid required field: complaint." };
  }
  if (complaintRaw.trim().length === 0) {
    return { ok: false, code: 422, message: "complaint must be a non-empty string." };
  }

  // transaction_history: tolerate anything. Non-array → []. Keep object entries only.
  let history = Array.isArray(body.transaction_history) ? body.transaction_history : [];
  history = history
    .filter((t) => t !== null && typeof t === "object" && !Array.isArray(t))
    .slice(0, MAX_HISTORY);

  const data = {
    ticket_id: ticketId,
    complaint: complaintRaw.slice(0, MAX_COMPLAINT),
    language: optionalString(body.language),
    channel: optionalString(body.channel),
    user_type: optionalString(body.user_type),
    campaign_context: optionalString(body.campaign_context),
    transaction_history: history,
    metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : {},
  };

  return { ok: true, data };
}
