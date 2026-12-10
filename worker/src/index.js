// Legible server: runs every agent (readers, editor, reviewer, course planner, lecturers)
// on the site owner's key, with fixed prompts and models and a daily budget, and keeps the
// public counter of how many times Analyse was pressed. It stores no paper text.
import Anthropic from "@anthropic-ai/sdk";

const QUICK = "claude-haiku-5-5", DEEP = "claude-opus-5-5";
const MAX_CHARS = 60000;
// Rough cost of each call in US cents, used only for the daily caps.
const COST = { reader: 1, editor: 15, reviewer: 15, plan: 1, lecture: 5 };

const AUD = {
  student: "a student in the same broad discipline as this paper, somewhere between a final-year undergraduate and a first-year PhD student. You have the discipline's core courses and some graduate material, and have read a handful of research papers, none in this exact subfield. You do not know this subfield's results, techniques or notation unless the paper explains them.",
  faculty: "an assistant professor in the same discipline as this paper, working in a neighbouring subfield. You know everything a strong PhD student in the discipline knows, and more: the whole graduate curriculum, fluency in the discipline's general methods, and experience refereeing papers. You know this paper's subfield only from talks and survey articles, and do not follow its literature closely.",
  expert: "a senior researcher who works in exactly this paper's research area. You know everything an assistant professor in the discipline knows, and in addition this subfield's literature, techniques, notation and standard results.",
};

const RDR = (p, t) => `You are ${p} You are reading this paper cold, with no help, and must be honest about what you did not follow. Do not pretend to understand more than someone at your stage would.
First note how the paper is divided into top-level sections, using its own numbering and headings (if unnumbered, count them in order).
Return only JSON: {"score": 0-100 (how much of the paper you genuinely understood, on this scale, which is the same for every reader: 90-100 you could explain the main result and how it is obtained; 70-89 you followed the main line but not every step; 40-69 you followed the setting and the claims but not the argument; below 40 you lost the thread early), "takeaway": string (the main result in one sentence, in your own words, as you understood it), "followed": string (what you could follow), "sections": integer (total number of top-level sections), "lost_section": integer (number of the section where you first lost the thread; 0 if you never did), "lost_name": string (that section's heading), "lost_at": string (what in that section lost you, and why; empty if nowhere), "missing": [up to 8 concepts, methods or notations you lacked the background for], "minutes": number (time you'd need to read it properly)}
PAPER:\n${t}`;
const REV = t => `You are a rigorous senior peer reviewer for a top journal in this paper's field. Judge the SCIENCE only, not the writing.
Return only JSON: {"title": string (the paper's title), "field": string (broad discipline), "subfield": string, "summary": string (two sentences: what the paper claims and how), "soundness": 0-10, "evidence": 0-10, "novelty": 0-10, "science_score": 0-100, "verdict": "accept"|"minor revision"|"major revision"|"reject", "strengths": [3 short strings], "concerns": [3 short strings]}
PAPER:\n${t}`;
const EDT = t => `You are the handling editor of a distinguished journal, the kind that prizes beautiful exposition. The paper below has been submitted. Judge how WELL WRITTEN it is, not whether the science is right.
Hold it to the standard Erdos meant by proofs "from The Book": does the paper find the most natural, economical route to its ideas, so that the argument feels inevitable once seen? And is it written humanly: does it motivate before formalising, give intuition and examples, say why each step is there, and sound like a person explaining an idea to another person rather than a list of results? Also weigh structure and signposting, sentence clarity, and whether terms and notation are defined before use. Check the craft of the exposition as a careful senior author would: Does the introduction open on the object itself rather than on a question or a general statement about the field, state the aim, and walk through the paper section by section? Does every section that has subsections open with a paragraph saying what it does, with no two headings back to back? Is every symbol defined before use, are displayed equations punctuated as part of the sentence, and is every figure referred to in the text? Are claims at the right strength (shown, observed, expected or open), without overselling, and is work taken from others credited by name? Are lists kept for conditions and cases while the exposition stays in paragraphs? Is a theorem followed by prose saying what it is for, and does a proof open by recalling what it needs and close on the statement reached? Are words such as "clearly", "obviously" and "easy" used where the step is not? Report the most important lapses among your issues, each located by section.
Return only JSON: {"readability": 0-100 (overall quality of the writing), "elegance": 0-10 (Book-like economy and inevitability of the argument), "human": 0-10 (motivation, intuition, a human voice), "structure": 0-10, "clarity": 0-10, "definitions": 0-10, "summary": string (three sentences: your judgement as editor), "best": string (the passage or idea that is most beautifully put, with its section, and why), "worst": string (the passage that most hides its idea, with its section, and why), "issues": [up to 8 {"where": string (section number and heading), "problem": string, "fix": string}], "jargon": [up to 10 undefined or heavy terms]}
PAPER:\n${t}`;
const PLAN = (p, b) => `You plan a short prerequisite course for ${p}
They are about to read the paper below (field: ${b.field || "unknown"}; ${b.subfield || ""}). A blind reader at this stage reported:
- understood: ${b.followed || "n/a"}
- got lost at: ${b.lost_at || "n/a"}
- missing background: ${b.missing.join("; ") || "n/a"}
The editor flagged these heavy terms: ${b.jargon.join("; ")}
Choose 3 to 5 PREREQUISITE topics this reader must learn to understand the paper as written. They must be background knowledge (concepts, methods, notation, standard results) that the paper assumes, NOT the paper's own contribution or argument. Order them so each builds on the last.
Return JSON: {"topics":[{"title": string, "why": string (one sentence: where the paper relies on it)}]}
PAPER EXCERPT:\n${b.excerpt}`;
const LECT = (p, b) => `You are a gifted university lecturer. Write a self-contained mini-lecture on "${b.title}" for ${p}
Context: they will next read a paper in ${b.field || "this field"} (${b.subfield || ""}) titled "${b.paper_title}". It relies on this because: ${b.why}
Teach the background itself; do not summarise or explain the paper's own results. 300 to 450 words. Pitch it exactly at this reader: start from what they already know. Include one small worked example or intuition, define notation the paper is likely to use, and end with a line "Where you'll meet it:" (what to look for in the paper) and a line "To go further:" naming one standard textbook chapter or classic source (no URLs).
Use plain text with short paragraphs; use "- " for lists and **bold** for key terms. No preamble.`;

const S = (props) => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
const STR = { type: "string" }, INT = { type: "integer" }, NUMB = { type: "number" }, ARR = x => ({ type: "array", items: x });
const SCHEMA = {
  reader: S({ score: INT, takeaway: STR, followed: STR, sections: INT, lost_section: INT, lost_name: STR, lost_at: STR, missing: ARR(STR), minutes: NUMB }),
  reviewer: S({ title: STR, field: STR, subfield: STR, summary: STR, soundness: INT, evidence: INT, novelty: INT, science_score: INT,
    verdict: { type: "string", enum: ["accept", "minor revision", "major revision", "reject"] }, strengths: ARR(STR), concerns: ARR(STR) }),
  editor: S({ readability: INT, elegance: INT, human: INT, structure: INT, clarity: INT, definitions: INT, summary: STR, best: STR, worst: STR,
    issues: ARR(S({ where: STR, problem: STR, fix: STR })), jargon: ARR(STR) }),
  plan: S({ topics: ARR(S({ title: STR, why: STR })) }),
};

const today = () => new Date().toISOString().slice(0, 10);
const json = (body, status, cors) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });
const s = (x, n) => String(x ?? "").slice(0, n);
const list = (x, n, m) => (Array.isArray(x) ? x : []).slice(0, n).map(v => s(v, m));

async function bump(env, key, by = 1, ttl = 60 * 60 * 48) {
  const n = (Number(await env.LEGIBLE.get(key)) || 0) + by;
  await env.LEGIBLE.put(key, String(n), ttl ? { expirationTtl: ttl } : undefined);
  return n;
}

// Build the fixed prompt for a role from the request body; null if the request is malformed.
function build(b) {
  const role = b?.role, p = AUD[b?.audience];
  const text = s(b?.text, MAX_CHARS);
  if (role === "reader") return p && text.length >= 500 ? { model: QUICK, prompt: RDR(p, text), schema: SCHEMA.reader } : null;
  if (role === "editor") return text.length >= 500 ? { model: DEEP, prompt: EDT(text), schema: SCHEMA.editor } : null;
  if (role === "reviewer") return text.length >= 500 ? { model: DEEP, prompt: REV(text), schema: SCHEMA.reviewer } : null;
  if (role === "plan" && p) return { model: QUICK, schema: SCHEMA.plan, prompt: PLAN(p, {
    field: s(b.field, 200), subfield: s(b.subfield, 200), followed: s(b.followed, 1500), lost_at: s(b.lost_at, 1500),
    missing: list(b.missing, 8, 200), jargon: list(b.jargon, 10, 200), excerpt: s(b.excerpt, 9000) }) };
  if (role === "lecture" && p && b.title) return { model: DEEP, prompt: LECT(p, {
    title: s(b.title, 200), why: s(b.why, 600), field: s(b.field, 200), subfield: s(b.subfield, 200), paper_title: s(b.paper_title, 300) }) };
  return null;
}

async function call(env, { model, prompt, schema }) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const base = { model, max_tokens: 16000, messages: [{ role: "user", content: prompt }],
    ...(schema ? { output_config: { format: { type: "json_schema", schema } } } : {}) };
  let msg;
  if (model === DEEP) {
    try { msg = await client.beta.messages.create({ ...base, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }); }
    catch (e) { if (e?.status === 400) msg = await client.messages.create(base); else throw e; }
  } else msg = await client.messages.create(base);
  if (msg.stop_reason === "refusal") { const err = new Error("refusal"); err.refusal = true; throw err; }
  const out = msg.content.filter(x => x.type === "text").map(x => x.text).join("");
  return schema ? JSON.parse(out) : { text: out };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("origin") || "";
    const allowed = String(env.ALLOWED_ORIGIN || "").split(",").map(x => x.trim()).includes(origin) || origin.startsWith("http://localhost");
    const cors = allowed ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" } : {};
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url), ip = req.headers.get("cf-connecting-ip") || "unknown";

    if (url.pathname === "/stats" && req.method === "GET") {
      return json({ clicks: Number(await env.LEGIBLE.get("clicks")) || 0 }, 200, cors);
    }
    if (!allowed) return json({ error: "Not allowed from this site." }, 403, cors);

    // One press of Analyse. Nothing about the paper is sent or kept: just +1.
    if (url.pathname === "/count" && req.method === "POST") {
      if ((await bump(env, `cnt:${today()}:${ip}`)) > 30) return json({ error: "Too many." }, 429, cors);
      return json({ clicks: await bump(env, "clicks", 1, 0) }, 200, cors);
    }

    if (url.pathname === "/agent" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400, cors); }
      const job = build(body);
      if (!job) return json({ error: "Bad request." }, 400, cors);
      const cost = COST[body.role], day = today();
      if ((Number(await env.LEGIBLE.get(`all:${day}`)) || 0) + cost > Number(env.DAILY_BUDGET_CENTS || 1000))
        return json({ error: "Legible has reached today's limit. Please try again tomorrow." }, 429, cors);
      if ((Number(await env.LEGIBLE.get(`ip:${day}:${ip}`)) || 0) + cost > Number(env.PER_IP_DAILY_CENTS || 200))
        return json({ error: "You've reached today's limit for one visitor. Please try again tomorrow." }, 429, cors);
      await bump(env, `all:${day}`, cost); await bump(env, `ip:${day}:${ip}`, cost);
      try { return json(await call(env, job), 200, cors); }
      catch (e) {
        if (e.refusal) return json({ error: "The agent declined this text." }, 422, cors);
        return json({ error: "This agent is unavailable right now. Try again in a minute." }, 502, cors);
      }
    }
    return json({ error: "Not found." }, 404, cors);
  },
};
