import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
// Legacy student-only reports stay readable without rewriting the original file.
export function normalizeEntry(e) {
  if (!e.report || e.readers) return e;
  return {
    ...e,
    version: 1,
    savedAt: Date.parse(e.date) || 0,
    readers: [e.report, {}, {}],
    ed: {},
    rev: {},
    excerpt: "",
    errors: {
      faculty: "Not assessed in this earlier version.",
      expert: "Not assessed in this earlier version.",
      editor: "Not assessed in this earlier version.",
      reviewer: "Not assessed in this earlier version.",
    },
  };
}
export function createLibrary(dir) {
  const file = join(dir, "library.json");
  let queue = Promise.resolve();
  async function read() {
    try {
      const rows = JSON.parse(await readFile(file, "utf8"));
      if (!Array.isArray(rows)) throw new Error();
      return rows;
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw new Error(
        "The library could not be read. Its file has been preserved.",
      );
    }
  }
  function mutate(fn) {
    const task = queue.then(async () => {
      const rows = await read();
      const { next, value } = fn(rows);
      await mkdir(dir, { recursive: true });
      await writeFile(file + ".tmp", JSON.stringify(next, null, 2), {
        mode: 0o600,
      });
      await rename(file + ".tmp", file);
      return value;
    });
    queue = task.catch(() => {});
    return task;
  }
  return {
    async list() {
      await queue;
      return (await read()).map(normalizeEntry);
    },
    async get(id) {
      await queue;
      return (await read()).map(normalizeEntry).find((e) => e.id === id);
    },
    save(entry) {
      const copy = structuredClone(entry);
      return mutate((rows) => ({
        next: [copy, ...rows.filter((e) => e.id !== copy.id)],
        value: copy,
      }));
    },
    update(id, fn) {
      return mutate((rows) => {
        const i = rows.findIndex((e) => e.id === id);
        if (i < 0) throw new Error("This report is no longer in the library.");
        const value = fn(normalizeEntry(rows[i]));
        rows[i] = value;
        return { next: rows, value };
      });
    },
    remove(id) {
      return mutate((rows) => ({
        next: rows.filter((e) => e.id !== id),
        value: true,
      }));
    },
  };
}
