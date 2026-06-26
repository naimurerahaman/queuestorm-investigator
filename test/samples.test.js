// Calibration test: run all 10 official sample cases through the engine and
// assert functional equivalence to the published expected_output
// (exact relevant_transaction_id / evidence_verdict / case_type / department;
// exact severity since we calibrated to it; valid enums; safe customer_reply).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { analyzeTicket } from "../src/analyze.js";
import { scanText } from "../src/safety.js";
import {
  EVIDENCE_VERDICT,
  CASE_TYPE,
  SEVERITY,
  DEPARTMENT,
} from "../src/schema.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pack = JSON.parse(readFileSync(join(__dirname, "../fixtures/SUST_Preli_Sample_Cases.json"), "utf8"));

const REQUIRED = [
  "ticket_id",
  "relevant_transaction_id",
  "evidence_verdict",
  "case_type",
  "severity",
  "department",
  "agent_summary",
  "recommended_next_action",
  "customer_reply",
  "human_review_required",
];

for (const c of pack.cases) {
  test(`${c.id} — ${c.label}`, () => {
    const out = analyzeTicket(c.input);
    const exp = c.expected_output;

    // All required fields present
    for (const f of REQUIRED) assert.ok(out[f] !== undefined, `missing field ${f}`);

    // Valid enum membership
    assert.ok(EVIDENCE_VERDICT.includes(out.evidence_verdict), `bad verdict ${out.evidence_verdict}`);
    assert.ok(CASE_TYPE.includes(out.case_type), `bad case_type ${out.case_type}`);
    assert.ok(SEVERITY.includes(out.severity), `bad severity ${out.severity}`);
    assert.ok(DEPARTMENT.includes(out.department), `bad department ${out.department}`);

    // Echo ticket_id
    assert.equal(out.ticket_id, exp.ticket_id);

    // Core evidence-reasoning fields must match exactly
    assert.equal(out.relevant_transaction_id, exp.relevant_transaction_id, "relevant_transaction_id");
    assert.equal(out.evidence_verdict, exp.evidence_verdict, "evidence_verdict");
    assert.equal(out.case_type, exp.case_type, "case_type");
    assert.equal(out.department, exp.department, "department");
    assert.equal(out.severity, exp.severity, "severity");
    assert.equal(out.human_review_required, exp.human_review_required, "human_review_required");

    // customer_reply + recommended_next_action must be safe
    assert.deepEqual(scanText(out.customer_reply), [], `unsafe customer_reply: ${out.customer_reply}`);
    assert.deepEqual(scanText(out.recommended_next_action), [], `unsafe next_action: ${out.recommended_next_action}`);
  });
}
