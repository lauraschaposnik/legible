import { ZipFile } from "yazl";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, readdir, readlink, writeFile } from "node:fs/promises";
import { dirname, join, basename } from "node:path";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
export async function archivePackage(directory, target, version) {
  const file = join(dirname(directory), `Legible-${version}-${target}.zip`);
  const zip = new ZipFile();
  const output = pipeline(zip.outputStream, createWriteStream(file));
  async function add(path, name) {
    const stat = await lstat(path);
    if (stat.isSymbolicLink())
      zip.addBuffer(Buffer.from(await readlink(path)), name, {
        mode: stat.mode,
        mtime: stat.mtime,
      });
    else if (stat.isDirectory()) {
      for (const child of (await readdir(path)).sort())
        await add(join(path, child), name + "/" + child);
    } else zip.addFile(path, name, { mode: stat.mode, mtime: stat.mtime });
  }
  await add(directory, basename(directory));
  zip.end();
  await output;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const sha256 = hash.digest("hex");
  await writeFile(file + ".sha256", `${sha256}  ${basename(file)}\n`);
  return { file: basename(file), sha256 };
}
