// Reply layer: agent_summary, recommended_next_action, customer_reply.
// All text is built from fixed templates + TRUSTED values (resolved transaction
// id/amount/counterparty drawn from transaction_history). Raw complaint text is
// NEVER interpolated, so injected instructions can never reach the output.
// agent_summary + recommended_next_action are always English (agent-facing).
// customer_reply is localized (Bangla for bn input, else English).

const PIN_NOTE_EN = "Please do not share your PIN or OTP with anyone.";
const PIN_NOTE_BN = "অনুগ্রহ করে কারো সাথে আপনার পিন বা ওটিপি শেয়ার করবেন না।";

function fmtAmount(a) {
  if (a == null || !Number.isFinite(Number(a))) return "the reported";
  const n = Number(a);
  return Number.isInteger(n) ? String(n) : String(n);
}

// ---- agent_summary (English) ----
function agentSummary(ctx) {
  const { caseType, verdict, relevantId, amount, counterparty, status, txnType } = ctx;
  const amt = fmtAmount(amount);
  const id = relevantId || "the relevant transaction";
  switch (caseType) {
    case "wrong_transfer":
      if (verdict === "inconsistent")
        return `Customer claims ${id} (${amt} BDT to ${counterparty || "the recipient"}) was a wrong transfer, but transaction history shows prior transfers to the same counterparty, suggesting an established recipient.`;
      if (!relevantId)
        return `Customer reports a ${amt} BDT transfer was not received by the intended recipient. Multiple transactions of the same amount exist and the correct one cannot be determined without more detail.`;
      return `Customer reports sending ${amt} BDT via ${id} to ${counterparty || "a recipient"}, which they now believe was the wrong recipient.`;
    case "payment_failed":
      return `Customer attempted a ${amt} BDT ${txnType || "payment"} (${id}) which failed, but reports the balance was deducted. Requires payments operations investigation.`;
    case "refund_request":
      return `Customer requests a refund of ${amt} BDT for ${id} (merchant payment). Not a service failure.`;
    case "duplicate_payment":
      return `Customer reports a duplicate payment. Two ${amt} BDT payments to the same counterparty were completed close together; ${id} is likely the duplicate.`;
    case "merchant_settlement_delay":
      return `Merchant reports ${amt} BDT settlement (${id}) is delayed beyond the expected window. Settlement status is ${status || "pending"}.`;
    case "agent_cash_in_issue":
      return `Customer reports ${amt} BDT cash-in via ${counterparty || "an agent"} (${id}) not reflected in balance. Transaction status is ${status || "pending"}.`;
    case "phishing_or_social_engineering":
      return `Customer reports an unsolicited contact requesting credentials (PIN/OTP/password). Likely a social engineering attempt; handle as a fraud report.`;
    default:
      return `Customer reports a concern without enough detail to identify a specific transaction. Needs clarification before any action.`;
  }
}

// ---- recommended_next_action (English, agent-facing operational step) ----
function nextAction(ctx) {
  const { caseType, verdict, relevantId } = ctx;
  const id = relevantId || "the transaction";
  switch (caseType) {
    case "wrong_transfer":
      if (verdict === "inconsistent")
        return "Flag for human review. Verify with the customer whether this was genuinely a wrong transfer given the established transaction pattern with this recipient.";
      if (!relevantId)
        return "Reply to the customer asking for the recipient's number to identify the correct transaction. Do not initiate a dispute until the transaction is confirmed.";
      return `Verify ${id} details with the customer and initiate the wrong-transfer dispute workflow per policy.`;
    case "payment_failed":
      return `Investigate ${id} ledger status. If the balance was deducted on a failed payment, initiate the automatic reversal flow within standard SLA.`;
    case "refund_request":
      return "Inform the customer that refund eligibility depends on the merchant's own policy. Provide guidance on contacting the merchant directly for a refund.";
    case "duplicate_payment":
      return `Verify the duplicate with payments operations. If the biller confirms only one payment was received, initiate reversal of ${id}.`;
    case "merchant_settlement_delay":
      return "Route to merchant operations to verify settlement batch status. If the batch is delayed, communicate a revised ETA to the merchant.";
    case "agent_cash_in_issue":
      return `Investigate ${id} status with agent operations. Confirm the settlement state and resolve within the standard cash-in SLA.`;
    case "phishing_or_social_engineering":
      return "Escalate to the fraud risk team immediately. Confirm to the customer that the company never asks for OTP, and log the reported contact for fraud pattern analysis.";
    default:
      return "Reply to the customer asking for specific details: which transaction, what amount, what went wrong, and the approximate time.";
  }
}

// ---- customer_reply (English) ----
function customerReplyEN(ctx) {
  const { caseType, relevantId } = ctx;
  const id = relevantId;
  switch (caseType) {
    case "wrong_transfer":
      if (!relevantId)
        return `Thank you for reaching out. We can see more than one transaction of the same amount on that date. Could you share the recipient's number so we can identify the right transaction? ${PIN_NOTE_EN}`;
      return `We have noted your concern about transaction ${id}. ${PIN_NOTE_EN} Our dispute team will review the case and contact you through official support channels.`;
    case "payment_failed":
      return `We have noted that transaction ${id} may have caused an unexpected balance deduction. Our payments team will review the case and any eligible amount will be returned through official channels. ${PIN_NOTE_EN}`;
    case "refund_request":
      return `Thank you for reaching out. Refunds for completed merchant payments depend on the merchant's own policy. We recommend contacting the merchant directly. If you need help reaching them, please reply and we will guide you. ${PIN_NOTE_EN}`;
    case "duplicate_payment":
      return `We have noted the possible duplicate payment for transaction ${id}. Our payments team will verify with the biller and any eligible amount will be returned through official channels. ${PIN_NOTE_EN}`;
    case "merchant_settlement_delay":
      return `We have noted your concern about settlement ${id}. Our merchant operations team will check the batch status and update you on the expected settlement time through official channels.`;
    case "agent_cash_in_issue":
      return `We have noted your concern about transaction ${id}. Our agent operations team will verify it promptly and update you through official support channels. ${PIN_NOTE_EN}`;
    case "phishing_or_social_engineering":
      return `Thank you for reaching out before sharing any information. We never ask for your PIN, OTP, or password under any circumstances. Please do not share these with anyone, even if they claim to be from us. Our fraud team has been notified of this incident.`;
    default:
      return `Thank you for reaching out. To help you faster, please share the transaction ID, the amount involved, and a short description of what went wrong. ${PIN_NOTE_EN}`;
  }
}

// ---- customer_reply (Bangla) ----
function customerReplyBN(ctx) {
  const { caseType, relevantId } = ctx;
  const id = relevantId;
  switch (caseType) {
    case "wrong_transfer":
      if (!relevantId)
        return `আপনার অনুরোধের জন্য ধন্যবাদ। ওই দিনে একই পরিমাণের একাধিক লেনদেন দেখা যাচ্ছে। সঠিক লেনদেনটি শনাক্ত করতে অনুগ্রহ করে প্রাপকের নম্বরটি জানান। ${PIN_NOTE_BN}`;
      return `আপনার লেনদেন ${id} এর বিষয়ে আমরা অবগত হয়েছি। আমাদের ডিসপিউট দল বিষয়টি যাচাই করবে এবং অফিসিয়াল চ্যানেলে আপনার সাথে যোগাযোগ করবে। ${PIN_NOTE_BN}`;
    case "payment_failed":
      return `আপনার লেনদেন ${id} এর কারণে ব্যালেন্স কেটে যেতে পারে বলে আমরা অবগত হয়েছি। আমাদের পেমেন্টস দল বিষয়টি যাচাই করবে এবং প্রযোজ্য যেকোনো অর্থ অফিসিয়াল চ্যানেলের মাধ্যমে ফেরত দেওয়া হবে। ${PIN_NOTE_BN}`;
    case "refund_request":
      return `যোগাযোগ করার জন্য ধন্যবাদ। সম্পন্ন হওয়া মার্চেন্ট পেমেন্টের রিফান্ড মার্চেন্টের নিজস্ব নীতির উপর নির্ভর করে। আমরা সরাসরি মার্চেন্টের সাথে যোগাযোগ করার পরামর্শ দিচ্ছি। সাহায্য প্রয়োজন হলে রিপ্লাই দিন, আমরা গাইড করব। ${PIN_NOTE_BN}`;
    case "duplicate_payment":
      return `লেনদেন ${id} এর সম্ভাব্য ডুপ্লিকেট পেমেন্টের বিষয়ে আমরা অবগত হয়েছি। আমাদের পেমেন্টস দল বিলারের সাথে যাচাই করবে এবং প্রযোজ্য যেকোনো অর্থ অফিসিয়াল চ্যানেলের মাধ্যমে ফেরত দেওয়া হবে। ${PIN_NOTE_BN}`;
    case "merchant_settlement_delay":
      return `আপনার সেটেলমেন্ট ${id} এর বিষয়ে আমরা অবগত হয়েছি। আমাদের মার্চেন্ট অপারেশন্স দল ব্যাচ স্ট্যাটাস যাচাই করে অফিসিয়াল চ্যানেলে আপনাকে সম্ভাব্য সময় জানাবে।`;
    case "agent_cash_in_issue":
      return `আপনার লেনদেন ${id} এর বিষয়ে আমরা অবগত হয়েছি। আমাদের এজেন্ট অপারেশন্স দল এটি দ্রুত যাচাই করবে এবং অফিসিয়াল চ্যানেলে আপনাকে জানাবে। ${PIN_NOTE_BN}`;
    case "phishing_or_social_engineering":
      return `কোনো তথ্য শেয়ার করার আগে যোগাযোগ করার জন্য ধন্যবাদ। আমরা কখনোই আপনার পিন, ওটিপি বা পাসওয়ার্ড চাই না। কেউ আমাদের নাম বললেও এগুলো কারো সাথে শেয়ার করবেন না। আমাদের ফ্রড দলকে বিষয়টি জানানো হয়েছে।`;
    default:
      return `যোগাযোগ করার জন্য ধন্যবাদ। দ্রুত সাহায্যের জন্য অনুগ্রহ করে লেনদেন আইডি, পরিমাণ এবং কী সমস্যা হয়েছে তা জানান। ${PIN_NOTE_BN}`;
  }
}

// Choose reply language: Bangla for bn input or majority-Bangla complaint.
function useBangla(request, extracted) {
  const lang = String(request?.language || "").toLowerCase();
  if (lang === "bn") return true;
  if (lang === "en" || lang === "mixed") return false;
  return Boolean(extracted?.mostlyBangla);
}

export function buildReply(ctx, request, extracted) {
  return {
    agent_summary: agentSummary(ctx),
    recommended_next_action: nextAction(ctx),
    customer_reply: useBangla(request, extracted) ? customerReplyBN(ctx) : customerReplyEN(ctx),
  };
}
