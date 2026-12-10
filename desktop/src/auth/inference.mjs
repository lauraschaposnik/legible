import { RESOURCE, jsonRequest, problem, serviceError } from "./protocol.mjs";
export async function availableModels(token, signal, fetcher = fetch) {
  const d = await jsonRequest(fetcher, RESOURCE + "/models", {
    headers: { authorization: "Bearer " + token },
    signal,
  });
  if (!Array.isArray(d.models)) throw problem("The model list is unavailable.");
  return d.models
    .filter(
      (m) =>
        m.visibility === "list" &&
        typeof m.slug === "string" &&
        typeof m.display_name === "string",
    )
    .map((m) => ({ slug: m.slug, displayName: m.display_name }));
}
export async function infer(
  token,
  { model, input, instructions, signal, onText },
  fetcher = fetch,
) {
  const deadline = AbortSignal.any([
    ...(signal ? [signal] : []),
    AbortSignal.timeout(180000),
  ]);
  let r;
  try {
    r = await fetcher(RESOURCE + "/responses", {
      method: "POST",
      redirect: "error",
      signal: deadline,
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify({
        model,
        input: [{ role: "user", content: input }],
        instructions,
        store: false,
        stream: true,
      }),
    });
  } catch {
    throw problem("The model request was cancelled or could not connect.");
  }
  if (!r.ok) {
    let body;
    try {
      body = await r.json();
    } catch {}
    throw serviceError(r.status, body);
  }
  if (!r.body) throw problem("The response stream was empty.");
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let buffer = "",
    text = "",
    completed = false,
    total = 0;
  function event(block) {
    const lines = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""));
    if (!lines.length) return;
    let e;
    try {
      e = JSON.parse(lines.join("\n"));
    } catch {
      throw problem("The response stream was malformed.");
    }
    if (e.type === "response.output_text.delta") {
      if (typeof e.delta !== "string") throw problem("Invalid response text.");
      text += e.delta;
      onText?.(text);
    }
    if (e.type === "response.completed") completed = true;
    if (e.type === "response.failed" || e.type === "error")
      throw serviceError(r.status, e.response ?? e);
    if (e.type === "response.incomplete")
      throw problem("The model stopped before completing the assessment.");
  }
  try {
    while (!completed) {
      deadline.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.length;
      if (total > 8000000) throw problem("The model response was too large.");
      buffer += decoder.decode(chunk.value, { stream: true });
      let m;
      while ((m = /\r?\n\r?\n/.exec(buffer))) {
        event(buffer.slice(0, m.index));
        buffer = buffer.slice(m.index + m[0].length);
        if (completed) break;
      }
    }
    deadline.throwIfAborted();
    if (!completed)
      throw problem("The stream ended before the assessment completed.");
    return { text };
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
