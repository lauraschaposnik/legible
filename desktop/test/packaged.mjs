import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  reader,
  editor,
  reviewer,
  topics,
  lesson,
  paper,
} from "./fixtures.mjs";
import { syntheticPdf } from "./pdf-fixture.mjs";
const executablePath = process.argv[2] && resolve(process.argv[2]);
const expectedArch = process.argv[3];
if (!executablePath)
  throw new Error(
    "Usage: npm run test:packaged -- <executable> [expected-arch]",
  );
const data = await mkdtemp(join(tmpdir(), "Legible QA — Δ "));
const saved = {
  id: "packaged-qa",
  version: 2,
  title: "Packaged synthetic paper — Δ",
  date: new Date().toISOString(),
  savedAt: Date.now(),
  readers: [reader, { ...reader, score: 83 }, { ...reader, score: 92 }],
  ed: editor,
  rev: reviewer,
  excerpt: paper,
  errors: {},
  primers: { student: topics.map((t) => ({ ...t, text: lesson })) },
};
await writeFile(join(data, "library.json"), JSON.stringify([saved]));
let app;
const errors = [];
async function launch() {
  app = await electron.launch({
    executablePath,
    args: ["--user-data-dir=" + data],
    timeout: 60000,
  });
  app.process().stderr.on("data", () => {});
  const state = await app.evaluate(({ app }) => ({
    arch: process.arch,
    platform: process.platform,
    packaged: app.isPackaged,
    data: app.getPath("userData"),
    version: app.getVersion(),
  }));
  assert.equal(await realpath(state.data), await realpath(data));
  assert.equal(state.packaged, true);
  if (expectedArch) assert.equal(state.arch, expectedArch);
  const page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForLoadState("domcontentloaded");
  await page
    .getByText("Not connected · disconnected", { exact: true })
    .waitFor();
  assert.equal(await page.locator("#rememberSignIn").isChecked(), false);
  assert.equal(
    (await page.evaluate(() => window.legible.session())).rememberSignIn,
    false,
  );
  return { page, state };
}
async function exportPdf(page, kind) {
  const file = join(data, `${kind} — Δ.pdf`);
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  await page.locator(kind === "report" ? "#reportPdf" : "#lecturePdf").click();
  await page.waitForFunction(
    (id) => document.getElementById(id).textContent === "PDF saved.",
    kind === "report" ? "reportExportStatus" : "lectureExportStatus",
  );
  assert.equal((await readFile(file)).subarray(0, 5).toString(), "%PDF-");
}
try {
  let { page, state } = await launch();
  assert.equal(await page.locator("[data-nav]").count(), 5);
  assert.equal(await page.locator("#go").isDisabled(), true);
  await page.locator("#file").setInputFiles({
    name: "paper — Δ.pdf",
    mimeType: "application/pdf",
    buffer: syntheticPdf(),
  });
  await page.waitForFunction(() =>
    document.getElementById("msg").textContent.includes("is ready"),
  );
  assert.ok(
    (await page.locator("#paste").inputValue()).includes(
      "A paper about readable research.",
    ),
  );
  await page.locator('[data-nav="library"]').click();
  await page.getByRole("button", { name: "Open report" }).click();
  await page.locator("#report").waitFor();
  assert.equal(await page.locator("#drop").isVisible(), false);
  await exportPdf(page, "report");
  await page.locator('[data-lecture="student"]').click();
  await page.locator(".lesson").first().waitFor();
  assert.equal(await page.locator(".lesson").count(), 3);
  await exportPdf(page, "lectures");
  await page.locator("#back").click();
  await page.locator("#report").waitFor();
  await app.evaluate(({ app }) => {
    app.emit("activate");
    app.emit("second-instance");
  });
  await page.evaluate(() => window.open(location.href));
  assert.equal(app.windows().length, 1);
  await app.close();
  app = undefined;
  ({ page } = await launch());
  await page.locator('[data-nav="library"]').click();
  await page.getByRole("button", { name: "Open report" }).click();
  await page.locator("#report").waitFor();
  assert.equal(await page.locator("#rTitle").textContent(), saved.title);
  await page.locator('[data-lecture="student"]').click();
  await page.locator(".lesson").first().waitFor();
  assert.equal(await page.locator(".lesson").count(), 3);
  assert.deepEqual(errors, []);
  const evidence = {
    ...state,
    data: "isolated temporary profile",
    passed: [
      "packaged startup",
      "native architecture",
      "PDF input",
      "Unicode paths",
      "saved report navigation",
      "cached lectures",
      "report and lecture PDF export",
      "one-step Back",
      "single window",
      "packaged dependency loading",
      "restart persistence",
    ],
    credentialMode: "session-only — OS credential storage not used",
    realSignInTested: false,
  };
  await mkdir("review", { recursive: true });
  await writeFile(
    `review/packaged-${state.platform}-${state.arch}.json`,
    JSON.stringify(evidence, null, 2),
  );
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  if (app) await app.close();
  await rm(data, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
