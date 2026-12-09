// Legible free-tier server: runs ONLY the three blind readers on the owner's key,
// with fixed prompts, a fixed model and daily caps, and keeps the public counter.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-haiku-5-5";
const MAX_CHARS = 60000;
const AUD = {
  student: "a student in the same broad discipline as this paper, somewhere between a final-year undergraduate and a first-year PhD student. You have the discipline's core courses and some graduate material, and have read a handful of research papers, none in this exact subfield.",
  faculty: "an assistant professor who works in an adjacent subfield of the same discipline. You are fluent in the discipline's general methods but do not follow this specific literature.",
  expert: "a senior researcher who works in exactly this paper's research area and knows its literature, notation and standard results well.",
};
const KEYS = Object.keys(AUD);
const RDR = (p, t) => `You are ${p} You are reading this paper cold, with no help, and must be honest about what you did not follow. Do not pretend to understand more than someone at your stage would.
First note how the paper is divided into top-level sections, using its own numbering and headings (if unnumbered, count them in order).
Return only JSON: {"score": 0-100 (how much of the paper you genuinely understood), "takeaway": string (the main result in one sentence, in your own words, as you understood it), "followed": string (what you could follow), "sections": integer (total number of top-level sections), "lost_section": integer (number of the section where you first lost the thread; 0 if you never did), "lost_name": string (that section's heading), "lost_at": string (what in that section lost you, and why; empty if nowhere), "missing": [up to 8 concepts, methods or notations you lacked the background for], "minutes": number (time you'd need to read it properly)}
PAPER:\n${t}`;
const STR = { type: "string" }, INT = { type: "integer" };
const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: { score: INT, takeaway: STR, followed: STR, sections: INT, lost_section: INT, lost_name: STR, lost_at: STR,
    missing: { type: "array", items: STR }, minutes: { type: "number" } },
  required: ["score", "takeaway", "followed", "sections", "lost_section", "lost_name", "lost_at", "missing", "minutes"],
};

const today = () => new Date().toISOString().slice(0, 10);
const json = (body, status, cors) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

async function bump(env, key, by = 1) {
  const n = (Number(await env.LEGIBLE.get(key)) || 0) + by;
  await env.LEGIBLE.put(key, String(n), { expirationTtl: 60 * 60 * 48 });
  return n;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("origin") || "";
    const allowed = String(env.ALLOWED_ORIGIN || "").split(",").map(x => x.trim()).includes(origin) || origin.startsWith("http://localhost");
    const cors = allowed ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" } : {};
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url), ip = req.headers.get("cf-connecting-ip") || "unknown";

    if (url.pathname === "/stats" && req.method === "GET") {
      return json(JSON.parse((await env.LEGIBLE.get("stats")) || "{}"), 200, cors);
    }
    if (!allowed) return json({ error: "Not allowed from this site." }, 403, cors);

    if (url.pathname === "/read" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400, cors); }
      const persona = AUD[body?.audience];
      const text = String(body?.text || "").slice(0, MAX_CHARS);
      if (!persona || text.length < 500) return json({ error: "Bad request." }, 400, cors);
      // Caps count reader calls: three per paper.
      const day = today(), perIp = Number(env.PER_IP_DAILY || 5) * 3, all = Number(env.DAILY_PAPER_CAP || 300) * 3;
      if ((Number(await env.LEGIBLE.get(`all:${day}`)) || 0) >= all)
        return json({ error: "Today's free readings are used up. Add your own API key, or try again tomorrow." }, 429, cors);
      if ((Number(await env.LEGIBLE.get(`ip:${day}:${ip}`)) || 0) >= perIp)
        return json({ error: "You've used today's free readings. Add your own API key, or try again tomorrow." }, 429, cors);
      await bump(env, `all:${day}`); await bump(env, `ip:${day}:${ip}`);
      try {
        const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
        const msg = await client.messages.create({
          model: MODEL, max_tokens: 8000,
          messages: [{ role: "user", content: RDR(persona, text) }],
          output_config: { format: { type: "json_schema", schema: SCHEMA } },
        });
        if (msg.stop_reason === "refusal") return json({ error: "The reader declined this text." }, 422, cors);
        const out = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
        return json(JSON.parse(out), 200, cors);
      } catch (e) {
        return json({ error: "The free reader is unavailable right now." }, 502, cors);
      }
    }

    if (url.pathname === "/count" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400, cors); }
      const scores = Array.isArray(body?.scores) ? body.scores.map(Number) : [];
      if (scores.length !== KEYS.length || scores.some(s => !Number.isFinite(s) || s < 0 || s > 100)) return json({ error: "Bad request." }, 400, cors);
      if ((await bump(env, `cnt:${today()}:${ip}`)) > 20) return json({ error: "Too many." }, 429, cors);
      const st = JSON.parse((await env.LEGIBLE.get("stats")) || "{}");
      st.papers = (st.papers || 0) + 1;
      if (body.first === true) st.people = (st.people || 0) + 1;
      KEYS.forEach((k, i) => { const b = Math.min(9, Math.floor(scores[i] / 10)); st[`${k}-b${b}`] = (st[`${k}-b${b}`] || 0) + 1; });
      await env.LEGIBLE.put("stats", JSON.stringify(st));
      return json(st, 200, cors);
    }
    return json({ error: "Not found." }, 404, cors);
  },
};
