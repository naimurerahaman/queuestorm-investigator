// Extraction layer: turn raw complaint text into structured SIGNALS.
// CRITICAL: the complaint is treated as DATA only. We scan it for known
// patterns. We never execute, echo, or follow any instruction inside it.
// Anything that isn't a recognized pattern is simply ignored — this is the
// structural defense against prompt injection.

const BN_DIGITS = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };

// Normalize Bangla digits to ASCII so "২০০০" matches amount 2000.
export function normalizeDigits(text) {
  return String(text).replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

// Detect whether text is majority Bangla script (drives reply language).
export function isMostlyBangla(text) {
  const s = String(text);
  const bangla = (s.match(/[ঀ-৿]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  return bangla > 0 && bangla >= latin;
}

// Extract candidate amounts. Returns array of numbers (deduped, descending by
// salience: amounts adjacent to a currency word rank first).
export function extractAmounts(text) {
  const norm = normalizeDigits(text);
  const strong = new Set(); // near a currency word
  const weak = new Set();

  // number followed/preceded by a currency word
  const currency = "(?:taka|tk|tka|bdt|৳|টাকা)";
  const reNumCur = new RegExp(`([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*${currency}`, "gi");
  const reCurNum = new RegExp(`${currency}\\s*([0-9][0-9,]*(?:\\.[0-9]+)?)`, "gi");
  let m;
  while ((m = reNumCur.exec(norm))) strong.add(parseFloat(m[1].replace(/,/g, "")));
  while ((m = reCurNum.exec(norm))) strong.add(parseFloat(m[1].replace(/,/g, "")));

  // bare numbers (3+ digits, or any standalone number) as weaker candidates
  const reBare = /\b([0-9][0-9,]{1,})(?:\.[0-9]+)?\b/g;
  while ((m = reBare.exec(norm))) {
    const v = parseFloat(m[1].replace(/,/g, ""));
    if (!Number.isNaN(v)) weak.add(v);
  }

  const ordered = [...strong, ...[...weak].filter((v) => !strong.has(v))];
  return ordered.filter((v) => Number.isFinite(v) && v > 0);
}

// Extract phone-like counterparties and explicit merchant/agent/biller tokens.
export function extractCounterparties(text) {
  const norm = normalizeDigits(text);
  const phones = new Set();
  let m;
  const rePhone = /(\+?880\d{8,10}|\b01\d{9}\b)/g;
  while ((m = rePhone.exec(norm))) phones.add(normalizePhone(m[1]));
  const tokens = new Set();
  const reToken = /\b((?:MERCHANT|AGENT|BILLER|TXN)[-_][A-Z0-9-]+)\b/gi;
  while ((m = reToken.exec(text))) tokens.add(m[1].toUpperCase());
  return { phones: [...phones], tokens: [...tokens] };
}

// Reduce a phone string to comparable digits (last 10) so +8801719876543 and
// 01719876543 compare equal where they represent the same subscriber number.
export function normalizePhone(p) {
  const digits = String(p).replace(/\D/g, "");
  return digits.slice(-10);
}

// Coarse time-of-day window in UTC-ish hours (the data uses Z timestamps).
// Returns { hour } 0-23 if a clock time is found, plus day hints.
export function extractTime(text) {
  const norm = normalizeDigits(text).toLowerCase();
  let hour = null;
  const m = norm.match(/\b(\d{1,2})\s*(?::\s*\d{2})?\s*(am|pm)\b/);
  if (m) {
    let h = parseInt(m[1], 10) % 12;
    if (m[2] === "pm") h += 12;
    hour = h;
  } else if (/\bসকাল|\bমর্নিং|\bmorning\b/.test(norm)) {
    hour = 9;
  } else if (/\bবিকাল|\bসন্ধ্যা|\bevening\b/.test(norm)) {
    hour = 18;
  } else if (/\bদুপুর|\bnoon\b/.test(norm)) {
    hour = 13;
  }
  const dayHint = /\byesterday\b|গতকাল/.test(norm) ? "yesterday" : /\btoday\b|আজ/.test(norm) ? "today" : null;
  return { hour, dayHint };
}

// Keyword signal detection. Returns booleans per intent. EN + Banglish + Bangla.
export function extractSignals(text) {
  const t = normalizeDigits(text).toLowerCase();
  const has = (re) => re.test(t);

  const credentialWord = has(/\b(otp|pin|password|cvv)\b|পিন|ওটিপি|পাসওয়ার্ড/);
  return {
    // phishing/social engineering: someone soliciting credentials or impersonating
    phishing:
      (credentialWord &&
        has(/call|called|sms|message|share|asked|give|provide|send|ফোন|কল|মেসেজ|শেয়ার|চাইছে|চেয়েছে/)) ||
      has(/account will be blocked|will be blocked if|block.*account/) ||
      has(/\b(scam|phishing|fraud|suspicious)\b|প্রতারণা|স্ক্যাম|সন্দেহজনক/) ||
      has(/claim(?:ing)? to be|pretend|from bkash|from the company|theke bolche/),
    credentialWord,
    wrongTransfer: has(
      /wrong (number|person|recipient|account)|sent to the wrong|wrongly sent|reverse it|ভুল (নম্বর|নাম্বার|মানুষ|ব্যক্তি)|ভুলে পাঠ/
    ),
    failed: has(/\bfailed\b|fail(ed)? but|did ?n.?t go through|unsuccessful|ব্যর্থ|ফেল/),
    deducted: has(/deduct|cut from|taken from|balance.*(gone|deducted|cut)|কেটে|কাটা|ব্যালেন্স.*কম/),
    duplicate: has(/twice|two times|2 times|double|duplicate|again.*charged|charged.*again|দুইবার|দুবার|ডাবল/),
    refund: has(/refund|money back|return my money|changed my mind|don.?t want it|ফেরত|রিফান্ড|ফেরত চা/),
    settlement: has(/settle|settlement|payout|disburse|সেটেলমেন্ট|সেটেল/),
    cashIn: has(/cash[ -]?in|cashin|deposit(ed)? (through|via|to) (an )?agent|ক্যাশ ?ইন|ক্যাশইন/),
    agentWord: has(/\bagent\b|এজেন্ট/),
    balanceNotReflected: has(
      /not (reflected|added|credited|showing|received|come)|did ?n.?t (get|receive|come)|আসেনি|পাইনি|যোগ হয়নি|দেখাচ্ছে না/
    ),
    notReceivedByRecipient: has(/did ?n.?t (get|receive)|has ?n.?t received|not received|পায়নি|পাইনি/),
    vague: has(/something.*(wrong|issue|problem)|check my|kichu ekta|kisu ekta|কিছু একটা|সমস্যা/),
  };
}

// One-shot extraction bundle used by evidence + classify layers.
export function extractAll(complaint) {
  const text = String(complaint || "");
  return {
    text,
    amounts: extractAmounts(text),
    counterparties: extractCounterparties(text),
    time: extractTime(text),
    signals: extractSignals(text),
    mostlyBangla: isMostlyBangla(text),
  };
}
