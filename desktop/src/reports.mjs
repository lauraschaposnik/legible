import { parseReport } from "./reader.mjs";
const fail = () => {
  throw new Error("The agent returned an incomplete or invalid response.");
};
const obj = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail();
  return v;
};
const str = (v, max = 20000) => {
  if (typeof v !== "string" || v.length > max) fail();
  return v;
};
const score = (v, max = 100) => {
  if (!Number.isFinite(v) || v < 0 || v > max) fail();
  return v;
};
const list = (v, max, item = str) => {
  if (!Array.isArray(v) || v.length > max) fail();
  return v.map((x) => item(x));
};
function json(text) {
  try {
    return obj(
      JSON.parse(
        text
          .trim()
          .replace(/^```(?:json)?\s*/, "")
          .replace(/\s*```$/, ""),
      ),
    );
  } catch {
    fail();
  }
}
export function parseAgent(role, text) {
  if (["student", "faculty", "expert"].includes(role)) return parseReport(text);
  const r = json(text),
    out = {};
  if (role === "editor") {
    out.readability = score(r.readability);
    for (const k of [
      "elegance",
      "human",
      "structure",
      "clarity",
      "definitions",
    ])
      out[k] = score(r[k], 10);
    for (const k of ["summary", "best", "worst"]) out[k] = str(r[k]);
    out.issues = list(r.issues, 5, (x) => {
      obj(x);
      return { where: str(x.where), problem: str(x.problem), fix: str(x.fix) };
    });
    out.jargon = list(r.jargon, 10);
  } else if (role === "reviewer") {
    for (const k of ["title", "field", "subfield", "summary"])
      out[k] = str(r[k]);
    for (const k of ["soundness", "evidence", "novelty"])
      out[k] = score(r[k], 10);
    out.science_score = score(r.science_score);
    if (
      !["accept", "minor revision", "major revision", "reject"].includes(
        r.verdict,
      )
    )
      fail();
    out.verdict = r.verdict;
    out.strengths = list(r.strengths, 3);
    out.concerns = list(r.concerns, 3);
  } else throw new Error("Unknown agent role.");
  if (!out.summary.trim()) fail();
  return out;
}
export function parsePlan(text) {
  const topics = list(json(text).topics, 5, (x) => {
    obj(x);
    return { title: str(x.title, 500), why: str(x.why, 3000), text: "" };
  });
  if (topics.length < 3 || topics.some((x) => !x.title.trim() || !x.why.trim()))
    fail();
  return topics;
}
export function parseLesson(text) {
  str(text, 30000);
  if (text.trim().length < 200)
    throw new Error("The lecturer returned an empty or incomplete lesson.");
  return text.trim();
}
