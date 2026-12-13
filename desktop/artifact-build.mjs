import { readFile, writeFile, cp, mkdir } from "node:fs/promises";
// Import the canonical artifact's markup and stylesheet, rather than a redesign.
export async function prepareArtifact() {
  const original = await readFile("../artifact/index.html", "utf8");
  let html = original.slice(0, original.indexOf('<script src="https://cdnjs'));
  const css = original.match(/<style>([\s\S]*?)<\/style>/)[1];
  html = html
    .replace(
      /<style>[\s\S]*?<\/style>/,
      '<link rel="stylesheet" href="./legible.css">',
    )
    .replace(/<script type="application\/json"[\s\S]*?<\/script>\n/, "")
    .replace(/<link[^>]+(?:fonts.googleapis|artifact-thumbnail)[^>]*>\n/g, "")
    .replace(/<meta name="claude:search"[^>]*>\n/, "")
    .replace(
      '<meta charset="utf-8">',
      `<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">`,
    );
  // Keep the source artifact intact; the desktop app uses only My library.
  html = html
    .replace('<a href="#ledger" data-nav="ledger">Privacy</a>', "")
    .replace(/<section class="band" data-v="ledger"[\s\S]*?<\/section>\n/, "")
    .replace(/    <label class="chk">[\s\S]*?<\/label>\n/, "")
    .replace(/    <div><h3>The ledger<\/h3>[\s\S]*?<\/div>\n/, "");
  const replacements = [
    [
      "Text is extracted in your browser; scanned PDFs need the Text tab. You need to be signed in to Claude: the agents run on your own account.",
      "Text is extracted on your computer; scanned PDFs need the Text tab. Connect ChatGPT above: the agents run on your own subscription.",
    ],
    [
      "<b>Private by design.</b> The paper's text goes from your browser to Claude, on your own Claude account, to run the panel. Nothing about it is shared: the only public number is how many times Analyse has been pressed. Your reports, with the opening of each paper that the lectures need, are kept in your own private library, which only you can see.",
      "<b>Private by design.</b> The paper's text goes from this computer to OpenAI, on your own ChatGPT plan, to run the panel. Reports, lectures and a short paper excerpt are saved in My library on this computer. Nothing is published to other users.",
    ],
    [
      "<div><h3>Privacy and the counter</h3><p>The only shared number is how many times Analyse has been pressed. Nothing about your paper is shared; your reports stay in your own private library.</p></div>",
      "<div><h3>Privacy</h3><p>Nothing about your paper is shared. The agents run on your own ChatGPT plan, and your reports stay in My library on this computer.</p></div>",
    ],
    [
      "The three readers use Claude's faster model and never see each other's notes or the reviewer's report; the editor and reviewer use the standard model.",
      "The three readers use your selected reader model and never see each other's notes or the reviewer's report; the editor and reviewer use your selected standard model.",
    ],
    ["judgement of Claude agents", "judgement of AI agents"],
    ["in a new tab,", "on a page in this app,"],
    [
      "Only you can see your library.",
      "Your library stays on this computer, shared by users of this OS account.",
    ],
    ["a separate Claude call", "a separate model call"],
    [
      "PDF text extracted in your browser",
      "PDF text extracted on your computer",
    ],
    ["opens a new tab.", "opens a lecture page in this app."],
    ["saved in your browser.", "saved on your computer."],
    ["The readers are Claude playing", "The readers are AI models playing"],
    ['<span class="pill" title="A plain count of presses. Papers are not kept on any shared store."><b id="sN">–</b> times Analyse was pressed', '<span class="pill" title="Reports saved on this computer"><b id="sN">–</b> papers saved here'],
  ];
  for (const [from, to] of replacements) {
    if (!html.includes(from))
      throw new Error("Artifact markup changed: " + from);
    html = html.replaceAll(from, to);
  }
  html = html.replace(
    /  <div class="wip" id="installBox"[\s\S]*?(?=\n<\/div><\/section>)/,
    '  <div class="disc" id="installHint"><b>You are using the Legible desktop app.</b> Your reports and background lectures are saved automatically on this computer and remain available after restarting. Sign in with your own ChatGPT account to run the agents.</div>',
  );
  html = html
    .replace(
      '<p class="sample hidden" id="sampleNote">',
      `<section id="prepareLectures" style="margin-top:40px" aria-labelledby="lectureHeading">
    <h2 id="lectureHeading">Prepare Lectures</h2>
    <p class="note">Choose the audience to prepare or revisit their background lectures.</p>
    <div class="row"><button data-lecture="student">Student</button><button data-lecture="faculty">Early faculty</button><button data-lecture="expert">Field expert</button></div>
  </section>
  <p class="sample hidden" id="sampleNote">`,
    )
    .replace(
      '<a href="#" id="back" style="color:var(--pen)">Back to the evaluator</a>',
      '<button id="back" class="ghost" type="button">← Back to report</button>',
    );
  html = html
    .replaceAll('data-v="analyse"', 'data-v="home"')
    .replaceAll('href="#analyse"', 'href="#home"')
    .replace('data-nav="analyse">Analyse', 'data-nav="home">Home')
    .replace('data-v="home" id="report"', 'data-v="report" id="report"')
    .replace("← Back to report", "← Back")
    .replace(
      '<h2 id="rTitle">',
      '<div class="row page-actions"><button class="ghost" data-back>← Back</button><button id="reportPdf">Download report PDF</button><span id="reportExportStatus" class="note" role="status"></span></div><h2 id="rTitle">',
    )
    .replace(
      '<div class="ladder" id="ladder"></div>',
      '<div class="ladder" id="ladder"></div><section id="reportPanel" style="margin-top:28px"><h3>The panel</h3><ol class="pipe" id="reportPipe"></ol></section>',
    )
    .replace(
      '<div id="pBody"></div>',
      '<div class="row page-actions"><button id="lecturePdf" hidden>Download background PDF</button><span id="lectureExportStatus" class="note" role="status"></span></div><div id="pBody"></div>',
    )
    .replace(
      '<div class="card sub-card">',
      '<p class="note"><a href="#report?paper=sample">View a sample report</a></p><div class="card sub-card">',
    )
    .replace("on the Analyse tab", "on the Home tab");
  const account = await readFile("src/account.html", "utf8");
  html = html
    .replace("</header>", "</header>\n" + account)
    .replace(
      '<button id="go">Analyse</button>',
      '<button id="go" disabled>Analyse</button><button id="cancel" class="ghost" hidden>Cancel</button>',
    )
    .replace(
      '<button id="pGo">Prepare the lectures</button>',
      '<button id="pGo" disabled>Prepare the lectures</button><button id="pCancel" class="ghost" hidden>Cancel</button>',
    );
  await writeFile(
    "dist/index.html",
    html +
      '<script type="module" src="./renderer.js"></script>\n</body>\n</html>\n',
  );
  const fontCss =
    `@font-face{font-family:Newsreader;font-style:normal;font-weight:200 800;font-display:swap;src:url('./fonts/newsreader-latin-standard-normal.woff2') format('woff2')}\n` +
    [400, 500, 600]
      .map(
        (w) =>
          `@font-face{font-family:'IBM Plex Sans';font-style:normal;font-weight:${w};font-display:swap;src:url('./fonts/ibm-plex-sans-latin-${w}-normal.woff2') format('woff2')}`,
      )
      .join("\n");
  await writeFile(
    "dist/legible.css",
    fontCss + "\n" + css + "\n" + (await readFile("src/desktop.css", "utf8")),
  );
  await cp("../artifact/airship-logo-white.png", "dist/airship-logo-white.png");
  await mkdir("dist/fonts", { recursive: true });
  await cp(
    "node_modules/@fontsource-variable/newsreader/files/newsreader-latin-standard-normal.woff2",
    "dist/fonts/newsreader-latin-standard-normal.woff2",
  );
  for (const w of [400, 500, 600])
    await cp(
      `node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${w}-normal.woff2`,
      `dist/fonts/ibm-plex-sans-latin-${w}-normal.woff2`,
    );
}
