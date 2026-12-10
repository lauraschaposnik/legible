import { build } from "esbuild";
import { mkdir, readFile, writeFile, copyFile, cp, rm } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["src/main.mjs"],
  outfile: "dist/main.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron", "jose"],
});
await build({
  entryPoints: ["src/preload.cjs"],
  outfile: "dist/preload.cjs",
  bundle: true,
  platform: "node",
  external: ["electron"],
});
await build({
  entryPoints: ["src/renderer.mjs"],
  outfile: "dist/renderer.js",
  bundle: true,
  format: "esm",
  platform: "browser",
});
const { prepareArtifact } = await import("./artifact-build.mjs");
await prepareArtifact();

await copyFile(
  "node_modules/pdfjs-dist/build/pdf.worker.mjs",
  "dist/pdf.worker.mjs",
);
await cp("node_modules/pdfjs-dist/cmaps", "dist/cmaps", { recursive: true });
await cp("node_modules/pdfjs-dist/standard_fonts", "dist/standard_fonts", {
  recursive: true,
});
await cp("node_modules/pdfjs-dist/wasm", "dist/wasm", { recursive: true });
// These packages supply the runtime JS and bundled browser assets. PDF.js's
// optional Node canvas dependency is not used or shipped by the sandboxed UI.
const { readdir } = await import("node:fs/promises");
const paths = [
  "jose",
  "pdfjs-dist",
  "@fontsource-variable/newsreader",
  "@fontsource/ibm-plex-sans",
].map((name) => "node_modules/" + name);
const manifest = [];
for (const directory of paths) {
  const pkg = JSON.parse(await readFile(directory + "/package.json", "utf8"));
  const dest = "dist/third-party/" + pkg.name.replaceAll("/", "_");
  await mkdir(dest, { recursive: true });
  for (const file of await readdir(directory))
    if (/^(licen[cs]e|notice|copying)(\.|$)/i.test(file))
      await cp(directory + "/" + file, dest + "/" + file, { recursive: true });
  manifest.push({
    name: pkg.name,
    version: pkg.version,
    license: pkg.license ?? "See package notices",
  });
}
await writeFile(
  "dist/third-party/dependencies.json",
  JSON.stringify(manifest, null, 2),
);
