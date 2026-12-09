import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
export function createLibrary(dir) {
  const file = join(dir, "library.json");
  async function list() {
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
  return {
    list,
    async save(entry) {
      const rows = await list();
      await mkdir(dir, { recursive: true });
      await writeFile(
        file + ".tmp",
        JSON.stringify([entry, ...rows], null, 2),
        { mode: 0o600 },
      );
      await rename(file + ".tmp", file);
      return entry;
    },
  };
}
