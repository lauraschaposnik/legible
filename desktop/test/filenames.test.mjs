import test from "node:test";
import assert from "node:assert/strict";
import { pdfFileName } from "../src/filenames.mjs";
test("PDF save suggestions handle Windows device names, paths and Unicode titles", () => {
  assert.equal(pdfFileName("CON"), "Legible - CON.pdf");
  assert.equal(pdfFileName("aux.notes"), "Legible - aux.notes.pdf");
  assert.equal(pdfFileName("LPT1.pdf"), "Legible - LPT1.pdf");
  assert.equal(pdfFileName("C:\\papers\\a:b?"), "C--papers-a-b-.pdf");
  assert.equal(pdfFileName(".. "), "Legible.pdf");
  assert.equal(pdfFileName("Diffusion — Δ.pdf"), "Diffusion — Δ.pdf");
  assert.equal(pdfFileName(undefined), "Legible.pdf");
  assert.equal(pdfFileName("title.  "), "title.pdf");
});
