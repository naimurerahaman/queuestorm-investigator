// Orchestrator: runs the full rule-based pipeline for one validated ticket and
// returns the final response object (already safety-enforced).
import { extractAll } from "./extract.js";
import { matchTransactions, detectDuplicate, computeVerdict, resolveRelevantId } from "./evidence.js";
import {
  classifyCaseType,
  classifyDepartment,
  classifySeverity,
  needsHumanReview,
  computeConfidence,
  buildReasonCodes,
} from "./classify.js";
import { buildReply } from "./reply.js";
import { enforceSafety } from "./safety.js";

function findTxn(history, id) {
  if (!id) return null;
  return history.find((t) => t?.transaction_id === id) || null;
}

export function analyzeTicket(request) {
  const history = Array.isArray(request.transaction_history) ? request.transaction_history : [];
  const extracted = extractAll(request.complaint);

  const duplicate = detectDuplicate(history);
  const match = matchTransactions(extracted, history);

  const caseType = classifyCaseType(extracted, match, duplicate, request);
  const verdict = computeVerdict(caseType, extracted, match, duplicate);
  const relevantId = resolveRelevantId(caseType, match, duplicate);

  // Resolve the transaction backing the reply text (trusted source of amount etc.)
  const relevantTxn = findTxn(history, relevantId) || match.matched || null;
  const ctx = {
    caseType,
    verdict,
    relevantId,
    amount: relevantTxn?.amount ?? extracted.amounts[0] ?? null,
    counterparty: relevantTxn?.counterparty ?? null,
    status: relevantTxn?.status ?? null,
    txnType: relevantTxn?.type ?? null,
  };

  const department = classifyDepartment(caseType);
  const severity = classifySeverity(caseType, verdict, relevantId);
  const human_review_required = needsHumanReview(caseType, relevantId);
  const confidence = computeConfidence(caseType, verdict, match);
  const reason_codes = buildReasonCodes(caseType, verdict, match);

  const { agent_summary, recommended_next_action, customer_reply } = buildReply(ctx, request, extracted);

  const response = {
    ticket_id: request.ticket_id,
    relevant_transaction_id: relevantId,
    evidence_verdict: verdict,
    case_type: caseType,
    severity,
    department,
    agent_summary,
    recommended_next_action,
    customer_reply,
    human_review_required,
    confidence,
    reason_codes,
  };

  const lang = String(request?.language || "").toLowerCase();
  const useBn = lang === "bn" || (lang !== "en" && lang !== "mixed" && extracted.mostlyBangla);
  const { response: safe } = enforceSafety(response, { bangla: useBn });
  return safe;
}
