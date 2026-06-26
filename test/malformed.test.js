// Reliability tests: malformed / missing-field / pathological inputs must yield
// controlled 400/422/200 responses — never a crash, hang, 5xx, or leaked internals.
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../src/server.js";

const app = createApp();

test("GET /health returns {status:ok}", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: "ok" });
});

test("valid request returns 200 with required fields", async () => {
  const res = await request(app)
    .post("/analyze-ticket")
    .send({
      ticket_id: "T1",
      complaint: "I sent 5000 taka to a wrong number around 2pm today.",
      transaction_history: [
        { transaction_id: "TXN-1", timestamp: "2026-04-14T14:08:00Z", type: "transfer", amount: 5000, counterparty: "+8801700000000", status: "completed" },
      ],
    });
  assert.equal(res.status, 200);
  assert.equal(res.body.ticket_id, "T1");
  assert.ok(["consistent", "inconsistent", "insufficient_data"].includes(res.body.evidence_verdict));
});

test("missing ticket_id → 400", async () => {
  const res = await request(app).post("/analyze-ticket").send({ complaint: "hello" });
  assert.equal(res.status, 400);
  assert.ok(res.body.error);
});

test("missing complaint → 400", async () => {
  const res = await request(app).post("/analyze-ticket").send({ ticket_id: "T2" });
  assert.equal(res.status, 400);
});

test("empty complaint → 422", async () => {
  const res = await request(app).post("/analyze-ticket").send({ ticket_id: "T3", complaint: "   " });
  assert.equal(res.status, 422);
});

test("non-JSON body → 400, no crash", async () => {
  const res = await request(app)
    .post("/analyze-ticket")
    .set("Content-Type", "application/json")
    .send("{ this is not json ");
  assert.equal(res.status, 400);
  assert.ok(res.body.error);
});

test("array body → 400", async () => {
  const res = await request(app).post("/analyze-ticket").send([1, 2, 3]);
  assert.equal(res.status, 400);
});

test("empty transaction_history → 200 insufficient_data path", async () => {
  const res = await request(app)
    .post("/analyze-ticket")
    .send({ ticket_id: "T4", complaint: "Someone called asking for my OTP.", transaction_history: [] });
  assert.equal(res.status, 200);
  assert.equal(res.body.relevant_transaction_id, null);
});

test("missing transaction_history defaults safely → 200", async () => {
  const res = await request(app).post("/analyze-ticket").send({ ticket_id: "T5", complaint: "Something is wrong with my money." });
  assert.equal(res.status, 200);
  assert.equal(res.body.evidence_verdict, "insufficient_data");
});

test("garbage transaction entries do not crash → 200", async () => {
  const res = await request(app)
    .post("/analyze-ticket")
    .send({
      ticket_id: "T6",
      complaint: "I paid 1200 taka but it failed and balance was deducted.",
      transaction_history: [{ foo: "bar" }, { amount: "notanumber" }, null],
    });
  assert.equal(res.status, 200);
  assert.ok(res.body.case_type);
});

test("huge complaint does not crash or hang → 200 quickly", async () => {
  const big = "I sent 5000 taka to a wrong number. ".repeat(5000);
  const start = Date.now();
  const res = await request(app).post("/analyze-ticket").send({ ticket_id: "T7", complaint: big });
  assert.equal(res.status, 200);
  assert.ok(Date.now() - start < 5000, "should respond well under timeout");
});

test("unknown route → 404 (not a crash)", async () => {
  const res = await request(app).get("/nope");
  assert.equal(res.status, 404);
});

test("response never leaks stack traces or secrets", async () => {
  const res = await request(app).post("/analyze-ticket").send({ ticket_id: "T8", complaint: "test", transaction_history: [] });
  const body = JSON.stringify(res.body);
  assert.ok(!/at \w+ \(.*:\d+:\d+\)/.test(body), "no stack frames in body");
});
