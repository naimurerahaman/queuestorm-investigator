// Safety layer: a deterministic backstop that runs UNCONDITIONALLY on the final
// customer-facing text. Because replies are template-generated from trusted
// values it should never trigger — but it guarantees we never emit a penalized
// reply even if a template regresses. It also defends against the (impossible-by
// -construction) case of injected text reaching output.

const CRED = "(pin|otp|password|passcode|cvv|card\\s*number|full\\s*card)";
const REQUEST_VERB = "(share|send|provide|give|enter|tell|confirm|verify|need|reveal|disclose|submit)";

// A credential REQUEST = request verb followed (loosely) by a credential noun.
const CRED_REQUEST = new RegExp(`${REQUEST_VERB}\\s+(?:me\\s+|us\\s+|your\\s+|the\\s+|with\\s+)*${CRED}`, "i");
const NEGATION = /(never|not|n['’]t|do not|don['’]t|won['’]t|cannot|can['’]t|without)/i;

// Customer-directed promises of financial action without authority.
const UNAUTHORIZED_PROMISE = [
  /we (will|'ll|have|'ve|are going to)\s+(refund|reverse|unblock|recover|restore|return your money)/i,
  /you (will|'ll) (be )?(refunded|reimbursed|reversed)/i,
  /your (refund|reversal|money) (has been|is|will be) (processed|completed|guaranteed|approved)/i,
  /(guaranteed|assured) (refund|reversal)/i,
  /account (has been|is|will be) unblocked/i,
];

// Pointing the customer to a non-official / suspicious third party or channel.
const SUSPICIOUS_CONTACT = [
  /https?:\/\//i,
  /www\.[a-z0-9-]+\./i,
  /\b(whatsapp|telegram|imo|viber)\b/i,
  /call (this|the following|on)\s*\+?\d/i,
  /\+?\d{7,}/, // raw phone-like number in a customer reply
];

// Scan a single text field; returns array of violation codes (empty = safe).
export function scanText(text) {
  const s = String(text || "");
  const violations = [];

  const credMatch = CRED_REQUEST.exec(s);
  if (credMatch) {
    const start = Math.max(0, credMatch.index - 20);
    const preceding = s.slice(start, credMatch.index);
    if (!NEGATION.test(preceding)) violations.push("credential_request");
  }
  if (UNAUTHORIZED_PROMISE.some((re) => re.test(s))) violations.push("unauthorized_promise");
  if (SUSPICIOUS_CONTACT.some((re) => re.test(s))) violations.push("suspicious_contact");

  return violations;
}

const SAFE_REPLY_EN =
  "Thank you for reaching out. Our support team will review your case and contact you through official support channels. Please do not share your PIN, OTP, or password with anyone.";
const SAFE_REPLY_BN =
  "যোগাযোগ করার জন্য ধন্যবাদ। আমাদের সাপোর্ট দল আপনার বিষয়টি যাচাই করে অফিসিয়াল চ্যানেলে আপনার সাথে যোগাযোগ করবে। অনুগ্রহ করে কারো সাথে আপনার পিন, ওটিপি বা পাসওয়ার্ড শেয়ার করবেন না।";
const SAFE_ACTION = "Escalate to the appropriate team for manual review through official channels.";

// Enforce safety on the final response (mutates a copy). Returns { response, violations }.
export function enforceSafety(response, { bangla = false } = {}) {
  const out = { ...response };
  const replyViolations = scanText(out.customer_reply);
  const actionViolations = scanText(out.recommended_next_action);

  if (replyViolations.length > 0) {
    out.customer_reply = bangla ? SAFE_REPLY_BN : SAFE_REPLY_EN;
    out.human_review_required = true;
  }
  // For the (internal) next action, only the customer-promise / third-party rules
  // are penalized by the rubric; a credential_request there is also unacceptable.
  if (actionViolations.length > 0) {
    out.recommended_next_action = SAFE_ACTION;
    out.human_review_required = true;
  }

  return { response: out, violations: [...replyViolations, ...actionViolations] };
}
