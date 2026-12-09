import { build } from "esbuild";
import { mkdir, readFile, writeFile, copyFile, cp } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["src/main.mjs"],
  outfile: "dist/main.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron", "openai", "jose", "proper-lockfile"],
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
const website = await readFile("../docs/index.html", "utf8");
await writeFile(
  "dist/legible.css",
  website.match(/<style>([\s\S]*?)<\/style>/)[1],
);
await copyFile("src/index.html", "dist/index.html");
await copyFile("../docs/airship-logo-white.png", "dist/logo.png");
await copyFile(
  "node_modules/pdfjs-dist/build/pdf.worker.mjs",
  "dist/pdf.worker.mjs",
);
await cp("node_modules/pdfjs-dist/cmaps", "dist/cmaps", { recursive: true });
await cp("node_modules/pdfjs-dist/standard_fonts", "dist/standard_fonts", {
  recursive: true,
});
await cp("node_modules/pdfjs-dist/wasm", "dist/wasm", { recursive: true });
await cp("vendor/siwc", "dist/siwc-notices", {
  recursive: true,
  filter: (p) => !p.includes("/src"),
});
