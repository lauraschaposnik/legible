import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { AUD, RDR, EDT, REV } from "./prompts.mjs";
import { setupAccount } from "./account.mjs";
GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.mjs", location.href).href;
const api = window.legible;
const account = setupAccount();
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const num = (v) => {
  if (v == null || typeof v !== "number" || !Number.isFinite(v)) return "–";
  return Math.max(0, Math.min(100, Math.round(v)));
};
let paperText = "",
  current = null,
  lib = [],
  primerKey = "",
  panelState = [];

const STAGES = [
  ...AUD.map((a, i) => [
    String(i + 1),
    a.n + " reader",
    "Blind read as a " + a.d,
  ]),
  ["E", "Editor", "Judges the writing: elegance, human voice, clarity"],
  ["R", "Reviewer", "Judges the science: soundness, evidence, novelty"],
];
function pipe(state, id = "pipe") {
  $(id).innerHTML = STAGES.map(
    (s, i) =>
      `<li class="${state[i] || ""}"><span class="ic">${s[0]}</span><span><b>${s[1]}</b><small>${s[2]}</small></span><span class="st">${{ run: "reading…", done: "done", err: "failed" }[state[i]] || "waiting"}</span></li>`,
  ).join("");
}
pipe([]);

// ---------- file input ----------
const drop = $("drop"),
  file = $("file");
drop.onclick = () => file.click();
drop.onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    file.click();
  }
};
drop.ondragover = (e) => {
  e.preventDefault();
  drop.classList.add("on");
};
drop.ondragleave = () => drop.classList.remove("on");
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove("on");
  if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
};
$("browse").onclick = () => file.click();
document.querySelectorAll(".tab").forEach(
  (b) =>
    (b.onclick = () => {
      document
        .querySelectorAll(".tab")
        .forEach((x) => x.classList.toggle("on", x === b));
      const t = b.dataset.t;
      $("drop").classList.toggle("hidden", t !== "pdf");
      $("paste").classList.toggle("hidden", t === "pdf");
      $("paste").placeholder =
        t === "latex"
          ? "Paste the LaTeX source (the .tex file's contents)."
          : "Paste the paper's text: abstract, introduction, methods… the more the better.";
      if (t !== "pdf") {
        paperText = "";
        $("paste").focus();
      }
    }),
);
file.onchange = () => file.files[0] && readFile(file.files[0]);
async function readFile(f) {
  if (account.blocked) return;
  account.setWorking(true);
  $("msg").textContent = "Reading " + f.name + "…";
  try {
    if (f.size > 25 * 1024 * 1024)
      throw new Error("Choose a file smaller than 25 MB.");
    let text;
    if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
      const task = getDocument({
        data: new Uint8Array(await f.arrayBuffer()),
        isEvalSupported: false,
        cMapUrl: new URL("./cmaps/", location.href).href,
        cMapPacked: true,
        standardFontDataUrl: new URL("./standard_fonts/", location.href).href,
        wasmUrl: new URL("./wasm/", location.href).href,
      });
      try {
        const pdf = await task.promise,
          parts = [];
        let length = 0;
        for (
          let i = 1;
          i <= Math.min(pdf.numPages, 60) && length < 60000;
          i++
        ) {
          const tc = await (await pdf.getPage(i)).getTextContent();
          const part = tc.items
            .map((t) => (t.str || "") + (t.hasEOL ? "\n" : " "))
            .join("");
          parts.push(part);
          length += part.length;
          $("msg").textContent = `Reading page ${i} of ${pdf.numPages}…`;
        }
        text = parts.join("\n\n");
      } finally {
        await task.destroy();
      }
    } else text = await f.text();
    text = text.replace(/[ \t]+/g, " ").trim();
    if (text.length < 500)
      throw new Error(
        "Very little text came out of that file. If it is a scanned PDF, paste the text instead.",
      );
    if (text.length > 2000000)
      throw new Error("Paper text is too large. Choose a shorter file.");
    paperText = text;
    $("paste").value = text;
    $("msg").textContent =
      f.name + " is ready (" + text.length.toLocaleString() + " characters).";
  } catch (e) {
    paperText = "";
    $("paste").value = "";
    $("msg").textContent = e.message;
  } finally {
    file.value = "";
    account.setWorking(false);
  }
}
$("paste").oninput = () => {
  paperText = "";
};

$("go").onclick = run;
const t0 = { v: 0 };
function log(i, text) {
  if (!t0.v) t0.v = Date.now();
  const li = document.createElement("li"),
    s = Math.round((Date.now() - t0.v) / 1000);
  li.innerHTML = `<time>${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</time><b></b><span></span>`;
  li.children[1].textContent = STAGES[i][1];
  li.children[2].textContent = text;
  $("log").appendChild(li);
  $("log").scrollTop = $("log").scrollHeight;
}
function summary(i, r) {
  if (!r) return "no answer";
  if (i < AUD.length)
    return (
      `comprehension ${num(r.score)}; ` +
      (r.lost_section
        ? `lost the thread at section ${r.lost_section}${r.sections ? " of " + r.sections : ""}${r.lost_name ? " (" + r.lost_name + ")" : ""}`
        : "never lost the thread") +
      ((r.missing || []).length
        ? `; missing ${r.missing.length} background topics`
        : "")
    );
  if (i === AUD.length)
    return `writing ${num(r.readability)}/100; elegance ${r.elegance ?? "–"}/10, human voice ${r.human ?? "–"}/10`;
  return `science ${num(r.science_score)}/100; verdict: ${r.verdict || "none"}`;
}
async function run() {
  const text = (paperText || $("paste").value).trim();
  if (text.length < 500) {
    $("msg").textContent =
      "Add a paper first: at least a full abstract and introduction.";
    return;
  }
  account.setWorking(true);
  $("msg").textContent = "The panel is reading…";
  t0.v = 0;
  panelState = [];
  pipe(panelState);
  $("log").innerHTML = "";
  $("log").classList.remove("hidden");
  try {
    current = await api.analyse({
      text,
      title: $("title").value,
      pub: $("pub").checked,
      ...account.selection(),
    });
    render(current);
    await libLoad();
    $("msg").textContent = Object.keys(current.errors || {}).length
      ? "Partial report saved. Failed agents are marked in the report."
      : "Done. Saved to your library.";
    navigate("report?paper=" + encodeURIComponent(current.id));
  } catch (e) {
    $("msg").textContent = e.message;
  } finally {
    account.setWorking(false);
  }
}
api.onEvent((e) => {
  if (e.kind === "panel") {
    panelState[e.index] = e.state;
    pipe(panelState);
    log(
      e.index,
      e.state === "run"
        ? "started reading"
        : e.state === "done"
          ? summary(e.index, e.report)
          : "failed: " + e.error,
    );
  }
  if (e.kind === "library")
    libLoad().catch((error) => {
      $("libNote").textContent = error.message;
    });
  if (e.kind === "lecture" && primerKey === e.id + ":" + e.audience) {
    if (e.state === "planning")
      $("pMsg").textContent = "The course planner is choosing topics…";
    if (e.state === "plan") {
      renderLessons(e.lessons);
      $("pMsg").textContent = "Lecturers are writing…";
    }
    const el = document.querySelector("#les" + e.index + " .lb");
    if (el && (e.state === "text" || e.state === "done"))
      el.innerHTML = md(e.text);
    if (el && e.state === "err")
      el.innerHTML = '<p class="err">' + esc(e.error) + "</p>";
  }
});

// ---------- report ----------
function primerHref(k) {
  return "#primer-" + k;
}
function render(c) {
  pipe(
    [
      ...c.readers.map((r) => (Number.isFinite(r.score) ? "done" : "err")),
      Number.isFinite(c.ed.readability) ? "done" : "err",
      Number.isFinite(c.rev.science_score) ? "done" : "err",
    ],
    "reportPipe",
  );
  $("reportExportStatus").textContent = "";
  $("report").classList.remove("hidden");
  $("sampleNote").classList.toggle("hidden", !c.isSample);
  $("rTitle").textContent = c.title;
  $("rMeta").textContent = [
    c.rev.field,
    c.rev.subfield,
    c.date ? new Date(c.date).toLocaleDateString() : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const rs = c.readers.map((r) => num(r.score));
  $("rBig").innerHTML = [
    ...AUD.map((a, i) => [rs[i], a.n.toLowerCase() + " comprehension"]),
    [num(c.ed.readability), "writing quality (editor)"],
  ]
    .map((x) => `<div><b>${x[0]}</b><span>${x[1]}</span></div>`)
    .join("");
  $("ladder").innerHTML = AUD.map(
    (a, i) =>
      `<div class="rung"><a href="${primerHref(a.k)}" data-k="${a.k}">${a.n}<small>${a.d}</small></a><div class="bar"><i style="width:${typeof rs[i] === "number" ? rs[i] : 0}%"></i></div><b>${rs[i]}</b></div>`,
  ).join("");
  const r = c.rev,
    e = c.ed,
    L = (xs) =>
      `<ul class="tight">${(xs || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  $("rRev").innerHTML =
    `<h3>Reviewer · science ${num(r.science_score)}/100</h3>${r.verdict ? `<span class="verdict">${esc(r.verdict)}</span>` : ""}
   <p>${esc(r.summary)}</p><p class="note">Soundness ${esc(r.soundness ?? "–")}/10 · Evidence ${esc(r.evidence ?? "–")}/10 · Novelty ${esc(r.novelty ?? "–")}/10</p>
   <b>Strengths</b>${L(r.strengths)}<p style="margin-bottom:0"><b>Concerns</b></p>${L(r.concerns)}`;
  $("rEd").innerHTML =
    `<h3>Editor · writing ${num(e.readability)}/100</h3><p>${esc(e.summary)}</p>
   <p class="note">"From the Book" elegance ${esc(e.elegance ?? "–")}/10 · Human voice ${esc(e.human ?? "–")}/10 · Structure ${esc(e.structure ?? "–")}/10 · Clarity ${esc(e.clarity ?? "–")}/10 · Definitions ${esc(e.definitions ?? "–")}/10</p>
   ${e.best ? `<p><b>Best put:</b> ${esc(e.best)}</p>` : ""}${e.worst ? `<p><b>Most hidden:</b> ${esc(e.worst)}</p>` : ""}
   <b>Fixes worth making</b><ul class="tight">${(e.issues || []).map((x) => `<li><b>${esc(x.where)}:</b> ${esc(x.problem)} <i>${esc(x.fix)}</i></li>`).join("")}</ul>
   ${(e.jargon || []).length ? `<p style="margin-bottom:0"><b>Heavy or undefined terms</b></p>${e.jargon.map((j) => `<span class="tag">${esc(j)}</span>`).join("")}` : ""}`;
  $("rReaders").innerHTML = c.readers
    .map((x, i) =>
      typeof x.score !== "number"
        ? `<div class="card"><h3>${AUD[i].n} · unavailable</h3><p class="err">${esc(c.errors?.[AUD[i].k] || "This reader did not return a report.")}</p></div>`
        : `<div class="card"><h3>${AUD[i].n} · ${num(x.score)}</h3>
   <p><b>Takeaway:</b> ${esc(x.takeaway || "No answer.")}</p>
   <p><b>Lost at:</b> ${x.lost_section ? `Section ${esc(x.lost_section)}${x.sections ? " of " + esc(x.sections) : ""}${x.lost_name ? " (" + esc(x.lost_name) + ")" : ""}. ` : x.lost_at ? "" : "Never lost the thread."}${esc(x.lost_at || "")}</p>
   ${(x.missing || []).length ? `<p style="margin-bottom:4px"><b>Background they were missing</b></p>${x.missing.map((m) => `<span class="tag">${esc(m)}</span>`).join("")}` : ""}
   ${x.minutes ? `<p class="note">About ${esc(Math.round(x.minutes))} minutes to read properly.</p>` : ""}</div>`,
    )
    .join("");
  if (typeof e.readability !== "number")
    $("rEd").innerHTML =
      '<h3>Editor · unavailable</h3><p class="err">' +
      esc(c.errors?.editor || "The editor did not return a report.") +
      "</p>";
  if (typeof r.science_score !== "number")
    $("rRev").innerHTML =
      '<h3>Reviewer · unavailable</h3><p class="err">' +
      esc(c.errors?.reviewer || "The reviewer did not return a report.") +
      "</p>";
}

// ---------- local ledger ----------
function ledger() {
  const papers = lib.map(parse).filter(Boolean);
  $("sN").textContent = papers.length.toLocaleString();
  $("sP").textContent = papers.filter(
    (c) =>
      c.readers.every((r) => typeof r.score === "number") &&
      typeof c.ed.readability === "number" &&
      typeof c.rev.science_score === "number",
  ).length;
  $("statnote").textContent =
    "Counters describe the papers saved on this computer. Unavailable scores are excluded; nothing is shared publicly.";
  const average = (xs) =>
    xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : "–";
  const av = AUD.map((a, i) =>
    average(papers.map((c) => c.readers[i]?.score).filter(Number.isFinite)),
  );
  $("sU").textContent = av[0];
  $("sE").textContent = av[2];
  $("sG").textContent = average(
    papers
      .filter(
        (c) =>
          Number.isFinite(c.readers[0]?.score) &&
          Number.isFinite(c.readers[2]?.score),
      )
      .map((c) => c.readers[2].score - c.readers[0].score),
  );
  $("avgLadder").innerHTML = AUD.map(
    (a, i) =>
      `<div class="rung"><span><b style="font:600 16px 'IBM Plex Sans'">${a.n}</b></span><div class="bar"><i style="width:${typeof av[i] === "number" ? av[i] : 0}%"></i></div><b>${av[i]}</b></div>`,
  ).join("");
  $("feed").innerHTML =
    papers
      .slice(0, 10)
      .map(
        (c) =>
          `<li><span>${c.pub ? esc(c.title) : '<span class="note">Title kept private</span>'}<br><span class="note">${esc(c.rev.field)} · ${esc(new Date(c.date).toLocaleDateString())}</span></span><span class="sc">Student ${num(c.readers[0]?.score)} · Faculty ${num(c.readers[1]?.score)} · Expert ${num(c.readers[2]?.score)}</span></li>`,
      )
      .join("") || '<li><span class="note">No papers yet.</span></li>';
  const fields = {};
  papers.forEach((c) => {
    if (c.rev.field) fields[c.rev.field] = (fields[c.rev.field] || 0) + 1;
  });
  $("fields").textContent = Object.keys(fields).length
    ? "Most analysed fields: " +
      Object.entries(fields)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([f, n]) => `${f} (${n})`)
        .join(", ")
    : "";
}

// ---------- primer (lecturer agents) ----------
function md(s) {
  return esc(s)
    .split(/\n{2,}/)
    .map((b) => {
      b = b
        .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
      if (/^#{1,4} /.test(b)) return `<h4>${b.replace(/^#+ /, "")}</h4>`;
      if (/^[-*] /m.test(b))
        return `<ul class="tight">${b
          .split(/\n/)
          .map((l) => `<li>${l.replace(/^[-*] /, "")}</li>`)
          .join("")}</ul>`;
      return `<p>${b.replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}
let viewVersion = 0,
  primerReportId = "sample";
function openPrimer(id, audience) {
  navigate("primer-" + audience + "?paper=" + encodeURIComponent(id));
}
async function showPrimer(k, id) {
  const version = ++viewVersion;
  primerReportId = id || current?.id || "sample";
  scrollTo(0, 0);
  const a = AUD.find((a) => a.k === k);
  if (!a) return showMain();
  primerKey = (id || current?.id || "") + ":" + k;
  $("main").classList.add("hidden");
  $("primer").classList.remove("hidden");
  $("pTitle").textContent =
    "Background for the " + a.n.toLowerCase() + " reader";
  $("pBody").innerHTML = "";
  $("pMsg").textContent = "";
  $("pSub").textContent = "Loading paper…";
  $("pGo").hidden = true;
  $("lecturePdf").hidden = true;
  $("lectureExportStatus").textContent = "";
  await libLoad();
  if (version !== viewVersion) return;
  const c = id ? lib.map(parse).find((c) => c.id === id) : current;
  if (!c || c.isSample) {
    $("pSub").textContent =
      "Run a paper through the panel first, then click an audience.";
    $("pGo").hidden = true;
    return;
  }
  current = c;
  primerKey = c.id + ":" + k;
  $("pGo").hidden = false;
  $("pSub").textContent =
    `For “${c.title}”. Lecturer agents teach what a ${a.d} needs to know first. They do not re-explain the paper itself.`;
  const cached = c.primers?.[k];
  if (cached) {
    renderLessons(cached);
    $("lecturePdf").hidden = !cached.some((l) => l.text);
    $("pGo").textContent = cached.some((l) => !l.text)
      ? "Finish the lectures"
      : "Prepare again";
  } else $("pGo").textContent = "Prepare the lectures";
  $("pGo").onclick = () => lecture(c, a);
  account.controls();
}
function renderLessons(ls) {
  $("pBody").innerHTML = ls
    .map(
      (l, i) =>
        `<div class="lesson" id="les${i}"><h3>${i + 1}. ${esc(l.title)}</h3><p class="note">${esc(l.why)}</p><div class="lb">${l.text ? md(l.text) : l.error ? '<p class="err">' + esc(l.error) + "</p>" : ""}</div></div>`,
    )
    .join("");
}
async function lecture(c, a) {
  account.setWorking(true);
  $("pMsg").textContent = "The course planner is choosing topics…";
  let message;
  try {
    const result = await api.lecture({
      id: c.id,
      audience: a.k,
      retry: c.primers?.[a.k]?.some((l) => !l.text) || false,
      ...account.selection(),
    });
    message = result.partial
      ? "Some lessons could not finish. Completed lessons are saved; choose Finish the lectures to retry."
      : "Done. Lectures saved to your library.";
  } catch (e) {
    message = e.message + " Completed lessons are saved.";
  } finally {
    if (primerKey === c.id + ":" + a.k) {
      await showPrimer(a.k, c.id).catch((e) => {
        message = e.message;
      });
      if (primerKey === c.id + ":" + a.k) $("pMsg").textContent = message;
    }
    account.setWorking(false);
  }
}
const VIEWS = [
  "home",
  "report",
  "how-it-works",
  "agents",
  "scoring",
  "library",
  "ledger",
];
function showMain(v) {
  viewVersion++;
  primerKey = "";
  v = VIEWS.includes(v) ? v : "home";
  $("primer").classList.add("hidden");
  $("main").classList.remove("hidden");
  document
    .querySelectorAll("[data-v]")
    .forEach((x) => (x.style.display = x.dataset.v === v ? "" : "none"));
  document
    .querySelectorAll("[data-nav]")
    .forEach((a) => a.classList.toggle("on", a.dataset.nav === v));
}
// Keep navigation within this document and make Back retrace one entry.
const initialRoute =
  location.hash.slice(1).replace(/^analyse$/, "home") || "home";
history.replaceState({ legibleIndex: 0 }, "", "#" + initialRoute);
function navigate(hash) {
  if (hash === "analyse") hash = "home";
  if (location.hash === "#" + hash) return;
  history.pushState(
    { legibleIndex: (history.state?.legibleIndex || 0) + 1 },
    "",
    "#" + hash,
  );
  route();
}
function goBack() {
  if ((history.state?.legibleIndex || 0) > 0) history.back();
  else {
    history.replaceState({ legibleIndex: 0 }, "", "#home");
    route();
  }
}
$("back").onclick = goBack;
document.querySelector("[data-back]").onclick = goBack;
async function showSavedReport(id) {
  showMain("report");
  const version = viewVersion;
  $("report").classList.add("hidden");
  scrollTo(0, 0);
  await libLoad();
  if (version !== viewVersion) return;
  current = id === "sample" ? SAMPLE : lib.map(parse).find((c) => c.id === id);
  if (current) render(current);
  else {
    showMain("library");
    $("libNote").textContent = "This report is no longer in your library.";
  }
}
async function exportPdf(kind) {
  const button = $(kind === "report" ? "reportPdf" : "lecturePdf");
  const message = $(
    kind === "report" ? "reportExportStatus" : "lectureExportStatus",
  );
  button.disabled = true;
  message.textContent = "Preparing PDF…";
  // Only the selected report/lecture page is included by the print stylesheet.
  document.body.dataset.export = kind;
  try {
    await document.fonts.ready;
    const name =
      kind === "report"
        ? current?.title
        : $("pTitle").textContent + " - " + current?.title;
    const result = await api.exportPdf({ kind, name });
    message.textContent = result.saved ? "PDF saved." : "Download cancelled.";
  } catch (e) {
    message.textContent = e.message;
  } finally {
    delete document.body.dataset.export;
    button.disabled = false;
  }
}
$("reportPdf").onclick = () => exportPdf("report");
$("lecturePdf").onclick = () => exportPdf("lectures");
function route() {
  const h = location.hash.slice(1),
    m = h.match(/^primer-(student|faculty|expert)(?:\?paper=(.*))?$/);
  if (h.startsWith("report?paper=")) {
    showSavedReport(decodeURIComponent(h.slice("report?paper=".length))).catch(
      (e) => {
        $("msg").textContent = e.message;
      },
    );
  } else if (m) {
    document
      .querySelectorAll("[data-nav]")
      .forEach((a) => a.classList.remove("on"));
    showPrimer(m[1], m[2] ? decodeURIComponent(m[2]) : null).catch((e) => {
      $("pMsg").textContent = e.message;
    });
  } else {
    showMain(h);
    scrollTo(0, 0);
  }
}
// ---------- my library ----------
async function libLoad() {
  const rows = await api.library();
  lib = rows.map((c) => ({
    id: c.id,
    savedAt: c.savedAt || Date.parse(c.date),
    json: JSON.stringify(c),
  }));
  libRender();
  ledger();
}
function parse(e) {
  try {
    return JSON.parse(e.json);
  } catch (x) {
    return null;
  }
}
function libRender() {
  const q = ($("libQ").value || "").toLowerCase().trim();
  const items = lib
    .map((e) => [e, parse(e)])
    .filter(
      ([e, c]) =>
        c &&
        (!q ||
          (c.title + " " + (c.rev?.field || "") + " " + (c.rev?.subfield || ""))
            .toLowerCase()
            .includes(q)),
    );
  if (!lib.length) {
    $("lib").innerHTML =
      `<div class="card"><h3>No papers yet</h3><p class="note">Run a paper on the Home tab and it will appear here with its report.</p><a href="#home" style="color:var(--pen);font-weight:600">Analyse a paper</a></div>`;
    return;
  }
  if (!items.length) {
    $("lib").innerHTML = `<p class="note">No papers match that search.</p>`;
    return;
  }
  $("lib").innerHTML = items
    .map(
      ([
        e,
        c,
      ]) => `<div class="card" data-id="${esc(e.id)}"><h3>${esc(c.title)}</h3>
    <p class="note" style="margin:0">${esc([c.rev?.field, c.rev?.subfield].filter(Boolean).join(" · "))}${c.rev?.field ? " · " : ""}${esc(new Date(e.savedAt).toLocaleDateString())}</p>
    <div class="mini">${AUD.map((a, i) => `<div><b>${num(c.readers?.[i]?.score)}</b>${esc(a.n)}</div>`).join("")}</div>
    <p class="note" style="margin:0">Writing ${num(c.ed?.readability)} · Science ${num(c.rev?.science_score)}${
      c.primers
        ? " · lectures for " +
          Object.keys(c.primers)
            .map((k) => AUD.find((a) => a.k === k)?.n.toLowerCase())
            .filter(Boolean)
            .join(", ")
        : ""
    }</p>
    <div class="row"><button data-act="open">Open report</button><button class="ghost" data-act="copy">Copy summary</button><button class="ghost" data-act="del">Delete</button></div>
    <p class="note" style="margin:8px 0 0">Background: ${AUD.map((a) => `<a class="bg" data-act="primer" data-k="${a.k}" href="${primerHref(a.k)}" >${a.n}</a>`).join(" · ")}</p></div>`,
    )
    .join("");
}
$("libQ").oninput = libRender;
$("lib").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]"),
    card = ev.target.closest("[data-id]");
  if (!b || !card) return;
  const e = lib.find((x) => x.id === card.dataset.id),
    c = e && parse(e);
  if (!c) return;
  const act = b.dataset.act;
  if (act === "primer") {
    ev.preventDefault();
    openPrimer(c.id, b.dataset.k);
    return;
  }
  if (act === "open") {
    navigate("report?paper=" + encodeURIComponent(c.id));
  }
  if (act === "copy") {
    const t = [
      c.title,
      [c.rev?.field, c.rev?.subfield].filter(Boolean).join(", "),
      "",
      ...AUD.map((a, i) => {
        const r = c.readers?.[i] || {};
        if (typeof r.score !== "number") return `${a.n}: unavailable`;
        return (
          `${a.n}: ${num(r.score)}/100` +
          (r.lost_section
            ? `, lost at section ${r.lost_section}${r.sections ? " of " + r.sections : ""}${r.lost_name ? " (" + r.lost_name + ")" : ""}`
            : ", never lost the thread")
        );
      }),
      `Writing (editor): ${num(c.ed?.readability)}/100. ${c.ed?.summary || ""}`,
      `Science (reviewer): ${num(c.rev?.science_score)}/100, ${c.rev?.verdict || ""}. ${c.rev?.summary || ""}`,
      "",
      "Analysed with Legible, an AIRSHIP Lab initiative",
    ].join("\n");
    try {
      await api.copy(t);
      b.textContent = "Copied";
    } catch (x) {
      b.textContent = "Copy failed";
    }
    setTimeout(() => (b.textContent = "Copy summary"), 1800);
  }
  if (act === "del") {
    if (!b.classList.contains("danger")) {
      b.classList.add("danger");
      b.textContent = "Confirm delete";
      setTimeout(() => {
        if (b.isConnected) {
          b.classList.remove("danger");
          b.textContent = "Delete";
        }
      }, 4000);
      return;
    }
    try {
      await api.remove(e.id);
      await libLoad();
    } catch (error) {
      $("libNote").textContent = error.message;
    }
  }
});
libRender();

const ph = "[the paper's text goes here]";
const BRIEFS = [
  ...AUD.map((a) => [
    a.n + " reader",
    "Selected reader model",
    "Blind: sees only the paper",
    RDR(a, ph),
  ]),
  ["Editor", "Standard model", "Sees only the paper", EDT(ph)],
  ["Reviewer", "Standard model", "Sees only the paper", REV(ph)],
  [
    "Course planner",
    "Selected reader model",
    "Sees one reader's gaps, the editor's jargon list and the paper's opening",
    "Chooses 3 to 5 prerequisite topics the reader must learn first, ordered so each builds on the last. Background only, never the paper's own contribution.",
  ],
  [
    "Lecturers",
    "Standard model, one per topic",
    "Sees the topic, why the paper needs it, and the reader's stage",
    "Writes a 300 to 450 word mini-lecture from what the reader already knows, with a worked example, the notation the paper is likely to use, where it shows up in the paper, and one classic source to go further.",
  ],
];
$("agentCards").innerHTML = BRIEFS.map(
  (b) =>
    `<div class="card"><h3>${esc(b[0])}</h3><p class="note">${esc(b[1])} · ${esc(b[2])}</p>${b[3].length > 400 ? `<details><summary>Full brief</summary><pre class="brief">${esc(b[3])}</pre></details>` : `<p>${esc(b[3])}</p>`}</div>`,
).join("");
window.addEventListener("popstate", route);
document.addEventListener("click", (e) => {
  const l = e.target.closest(".rung a[data-k], [data-lecture]");
  if (l) {
    e.preventDefault();
    openPrimer(current?.id || "sample", l.dataset.lecture || l.dataset.k);
  }
  const external = e.target.closest('a[href="https://airship-lab.github.io/"]');
  if (external) {
    e.preventDefault();
    api.lab().catch((error) => {
      $("accountStatus").textContent = error.message;
    });
  }
});

document.addEventListener("click", (e) => {
  if (e.defaultPrevented) return;
  const link = e.target.closest('a[href^="#"]');
  if (link) {
    e.preventDefault();
    navigate(link.getAttribute("href").slice(1));
  }
});

// ---------- optional sample report ----------
const SAMPLE = {
  isSample: true,
  id: "sample",
  date: "",
  title: "Sparse attention routing for low-resource speech recognition",
  rev: {
    field: "Computer science",
    subfield: "Speech recognition",
    verdict: "minor revision",
    soundness: 7,
    evidence: 6,
    novelty: 7,
    science_score: 71,
    summary:
      "The paper proposes routing each audio frame to a small subset of attention heads, cutting compute by 40% with a small word-error-rate cost. Experiments cover six low-resource languages.",
    strengths: [
      "Clear compute savings on realistic hardware",
      "Ablations isolate the routing component",
      "Code and configs released",
    ],
    concerns: [
      "Only one baseline family compared",
      "No variance across seeds",
      "Gains shrink on the largest language",
    ],
  },
  ed: {
    readability: 58,
    elegance: 5,
    human: 4,
    structure: 7,
    clarity: 5,
    definitions: 4,
    summary:
      "Well organised, and the central idea is a good one, but the paper reaches it by the long road. Notation arrives before motivation, so the reader meets the routing equation before knowing what problem it solves. Once the idea lands it is simple; the writing should let it land sooner.",
    best: "Section 5.2, the one-paragraph analogy between routing and a hospital triage desk, which makes the load-balancing term feel necessary.",
    worst:
      "Section 3.1, where three pages of notation precede any statement of what the method is for.",
    issues: [
      {
        where: "Section 3.1 (Method)",
        problem: "Routing equation appears before any intuition.",
        fix: "Lead with a one-paragraph picture of the idea.",
      },
      {
        where: "Section 4 (Experiments), Table 2",
        problem: "WER and RTF unexplained in caption.",
        fix: "Define both in the caption.",
      },
    ],
    jargon: ["WER", "RTF", "top-k gating", "CTC loss", "conformer"],
  },
  readers: [
    {
      score: 44,
      takeaway:
        "Routing each audio frame to only a few attention heads makes speech recognition cheaper with little accuracy loss.",
      sections: 7,
      lost_section: 3,
      lost_name: "Method",
      lost_at: "The routing equations and why a load-balancing loss is needed.",
      missing: [
        "mixture of experts",
        "CTC loss",
        "conformer blocks",
        "word error rate",
      ],
      minutes: 90,
    },
    {
      score: 78,
      takeaway:
        "Sparse head routing trades a small WER increase for a 40% FLOP reduction.",
      sections: 7,
      lost_section: 4,
      lost_name: "Experiments",
      lost_at: "How real-time factor was measured across hardware.",
      missing: ["real-time factor conventions"],
      minutes: 35,
    },
    {
      score: 91,
      takeaway:
        "A mixture-of-heads conformer with a balancing loss; solid but narrow baselines.",
      sections: 7,
      lost_section: null,
      lost_at: "",
      missing: [],
      minutes: 20,
    },
  ],
};
libLoad().catch((e) => {
  $("libNote").textContent = e.message;
});
route();
