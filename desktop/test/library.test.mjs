import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLibrary } from "../src/library.mjs";
test("reports persist after reopening and corrupt data is preserved", async () => {
  const dir = await mkdtemp(join(tmpdir(), "legible-test-"));
  try {
    const l = createLibrary(dir);
    assert.deepEqual(await l.list(), []);
    await l.save({ id: "one", report: { score: 10 } });
    await l.save({ id: "two" });
    assert.deepEqual(
      (await createLibrary(dir).list()).map((x) => x.id),
      ["two", "one"],
    );
    await writeFile(join(dir, "library.json"), "corrupt");
    await assert.rejects(() => l.save({ id: "three" }));
    assert.equal(await readFile(join(dir, "library.json"), "utf8"), "corrupt");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
