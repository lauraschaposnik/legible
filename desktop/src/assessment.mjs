import { randomUUID } from "node:crypto";
import {
  AUD,
  RDR,
  EDT,
  REV,
  coursePrompt,
  lessonPrompt,
  boundary,
} from "./prompts.mjs";
import { prepareRequest } from "./reader.mjs";
import { parseAgent, parsePlan, parseLesson } from "./reports.mjs";
const roles = [...AUD.map((a) => a.k), "editor", "reviewer"];
export function createAssessmentService({
  connection,
  library,
  notify = () => {},
}) {
  let active;
  const emit = (e) => notify(e);
  async function withJob(body, work) {
    if (active)
      throw new Error(
        "Another panel or course is running. Wait for it to finish or cancel it.",
      );
    if (
      !body ||
      typeof body.quickModel !== "string" ||
      typeof body.standardModel !== "string"
    )
      throw new Error(
        "Choose available models for the readers and standard roles.",
      );
    const controller = new AbortController();
    active = controller;
    emit({ kind: "busy", busy: true });
    try {
      if (!(await connection.getSession()).sharing)
        throw new Error("Connect ChatGPT and approve use of your plan first.");
      const models = await connection.listModels({ signal: controller.signal });
      if (
        [body.quickModel, body.standardModel].some(
          (slug) => !models.some((m) => m.slug === slug),
        )
      )
        throw new Error(
          "A selected model is no longer available. Refresh the model list.",
        );
      controller.signal.throwIfAborted();
      return await work(controller.signal);
    } catch (e) {
      if (controller.signal.aborted) throw new Error("Cancelled.");
      throw e;
    } finally {
      active = undefined;
      emit({ kind: "busy", busy: false });
    }
  }
  async function call(prompt, model, signal, onText) {
    const result = await connection.streamResponse({
      model,
      input: prompt,
      instructions: boundary,
      signal,
      onText,
    });
    signal.throwIfAborted();
    return result.text;
  }
  return {
    get busy() {
      return !!active;
    },
    cancel() {
      active?.abort();
    },
    analyse(body) {
      const request = prepareRequest({ ...body, model: body?.quickModel });
      return withJob(body, async (signal) => {
        const errors = {};
        const prompts = [
          ...AUD.map((a) => RDR(a, request.text)),
          EDT(request.text),
          REV(request.text),
        ];
        const results = await Promise.all(
          roles.map(async (role, index) => {
            emit({ kind: "panel", index, state: "run" });
            try {
              const report = parseAgent(
                role,
                await call(
                  prompts[index],
                  index < 3 ? body.quickModel : body.standardModel,
                  signal,
                ),
              );
              emit({ kind: "panel", index, state: "done", report });
              return report;
            } catch (e) {
              errors[role] = e.message;
              emit({ kind: "panel", index, state: "err", error: e.message });
              return null;
            }
          }),
        );
        signal.throwIfAborted();
        if (results.every((r) => !r))
          throw new Error("No agent answered. " + Object.values(errors)[0]);
        const [student, faculty, expert, ed, rev] = results;
        const entry = {
          version: 2,
          id: randomUUID(),
          date: new Date().toISOString(),
          savedAt: Date.now(),
          title: request.title || rev?.title || "Untitled paper",
          readers: [student || {}, faculty || {}, expert || {}],
          ed: ed || {},
          rev: rev || {},
          errors,
          excerpt: request.text.slice(0, 14000),
          pub: body.pub === true,
          models: { readers: body.quickModel, standard: body.standardModel },
          characters: request.text.length,
        };
        await library.save(entry);
        emit({ kind: "library" });
        return entry;
      });
    },
    lecture(body) {
      return withJob(body, async (signal) => {
        const c = await library.get(body.id),
          a = AUD.find((a) => a.k === body.audience);
        if (!c || !a)
          throw new Error("Choose a saved paper and a valid audience.");
        if (!c.excerpt)
          throw new Error(
            "This earlier report has no paper excerpt. Analyse the paper again to prepare lectures.",
          );
        const tell = (e) =>
          emit({ kind: "lecture", id: c.id, audience: a.k, ...e });
        const old = c.primers?.[a.k];
        const lessons =
          body.retry === true &&
          Array.isArray(old) &&
          old.length &&
          old.some((l) => !l.text)
            ? structuredClone(old)
            : (tell({ state: "planning" }),
              parsePlan(
                await call(coursePrompt(c, a), body.quickModel, signal),
              ));
        signal.throwIfAborted();
        async function save() {
          const snapshot = structuredClone(lessons);
          await library.update(c.id, (latest) => ({
            ...latest,
            primers: { ...latest.primers, [a.k]: snapshot },
          }));
          emit({ kind: "library" });
        }
        await save();
        tell({ state: "plan", lessons });
        const outcomes = await Promise.allSettled(
          lessons.map(async (l, index) => {
            if (l.text) return;
            delete l.error;
            try {
              const text = await call(
                lessonPrompt(c, a, l),
                body.standardModel,
                signal,
                (text) => tell({ state: "text", index, text }),
              );
              l.text = parseLesson(text);
              tell({ state: "done", index, text: l.text });
            } catch (e) {
              l.error = signal.aborted
                ? "Cancelled. Prepare again to finish this lesson."
                : e.message;
              tell({ state: "err", index, error: l.error });
            }
            await save();
          }),
        );
        const failedSave = outcomes.find((o) => o.status === "rejected");
        if (failedSave) throw failedSave.reason;
        signal.throwIfAborted();
        return { lessons, partial: lessons.some((l) => !l.text) };
      });
    },
  };
}
