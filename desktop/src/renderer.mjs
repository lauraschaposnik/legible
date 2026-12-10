import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
GlobalWorkerOptions.workerSrc = new URL(
  "./pdf.worker.mjs",
  window.location.href,
).href;
const $ = (id) => document.getElementById(id),
  api = window.legible;
let sharing = false,
  busy = false;
function status(s) {
  $("status").textContent = s;
}
function controls() {
  $("run").disabled = busy || !sharing || !$("model").value;
  $("connect").disabled = busy;
  $("disconnect").disabled = busy;
  $("profiles").disabled = busy;
  $("addAccount").disabled = busy;
  $("file").disabled = busy;
}
async function refresh() {
  const s = await api.session();
  sharing = s.sharing;
  $("profiles").replaceChildren();
  for (const p of await api.profiles()) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = `${p.identity?.email || p.label} (${p.label})`;
    o.selected = p.id === s.profileId;
    $("profiles").append(o);
  }
  $("connect").textContent =
    s.status === "connected" && !s.sharing
      ? "Enable ChatGPT plan usage"
      : s.status === "connected"
        ? "Reconnect ChatGPT"
        : "Continue with ChatGPT";
  $("account").textContent =
    (s.identity?.email || s.profileLabel || "Not connected") +
    " · " +
    (s.sharing
      ? "Using your ChatGPT plan"
      : s.status === "connected"
        ? "Plan permission required"
        : s.status);
  $("disconnect").hidden = s.status !== "connected";
  $("model").replaceChildren();
  if (sharing) {
    for (const m of await api.models()) {
      const o = document.createElement("option");
      o.value = m.slug;
      o.textContent = m.displayName;
      $("model").append(o);
    }
  }
  controls();
}
function render(e) {
  $("report").hidden = false;
  $("reportTitle").textContent = e.title;
  $("reportMeta").textContent =
    `${e.audience} · ${e.model} · ${new Date(e.date).toLocaleString()}`;
  const r = e.report;
  $("score").textContent = `Comprehension: ${r.score}/100`;
  $("takeaway").textContent = r.takeaway;
  $("followed").textContent = r.followed;
  $("lost").textContent =
    r.lost_section === null
      ? "The reader reported following every section."
      : `Section ${r.lost_section} of ${r.sections}: ${r.lost_name}. ${r.lost_at}`;
  $("missing").replaceChildren(
    ...r.missing.map((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      return li;
    }),
  );
}
async function library() {
  const rows = await api.library();
  $("library").replaceChildren();
  if (!rows.length)
    $("library").textContent = "Your first assessment will appear here.";
  for (const e of rows) {
    const c = document.createElement("div");
    c.className = "card";
    const h = document.createElement("h3");
    h.textContent = e.title;
    const p = document.createElement("p");
    p.textContent = `${e.report.score}/100 · ${new Date(e.date).toLocaleDateString()}`;
    const b = document.createElement("button");
    b.textContent = "Open report";
    b.onclick = () => render(e);
    c.append(h, p, b);
    $("library").append(c);
  }
}
async function connect(newProfile = false) {
  busy = true;
  controls();
  $("cancelLogin").hidden = false;
  status("Complete sign-in and plan permission in your browser.");
  try {
    await api.signIn({
      newProfile,
      reconsent:
        !newProfile && (await api.session()).status === "connected" && !sharing,
    });
    await refresh();
    status("Connection updated.");
  } catch (e) {
    await refresh().catch(() => {});
    status(e.message);
  } finally {
    busy = false;
    $("cancelLogin").hidden = true;
    controls();
  }
}
$("connect").onclick = () => connect();
$("addAccount").onclick = () => connect(true);
$("profiles").onchange = async () => {
  busy = true;
  controls();
  try {
    await api.selectProfile($("profiles").value);
    await refresh();
  } catch (e) {
    status(e.message);
  } finally {
    busy = false;
    controls();
  }
};
$("cancelLogin").onclick = () =>
  api.cancelSignIn().catch((e) => status(e.message));
$("disconnect").onclick = async () => {
  try {
    await api.disconnect();
  } catch (e) {
    status(e.message);
  } finally {
    await refresh().catch((e) => status(e.message));
  }
};
$("usage").onclick = () => api.usage().catch((e) => status(e.message));
$("model").onchange = controls;
$("paper").oninput = () => {
  $("length").textContent =
    `${$("paper").value.length.toLocaleString()} characters. The first 60,000 will be assessed.`;
};
$("file").onchange = async () => {
  const f = $("file").files[0];
  if (!f) return;
  if (f.size > 25 * 1024 * 1024) {
    status("Choose a file smaller than 25 MB.");
    return;
  }
  busy = true;
  controls();
  status("Reading file…");
  try {
    let text;
    if (f.name.toLowerCase().endsWith(".pdf")) {
      const task = getDocument({
        data: new Uint8Array(await f.arrayBuffer()),
        isEvalSupported: false,
        cMapUrl: new URL("./cmaps/", location.href).href,
        cMapPacked: true,
        standardFontDataUrl: new URL("./standard_fonts/", location.href).href,
        wasmUrl: new URL("./wasm/", location.href).href,
      });
      const pdf = await task.promise;
      try {
        const parts = [];
        let length = 0;
        for (let i = 1; i <= pdf.numPages && length < 60000; i++) {
          const p = await pdf.getPage(i);
          const t = (await p.getTextContent()).items
            .map((x) => x.str || "")
            .join(" ");
          parts.push(t);
          length += t.length;
        }
        text = parts.join("\n\n");
      } finally {
        await task.destroy();
      }
    } else {
      text = await f.text();
    }
    if (text.trim().length < 500)
      throw new Error(
        "Too little text was found. For a scanned PDF, run text recognition or paste the paper text.",
      );
    $("paper").value = text.slice(0, 2000000);
    $("paper").oninput();
    if (!$("title").value) $("title").value = f.name.replace(/\.[^.]+$/, "");
    status("Paper loaded.");
  } catch (e) {
    status(e.message);
  } finally {
    busy = false;
    controls();
  }
};
$("run").onclick = async () => {
  busy = true;
  controls();
  $("cancel").hidden = false;
  status("The reader is assessing your paper…");
  try {
    const entry = await api.analyse({
      title: $("title").value,
      text: $("paper").value,
      model: $("model").value,
    });
    render(entry);
    await library();
    status("Assessment saved to your library.");
  } catch (e) {
    status(e.message);
  } finally {
    busy = false;
    $("cancel").hidden = true;
    controls();
  }
};
$("cancel").onclick = () => api.cancel().catch((e) => status(e.message));
Promise.all([refresh(), library()]).catch((e) => status(e.message));
