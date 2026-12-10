import { _electron as electron } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtemp, writeFile, rm, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { paper } from "./fixtures.mjs";
import { syntheticPdf } from "./pdf-fixture.mjs";
const temp = await mkdtemp(join(tmpdir(), "legible-ui-"));
const dist = join(process.cwd(), "dist");
let app;
const errors = [];
async function launch(main, userData) {
  const launcher = join(temp, "start.cjs");
  await writeFile(
    launcher,
    `require('electron').app.setPath('userData',${JSON.stringify(userData)});require(${JSON.stringify(main)});`,
  );
  app = await electron.launch({ args: [launcher], cwd: process.cwd() });
  app.on("window", (page) =>
    page.on("pageerror", (e) => errors.push(e.message)),
  );
  const page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForLoadState("domcontentloaded");
  return page;
}
async function upload(page, text = paper) {
  await page.locator("#file").setInputFiles({
    name: "synthetic.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  await page.waitForFunction(() =>
    document.getElementById("msg").textContent.includes("is ready"),
  );
}
async function run(page, title, text = paper) {
  await page.locator('[data-nav="home"]').click();
  await upload(page, text);
  await page.locator("#title").fill(title);
  await page.locator("#go").click();
  await page.waitForFunction(() =>
    /saved/i.test(document.getElementById("msg").textContent),
  );
  assert.equal(await page.locator("#rTitle").textContent(), title);
}
async function exportPDF(page, kind, path) {
  const dest = join(process.cwd(), path);
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, dest);
  await page.locator(kind === "report" ? "#reportPdf" : "#lecturePdf").click();
  const status =
    kind === "report" ? "reportExportStatus" : "lectureExportStatus";
  await page.waitForFunction(
    (id) => document.getElementById(id).textContent === "PDF saved.",
    status,
  );
  assert.ok((await readFile(dest)).subarray(0, 5).toString() === "%PDF-");
  assert.equal(app.windows().length, 1);
}
try {
  let page = await launch(join(dist, "main.cjs"), join(temp, "signed-out"));
  await page
    .getByText("Not connected · disconnected", { exact: true })
    .waitFor();
  assert.equal(await page.locator("#go").isDisabled(), true);
  assert.equal(await page.evaluate(() => typeof window.require), "undefined");
  assert.equal(await page.locator("[data-nav]").count(), 6);
  await page.locator("#file").setInputFiles({
    name: "sample.pdf",
    mimeType: "application/pdf",
    buffer: syntheticPdf(),
  });
  await page.waitForFunction(() =>
    document.getElementById("msg").textContent.includes("is ready"),
  );
  assert.ok(
    (await page.locator("#paste").inputValue()).startsWith(
      "A paper about readable research.",
    ),
  );
  for (const tab of ["text", "latex", "pdf"]) {
    await page.locator(`[data-t="${tab}"]`).click();
    assert.equal(await page.locator("#paste").isVisible(), tab !== "pdf");
  }
  for (const tab of [
    "how-it-works",
    "agents",
    "scoring",
    "library",
    "ledger",
    "home",
  ]) {
    await page.locator(`[data-nav="${tab}"]`).click();
    await page.waitForFunction(
      (tab) =>
        document.querySelector(`[data-nav="${tab}"]`).classList.contains("on"),
      tab,
    );
    await page.evaluate(() => window.legible.library());
  }
  assert.equal(await page.locator("#agentCards .card").count(), 7);
  await page.locator('[data-nav="home"]').click();
  assert.equal(await page.locator("#report").isVisible(), false);
  await page.getByRole("link", { name: "View a sample report" }).click();
  await page.locator("#report").waitFor();
  assert.equal(await page.locator("#sampleNote").isVisible(), true);
  await page.locator('#ladder a[data-k="student"]').click();
  const sampleWindow = page;
  await sampleWindow
    .getByText("Run a paper through the panel first, then click an audience.")
    .waitFor();
  assert.equal(await sampleWindow.locator("#pGo").isVisible(), false);
  assert.equal(app.windows().length, 1);
  await page.locator("#back").click();
  await page.locator("#report").waitFor();
  await app.close();
  app = undefined;
  console.log(
    "Passed: sandbox, PDF extraction, input modes, six tabs and signed-out sample lectures.",
  );
  const mockMain = join(temp, "mock-main.cjs");
  await build({
    entryPoints: ["src/main.mjs"],
    outfile: mockMain,
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    define: { __dirname: JSON.stringify(dist) },
    plugins: [
      {
        name: "synthetic-subscription",
        setup(b) {
          b.onResolve({ filter: /\/auth\/client\.mjs$/ }, () => ({
            path: "fixture-connection",
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            loader: "js",
            resolveDir: process.cwd(),
            contents: `
   import {responseFor} from './test/fixtures.mjs';
   export const CHATGPT_USAGE_URL='https://chatgpt.com';
   export function createConnection(){return {
    getSession:async()=>({status:'connected',sharing:true,profileId:'fixture',identity:{email:'synthetic@example.test'}}),
    listProfiles:async()=>[{id:'fixture',label:'Synthetic test'}],
    listModels:async()=>[{slug:'quick',displayName:'Synthetic reader model'},{slug:'standard',displayName:'Synthetic standard model'}],
    cancelSignIn(){}, signIn:async()=>true,
    async streamResponse({input,signal,onText}){
     await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,input.includes('TEST_CANCEL')?3000:60);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new Error('Cancelled'));},{once:true});});
     if(input.includes('TEST_FAIL_EXPERT')&&input.startsWith('You are a senior researcher'))throw new Error('Synthetic model unavailable');
     const text=responseFor(input);onText?.(text.slice(0,100));onText?.(text);return {text};
    }
   };}
  `,
          }));
        },
      },
    ],
  });
  page = await launch(mockMain, join(temp, "connected"));
  await page
    .getByText("synthetic@example.test · Using your ChatGPT plan", {
      exact: true,
    })
    .waitFor();
  await page.locator("#connection").evaluate((el) => (el.open = true));
  await page.locator("#connect").click();
  await page.getByText("Connection updated.", { exact: true }).waitFor();
  await page.waitForFunction(
    () => !document.getElementById("quickModel").disabled,
  );
  assert.equal(await page.locator("#quickModel option").count(), 2);
  assert.equal(await page.locator("#profiles option").count(), 1);
  await page.locator("#standardModel").selectOption("standard");
  await page.locator("#connection").evaluate((el) => (el.open = false));
  await run(page, "First synthetic paper");
  assert.equal(await page.locator("#rReaders .card").count(), 3);
  assert.match(await page.locator("#rEd").textContent(), /writing 84/);
  assert.match(await page.locator("#rRev").textContent(), /science 76/);
  assert.equal(await page.locator("#pipe .done").count(), 5);
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => scrollTo(0, 0));
  await mkdir("review", { recursive: true });
  await page.screenshot({
    path: "review/full-panel-light.png",
    fullPage: true,
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: "review/full-panel-dark.png", fullPage: true });
  assert.equal(
    await page.evaluate(
      () =>
        document.fonts.check('16px "IBM Plex Sans"') &&
        document.fonts.check("30px Newsreader"),
    ),
    true,
  );
  await run(page, "Second synthetic paper");
  await page.locator('[data-nav="library"]').click();
  await page.locator("#libQ").fill("First synthetic");
  assert.equal(await page.locator("#lib .card").count(), 1);
  await page
    .locator("#lib .card")
    .getByRole("button", { name: "Open report" })
    .click();
  await page.locator("#report").waitFor();
  assert.equal(await page.locator("#drop").isVisible(), false);
  assert.equal(
    await page.locator("#rTitle").textContent(),
    "First synthetic paper",
  );
  const layout = await page.evaluate(() => ({
    bars: document.getElementById("ladder").getBoundingClientRect().bottom,
    panel: document.getElementById("reportPanel").getBoundingClientRect().top,
  }));
  assert.ok(layout.panel >= layout.bars);
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true });
  });
  await page.locator("#reportPdf").click();
  await page.getByText("Download cancelled.", { exact: true }).waitFor();
  assert.equal(await page.locator("#reportPdf").isEnabled(), true);
  assert.equal(
    await page.evaluate(() => document.body.dataset.export),
    undefined,
  );
  await exportPDF(page, "report", "review/report-export.pdf");
  await page.locator('[data-lecture="faculty"]').click();
  const lectureWindow = page;
  await lectureWindow
    .locator("#pSub")
    .filter({ hasText: "First synthetic paper" })
    .waitFor();
  await lectureWindow.locator("#pGo").click();
  await lectureWindow
    .getByText("Done. Lectures saved to your library.", { exact: true })
    .waitFor();
  assert.equal(await lectureWindow.locator(".lesson").count(), 3);
  await exportPDF(page, "lectures", "review/background-export.pdf");
  assert.ok(
    (await lectureWindow.locator(".lesson .lb").first().textContent()).length >
      1000,
  );
  await lectureWindow.screenshot({
    path: "review/background-lectures.png",
    fullPage: true,
  });
  assert.equal(app.windows().length, 1);
  await page.locator("#back").click();
  await page.locator("#prepareLectures").waitFor();
  assert.equal(
    await page.locator("#rTitle").textContent(),
    "First synthetic paper",
  );
  assert.equal(await page.locator("#prepareLectures button").count(), 3);
  await page
    .locator("#prepareLectures")
    .screenshot({ path: "review/prepare-lectures.png" });
  for (const audience of ["student", "expert", "faculty"]) {
    await page.locator(`[data-lecture="${audience}"]`).click();
    await page
      .locator("#pSub")
      .filter({ hasText: "First synthetic paper" })
      .waitFor();
    assert.equal(app.windows().length, 1);
    await page.locator("#back").click();
    await page.locator("#prepareLectures").waitFor();
    assert.equal(
      await page.locator("#rTitle").textContent(),
      "First synthetic paper",
    );
  }
  await page.locator("[data-back]").click();
  await page.locator("#lib").waitFor();
  assert.equal(await page.locator("#report").isVisible(), false);
  await page.locator("#libQ").fill("");
  await run(page, "Partial synthetic paper", paper + " TEST_FAIL_EXPERT");
  assert.match(
    await page.locator("#rReaders").textContent(),
    /Field expert · unavailable/,
  );
  assert.match(await page.locator("#msg").textContent(), /Partial/);
  await page.locator('[data-nav="ledger"]').click();
  assert.equal(await page.locator("#sE").textContent(), "92");
  assert.equal(await page.locator("#sG").textContent(), "20");
  assert.equal(await page.locator("#sP").textContent(), "2");
  await page.locator('[data-nav="home"]').click();
  await upload(page, paper + " TEST_CANCEL");
  await page.locator("#go").click();
  await page.locator("#cancel").click();
  await page.getByText("Cancelled.", { exact: true }).waitFor();
  await page.locator('[data-nav="library"]').click();
  assert.equal(await page.locator("#lib .card").count(), 3);
  await page.locator("#libQ").fill("Partial synthetic");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await page
    .getByText("No papers match that search.", { exact: true })
    .waitFor();
  await page.locator("#libQ").fill("");
  await page
    .locator("#lib .card")
    .filter({ hasText: "First synthetic paper" })
    .getByRole("button", { name: "Open report" })
    .click();
  await app.close();
  app = undefined;
  page = await launch(mockMain, join(temp, "connected"));
  await page.locator('[data-nav="library"]').click();
  await page
    .locator("#lib .card")
    .filter({ hasText: "First synthetic paper" })
    .waitFor();
  assert.equal(await page.locator("#lib .card").count(), 2);
  await page
    .locator("#lib .card")
    .filter({ hasText: "First synthetic paper" })
    .locator('a[data-k="faculty"]')
    .click();
  const cached = page;
  await cached.locator(".lesson").first().waitFor();
  assert.equal(await cached.locator(".lesson").count(), 3);
  await page.locator("#back").click();
  await page.locator("#lib").waitFor();
  assert.equal(await page.locator("#report").isVisible(), false);
  await app.evaluate(({ app }) => {
    app.emit("activate");
    app.emit("activate");
    app.emit("second-instance");
  });
  await page.evaluate(() => {
    window.open(location.href);
  });
  assert.equal(app.windows().length, 1);
  assert.deepEqual(errors, []);
  console.log(
    "Passed: complete panel, partial failures, model selection, library search/delete, single-window enforcement, one-step Back navigation, report/background PDF export and cancellation, streaming, cached lessons, cancellation, ledger averages, light/dark UI and restart persistence.",
  );
} finally {
  if (app) await app.close();
  await rm(temp, { recursive: true, force: true });
}
