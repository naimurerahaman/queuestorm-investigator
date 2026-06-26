// Classification layer: case_type, department, severity, human_review_required,
// plus confidence and reason_codes. Driven by extracted signals + match context
// + the resolved evidence_verdict. Priorities are calibrated to the 10 sample cases.

export function classifyCaseType(extracted, match, duplicate, request) {
  const s = extracted.signals;
  const userType = String(request?.user_type || "");
  const matchedType = String(match.matched?.type || "");
  const matchedStatus = String(match.matched?.status || "");

  // 1. Phishing / social engineering — highest priority (fraud safety).
  if (s.phishing) return "phishing_or_social_engineering";

  // 2. Duplicate payment — same amount+counterparty charged more than once.
  if (s.duplicate && (duplicate.isDuplicate || match.amountMatchCount >= 2)) return "duplicate_payment";

  // 3. Payment failed but balance deducted.
  if ((s.failed && s.deducted) || (s.failed && matchedStatus === "failed")) return "payment_failed";

  // 4. Agent cash-in not reflected.
  if ((s.cashIn && (s.agentWord || matchedType === "cash_in")) || (matchedType === "cash_in" && s.balanceNotReflected))
    return "agent_cash_in_issue";

  // 5. Merchant settlement delay.
  if (s.settlement || (userType === "merchant" && matchedType === "settlement")) return "merchant_settlement_delay";

  // 6. Wrong transfer (explicit, or "sent but not received by recipient").
  if (s.wrongTransfer || s.notReceivedByRecipient) return "wrong_transfer";

  // 7. Refund request.
  if (s.refund) return "refund_request";

  // 8. Fallback.
  return "other";
}

export function classifyDepartment(caseType) {
  switch (caseType) {
    case "wrong_transfer":
      return "dispute_resolution";
    case "payment_failed":
    case "duplicate_payment":
      return "payments_ops";
    case "merchant_settlement_delay":
      return "merchant_operations";
    case "agent_cash_in_issue":
      return "agent_operations";
    case "phishing_or_social_engineering":
      return "fraud_risk";
    case "refund_request":
    case "other":
    default:
      return "customer_support";
  }
}

export function classifySeverity(caseType, verdict, relevantId) {
  switch (caseType) {
    case "phishing_or_social_engineering":
      return "critical";
    case "payment_failed":
    case "duplicate_payment":
    case "agent_cash_in_issue":
      return "high";
    case "wrong_transfer":
      // Confident, matched dispute → high; contested/ambiguous → medium.
      return verdict === "consistent" && relevantId ? "high" : "medium";
    case "merchant_settlement_delay":
      return "medium";
    case "refund_request":
    case "other":
    default:
      return "low";
  }
}

export function needsHumanReview(caseType, relevantId) {
  switch (caseType) {
    case "phishing_or_social_engineering":
    case "duplicate_payment":
    case "agent_cash_in_issue":
      return true;
    case "wrong_transfer":
      // Escalate only once we have a concrete transaction to dispute.
      return Boolean(relevantId);
    default:
      return false;
  }
}

export function computeConfidence(caseType, verdict, match) {
  if (caseType === "phishing_or_social_engineering") return 0.95;
  if (caseType === "duplicate_payment") return 0.93;
  if (verdict === "inconsistent") return 0.75;
  if (verdict === "insufficient_data") return match.ambiguous ? 0.65 : 0.6;
  // consistent
  if (match.matchedHasAmountMatch && match.matchedHasCounterpartyMatch) return 0.92;
  return 0.88;
}

export function buildReasonCodes(caseType, verdict, match) {
  const codes = [caseType];
  if (match.matchedHasAmountMatch || match.matchedHasCounterpartyMatch) codes.push("transaction_match");
  if (verdict === "inconsistent") codes.push("evidence_inconsistent");
  if (verdict === "insufficient_data") codes.push(match.ambiguous ? "ambiguous_match" : "needs_clarification");
  if (match.establishedRecipient) codes.push("established_recipient_pattern");
  return [...new Set(codes)];
}
