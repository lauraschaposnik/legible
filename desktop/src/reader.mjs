export const MAX_PAPER = 60000;
export function prepareRequest(body) {
  if (!body || typeof body.text !== "string" || body.text.trim().length < 500)
    throw new Error("Add at least 500 characters of paper text.");
  if (body.text.length > 2000000) throw new Error("Paper text is too large.");
  if (typeof body.model !== "string" || !body.model.trim())
    throw new Error("Choose an available model.");
  return {
    text: body.text.trim().slice(0, MAX_PAPER),
    title:
      typeof body.title === "string"
        ? body.title.trim().slice(0, 300)
        : "Untitled paper",
    model: body.model,
  };
}
export function parseReport(text) {
  let r;
  try {
    r = JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/, "")
        .replace(/\s*```$/, ""),
    );
  } catch {
    throw new Error(
      "The reader returned invalid JSON. This reader’s response could not be used.",
    );
  }
  const fail = () => {
    throw new Error(
      "The reader returned an incomplete or invalid report. This reader’s response could not be used.",
    );
  };
  if (!r || Array.isArray(r) || typeof r !== "object") fail();
  if (
    !Number.isFinite(r.score) ||
    r.score < 0 ||
    r.score > 100 ||
    !Number.isInteger(r.sections) ||
    r.sections < 1
  )
    fail();
  if (
    r.lost_section !== null &&
    (!Number.isInteger(r.lost_section) ||
      r.lost_section < 1 ||
      r.lost_section > r.sections)
  )
    fail();
  for (const k of ["takeaway", "followed", "lost_name", "lost_at"])
    if (typeof r[k] !== "string" || r[k].length > 20000) fail();
  if (
    !r.takeaway.trim() ||
    !Array.isArray(r.missing) ||
    r.missing.length > 8 ||
    r.missing.some((x) => typeof x !== "string" || x.length > 2000) ||
    !Number.isFinite(r.minutes) ||
    r.minutes < 0
  )
    fail();
  return Object.fromEntries(
    [
      "score",
      "takeaway",
      "followed",
      "sections",
      "lost_section",
      "lost_name",
      "lost_at",
      "missing",
      "minutes",
    ].map((k) => [k, r[k]]),
  );
}
