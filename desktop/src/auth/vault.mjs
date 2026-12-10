import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { problem } from "./protocol.mjs";
// A new format and directory deliberately avoid importing DevKit credentials.
export function createVault(directory, encryption) {
  const path = join(directory, "accounts.enc");
  return {
    async read() {
      if (!(await encryption.isAvailable()))
        throw problem("Secure OS credential storage is unavailable.");
      try {
        const value = JSON.parse(
          await encryption.decrypt(await readFile(path)),
        );
        if (
          value.version !== 1 ||
          typeof value.hostId !== "string" ||
          !Array.isArray(value.accounts)
        )
          throw Error();
        return value;
      } catch (e) {
        if (e.code === "ENOENT")
          return {
            version: 1,
            hostId: "urn:uuid:" + randomUUID(),
            accounts: [],
            selected: null,
          };
        throw problem(
          "Saved sign-in data could not be read. The original file was preserved.",
        );
      }
    },
    async write(value) {
      if (!(await encryption.isAvailable()))
        throw problem("Secure OS credential storage is unavailable.");
      const bytes = await encryption.encrypt(JSON.stringify(value));
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temp = path + "." + randomUUID() + ".tmp";
      try {
        await writeFile(temp, bytes, { mode: 0o600, flag: "wx" });
        await rename(temp, path);
      } finally {
        await unlink(temp).catch(() => {});
      }
    },
  };
}

// Session credentials never enter the filesystem or OS credential store.
export function createMemoryVault() {
  let value = {
    version: 1,
    hostId: "urn:uuid:" + randomUUID(),
    accounts: [],
    selected: null,
  };
  return {
    async read() {
      return structuredClone(value);
    },
    async write(next) {
      value = structuredClone(next);
    },
  };
}
