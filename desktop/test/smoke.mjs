import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const temp = await mkdtemp(join(tmpdir(), "legible-ui-"));
const launcher = join(temp, "start.cjs");
await writeFile(
  launcher,
  `require('electron').app.setPath('userData',${JSON.stringify(temp)});require(${JSON.stringify(join(process.cwd(), "dist/main.cjs"))});`,
);
const app = await electron.launch({ args: [launcher], cwd: process.cwd() });
try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await page
    .getByText("Not connected · disconnected", { exact: true })
    .waitFor();
  assert.equal(await page.locator("#run").isDisabled(), true);
  assert.equal(await page.evaluate(() => typeof window.require), "undefined");
  await page.locator("#file").setInputFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("A research paper. ".repeat(100)),
  });
  await page.getByText("Paper loaded.", { exact: true }).waitFor();
  assert.ok((await page.locator("#paper").inputValue()).length > 500);
  const stream =
    "BT /F1 12 Tf 50 750 Td " +
    Array.from(
      { length: 30 },
      () => "(A paper about readable research.) Tj 0 -18 Td",
    ).join(" ") +
    " ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n",
    offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  await page.locator("#file").setInputFiles({
    name: "sample.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdf),
  });
  await page.waitForFunction(
    () => document.getElementById("status").textContent !== "Reading file…",
  );
  console.log("PDF status:", await page.locator("#status").textContent());
  await page.waitForFunction(() =>
    document
      .getElementById("paper")
      .value.startsWith("A paper about readable research."),
  );
  console.log("PDF extraction passed.");
  await page.screenshot({
    path: join(process.cwd(), "dist/smoke.png"),
    fullPage: true,
  });
  console.log("Desktop smoke passed: signed-out UI, sandbox, text upload.");
} finally {
  await app.close();
  await rm(temp, { recursive: true, force: true });
}
