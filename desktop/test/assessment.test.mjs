import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createLibrary } from "../src/library.mjs";
import { createAssessmentService } from "../src/assessment.mjs";
import { parseAgent, parsePlan, parseLesson } from "../src/reports.mjs";
import { AUD, RDR, EDT, REV } from "../src/prompts.mjs";
import {
  reader,
  editor,
  reviewer,
  topics,
  lesson,
  paper,
  responseFor,
} from "./fixtures.mjs";
const request = {
  text: paper,
  title: "User title",
  quickModel: "quick",
  standardModel: "standard",
  pub: true,
};
async function fixture(t, override) {
  const dir = await mkdtemp(join(tmpdir(), "legible-panel-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const library = createLibrary(dir),
    events = [],
    calls = [];
  const connection = {
    getSession: async () => ({ sharing: true }),
    listModels: async () => [{ slug: "quick" }, { slug: "standard" }],
    streamResponse: async (options) => {
      calls.push(options);
      return {
        text: override ? await override(options) : responseFor(options.input),
      };
    },
  };
  return {
    dir,
    library,
    connection,
    calls,
    events,
    service: createAssessmentService({
      connection,
      library,
      notify: (e) => events.push(e),
    }),
  };
}
test("all five blind roles use original prompts, separate models and persist a complete report", async (t) => {
  const f = await fixture(t);
  const c = await f.service.analyse(request);
  // Each reader reads three times, as separate calls.
  assert.equal(f.calls.length, 11);
  assert.deepEqual(
    f.calls.map((c) => c.input),
    [...AUD.flatMap((a) => Array(3).fill(RDR(a, paper))), EDT(paper), REV(paper)],
  );
  assert.deepEqual(
    f.calls.map((c) => c.model),
    [...Array(9).fill("quick"), "standard", "standard"],
  );
  assert.deepEqual(c.readers[0].runs, [72, 72, 72]);
  assert.deepEqual(
    c.readers.map((r) => r.score),
    [72, 83, 92],
  );
  assert.equal(c.ed.readability, 84);
  assert.equal(c.rev.science_score, 76);
  assert.equal(c.title, "User title");
  assert.equal(f.events.filter((e) => e.state === "done").length, 5);
  assert.equal((await createLibrary(f.dir).list())[0].id, c.id);
});
test("partial failures are saved as unavailable, never fabricated zero scores; all-failed runs save nothing", async (t) => {
  const f = await fixture(t, async (o) =>
    o.input.startsWith("You are a senior") ? "invalid" : responseFor(o.input),
  );
  const c = await f.service.analyse(request);
  assert.deepEqual(c.readers[2], {});
  assert.ok(c.errors.expert);
  assert.equal(c.ed.readability, 84);
  f.connection.streamResponse = async () => {
    throw new Error("Allowance exhausted");
  };
  await assert.rejects(f.service.analyse(request), /No agent answered/);
  assert.equal((await f.library.list()).length, 1);
});
test("lectures use audience gaps, stream, save completed topics and retry only unfinished topics", async (t) => {
  let fail = true;
  const f = await fixture(t, async (o) => {
    if (o.input.startsWith("You are a gifted")) {
      o.onText?.("A lecture is streaming");
      if (fail && o.input.includes('"Fourier series"'))
        throw new Error("Try later");
    }
    return responseFor(o.input);
  });
  const c = await f.service.analyse(request);
  const result = await f.service.lecture({
    ...request,
    id: c.id,
    audience: "faculty",
  });
  assert.equal(result.partial, true);
  let saved = (await createLibrary(f.dir).get(c.id)).primers.faculty;
  assert.equal(saved.filter((l) => l.text).length, 2);
  assert.ok(saved[1].error);
  const planner = f.calls.find((o) => o.input.startsWith("You plan"));
  assert.ok(planner.input.includes("assistant professor"));
  assert.ok(planner.input.includes(reader.lost_at));
  assert.ok(planner.input.includes(editor.jargon[0]));
  assert.ok(f.events.some((e) => e.state === "text"));
  fail = false;
  const count = f.calls.length;
  assert.equal(
    (
      await f.service.lecture({
        ...request,
        id: c.id,
        audience: "faculty",
        retry: true,
      })
    ).partial,
    false,
  );
  assert.equal(f.calls.length - count, 1);
  saved = (await createLibrary(f.dir).get(c.id)).primers.faculty;
  assert.ok(saved.every((l) => l.text));
});
test("cancel aborts every panel request and prevents saving; busy and model validation enforce boundaries", async (t) => {
  const f = await fixture(
    t,
    (o) =>
      new Promise((resolve, reject) =>
        o.signal.addEventListener("abort", () => reject(new Error("aborted")), {
          once: true,
        }),
      ),
  );
  const task = f.service.analyse(request);
  while (f.calls.length < 11) await new Promise((r) => setTimeout(r, 1));
  await assert.rejects(f.service.analyse(request), /already|Another/);
  f.service.cancel();
  await assert.rejects(task, /Cancelled/);
  assert.equal((await f.library.list()).length, 0);
  await assert.rejects(
    f.service.analyse({ ...request, quickModel: "missing" }),
    /no longer available/,
  );
  assert.equal(f.calls.length, 11);
});
test("cancelling lectures retains complete lessons and makes unfinished topics retryable", async (t) => {
  const f = await fixture(t);
  const c = await f.service.analyse(request);
  let pending = 0;
  f.connection.streamResponse = async (o) => {
    if (
      !o.input.startsWith("You are a gifted") ||
      o.input.includes('"Conservation laws"')
    )
      return { text: responseFor(o.input) };
    pending++;
    return new Promise((resolve, reject) =>
      o.signal.addEventListener("abort", () => reject(new Error("abort")), {
        once: true,
      }),
    );
  };
  const task = f.service.lecture({ ...request, id: c.id, audience: "student" });
  while (
    pending < 2 ||
    !(await f.library.get(c.id)).primers?.student?.[0]?.text
  )
    await new Promise((r) => setTimeout(r, 1));
  f.service.cancel();
  await assert.rejects(task, /Cancelled/);
  const saved = (await f.library.get(c.id)).primers.student;
  assert.ok(saved[0].text);
  assert.equal(saved[1].text, "");
  assert.ok(saved[1].error);
});
test("strict editor/reviewer/course schemas reject malformed results and strip unrequested properties", () => {
  assert.deepEqual(
    parseAgent("editor", JSON.stringify({ ...editor, extra: "ignored" })),
    editor,
  );
  for (const obj of [
    { ...editor, elegance: 11 },
    { ...editor, jargon: "bad" },
    { ...editor, issues: [{}] },
  ])
    assert.throws(() => parseAgent("editor", JSON.stringify(obj)));
  assert.throws(() =>
    parseAgent("reviewer", JSON.stringify({ ...reviewer, verdict: "maybe" })),
  );
  assert.throws(() =>
    parsePlan(JSON.stringify({ topics: topics.slice(0, 2) })),
  );
  assert.throws(() => parseLesson("short"));
  assert.equal(parseLesson(lesson), lesson.trim());
});
test("concurrent library writes, lecture updates and deletes are atomic; legacy reports stay intact", async (t) => {
  const f = await fixture(t);
  await Promise.all(
    Array.from({ length: 12 }, (_, i) => f.library.save({ id: String(i) })),
  );
  assert.equal((await f.library.list()).length, 12);
  await Promise.all(
    ["student", "faculty", "expert"].map((k) =>
      f.library.update("0", (c) => ({
        ...c,
        primers: { ...c.primers, [k]: [{ text: k }] },
      })),
    ),
  );
  assert.equal(Object.keys((await f.library.get("0")).primers).length, 3);
  await f.library.remove("0");
  await assert.rejects(
    f.library.update("0", (c) => c),
    /no longer/,
  );
  const old = [
    {
      id: "legacy",
      title: "Older report",
      date: "2026-12-10",
      report: reader,
      audience: "Student",
      model: "m",
    },
  ];
  await writeFile(join(f.dir, "library.json"), JSON.stringify(old));
  assert.equal((await f.library.get("legacy")).readers[0].score, 72);
  assert.deepEqual(
    JSON.parse(await readFile(join(f.dir, "library.json"), "utf8")),
    old,
  );
});

test("all role briefs remain verbatim copies of the canonical Claude artifact", async () => {
  const { runInNewContext } = await import("node:vm");
  const artifact = await readFile(
    new URL("../../artifact/index.html", import.meta.url),
    "utf8",
  );
  const audienceSource = artifact.slice(
    artifact.indexOf("const AUD ="),
    artifact.indexOf("const $ ="),
  );
  const briefsSource = artifact.slice(
    artifact.indexOf("const REV ="),
    artifact.indexOf("const stageCall"),
  );
  const original = runInNewContext(
    audienceSource + briefsSource + ";({AUD,RDR,EDT,REV})",
  );
  for (let i = 0; i < AUD.length; i++)
    assert.equal(RDR(AUD[i], paper), original.RDR(original.AUD[i], paper));
  assert.equal(EDT(paper), original.EDT(paper));
  assert.equal(REV(paper), original.REV(paper));
});

test("readers keep the median of three readings, and an out-of-order pair reads again blind", async (t) => {
  let faculty = 0;
  const f = await fixture(t, async (o) => {
    const text = responseFor(o.input);
    if (o.input === RDR(AUD[1], paper)) {
      faculty++;
      const r = JSON.parse(text);
      // Three low readings put faculty below the student; the fourth (the re-read) is in order.
      return JSON.stringify(
        faculty <= 3
          ? { ...r, score: 40 + faculty, lost_section: 1 }
          : { ...r, score: 85, lost_section: 2 },
      );
    }
    return text;
  });
  const c = await f.service.analyse(request);
  assert.equal(faculty, 4);
  assert.equal(c.readers[1].score, 85);
  assert.deepEqual(c.readers[1].runs, [41, 42, 43, 85]);
  assert.equal(c.readers[1].reread, true);
  assert.equal(c.readers[0].reread, true);
});
test("an inversion that survives the re-read is kept and marked", async (t) => {
  const f = await fixture(t, async (o) => {
    const text = responseFor(o.input);
    if (o.input === RDR(AUD[1], paper))
      return JSON.stringify({ ...JSON.parse(text), score: 30, lost_section: 1 });
    return text;
  });
  const { ladderBad } = await import("../src/assessment.mjs");
  const c = await f.service.analyse(request);
  assert.equal(c.readers[1].score, 30);
  assert.deepEqual(c.readers[1].runs, [30, 30, 30]);
  assert.equal(c.readers[1].reread, true);
  assert.equal(ladderBad(c.readers), true);
});
