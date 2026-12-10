import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { extractFile, listPackage } from "@electron/asar";
export async function verifyPackage(directory, target, version) {
  const mac = target.startsWith("darwin-");
  const resources = mac
    ? join(directory, "Legible.app/Contents/Resources")
    : join(directory, "resources");
  const executable = mac
    ? join(directory, "Legible.app/Contents/MacOS/Legible")
    : join(directory, "Legible.exe");
  const binary = await readFile(executable);
  if (mac) {
    assert.equal(
      binary.readUInt32LE(0),
      0xfeedfacf,
      "Expected a Mach-O executable",
    );
    assert.equal(
      binary.readUInt32LE(4),
      target.endsWith("arm64") ? 0x100000c : 0x1000007,
      "Wrong Mac architecture",
    );
  } else {
    assert.equal(binary.subarray(0, 2).toString(), "MZ");
    const pe = binary.readUInt32LE(0x3c);
    assert.equal(binary.subarray(pe, pe + 4).toString(), "PE\0\0");
    assert.equal(
      binary.readUInt16LE(pe + 4),
      0x8664,
      "Expected Windows x64 executable",
    );
    for (const file of [
      "electron_wer.dll",
      "ffmpeg.dll",
      "d3dcompiler_47.dll",
      "icudtl.dat",
      "resources.pak",
      "v8_context_snapshot.bin",
    ])
      await readFile(join(directory, file));
  }
  const asar = join(resources, "app.asar");
  const files = listPackage(asar).map((p) => p.replaceAll("\\", "/"));
  assert.ok(
    !files.some((p) =>
      /\.node$|\/(@napi-rs|playwright|esbuild|test|review|sign-in-v1)(\/|$)/.test(
        p,
      ),
    ),
    "Host binaries, tests or user data included",
  );
  assert.ok(
    files.every(
      (p) =>
        p === "/package.json" ||
        p === "/dist" ||
        p.startsWith("/dist/") ||
        p === "/node_modules" ||
        p === "/node_modules/jose" ||
        p.startsWith("/node_modules/jose/"),
    ),
    "Unexpected application payload",
  );
  const pkg = JSON.parse(extractFile(asar, "package.json"));
  assert.equal(pkg.version, version);
  assert.equal(pkg.main, "dist/main.cjs");
  for (const path of [
    "dist/main.cjs",
    "dist/preload.cjs",
    "dist/index.html",
    "dist/renderer.js",
    "dist/legible.css",
    "dist/pdf.worker.mjs",
    "dist/fonts/newsreader-latin-standard-normal.woff2",
    "node_modules/jose/dist/webapi/index.js",
    "dist/third-party/dependencies.json",
  ])
    assert.ok(extractFile(asar, path).length, `Missing ${path}`);
  for (const dir of ["cmaps", "wasm", "standard_fonts"])
    assert.ok(
      files.some((p) => p.startsWith(`/dist/${dir}/`)),
      `Missing PDF ${dir}`,
    );
  const html = extractFile(asar, "dist/index.html").toString();
  assert.ok(
    html.includes('data-nav="home"') && !html.includes('data-nav="ledger"'),
  );
  assert.ok(html.includes("reportPdf") && html.includes("lecturePdf"));
  const dependencies = JSON.parse(
    extractFile(asar, "dist/third-party/dependencies.json"),
  );
  assert.ok(!dependencies.some((p) => p.name.startsWith("@napi-rs")));
  const sha256 = createHash("sha256")
    .update(await readFile(asar))
    .digest("hex");
  return {
    target,
    version,
    executableArchitectureVerified: true,
    requiredAssetsVerified: true,
    applicationPayloadSha256: sha256,
    appEntries: files.length,
  };
}
