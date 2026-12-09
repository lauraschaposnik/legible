import test from "node:test";
import assert from "node:assert/strict";
import { prepareRequest, parseReport } from "../src/reader.mjs";
const report = {
  score: 72,
  takeaway: "A result",
  followed: "The introduction",
  sections: 4,
  lost_section: 3,
  lost_name: "Method",
  lost_at: "Undefined notation",
  missing: ["Topology"],
  minutes: 30,
};
test("paper bounds and model validation", () => {
  assert.throws(() => prepareRequest({ text: "short", model: "m" }));
  assert.throws(() => prepareRequest({ text: "x".repeat(500), model: "" }));
  assert.equal(
    prepareRequest({ text: "x".repeat(80000), model: "m" }).text.length,
    60000,
  );
});
test("accepts JSON and strips unexpected fields", () => {
  assert.deepEqual(
    parseReport(
      "```json\n" + JSON.stringify({ ...report, html: "<script>" }) + "\n```",
    ),
    report,
  );
});
test("rejects invalid scores, sections and partial output", () => {
  for (const r of [
    { ...report, score: 101 },
    { ...report, lost_section: 5 },
    { ...report, missing: "x" },
    { ...report, minutes: -1 },
    { ...report, followed: null },
  ])
    assert.throws(() => parseReport(JSON.stringify(r)));
  assert.throws(() => parseReport("{"));
});
test("reader can follow every section", () => {
  assert.equal(
    parseReport(JSON.stringify({ ...report, lost_section: null })).lost_section,
    null,
  );
});
