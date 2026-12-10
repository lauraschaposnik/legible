import { execFileSync } from "node:child_process";
import { packager } from "@electron/packager";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyPackage } from "./verify-package.mjs";
import { archivePackage } from "./archive-package.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const targets = process.argv.slice(2);
if (!targets.length) targets.push(`${process.platform}-${process.arch}`);
const supported = new Set(["darwin-arm64", "darwin-x64", "win32-x64"]);
for (const target of targets)
  if (!supported.has(target)) throw new Error(`Unsupported target: ${target}`);
await import("../build.mjs");
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const electron = JSON.parse(
  await readFile("node_modules/electron/package.json", "utf8"),
);
const jose = JSON.parse(
  await readFile("node_modules/jose/package.json", "utf8"),
);
const stage = await mkdtemp(join(tmpdir(), "legible-package-"));
const out = resolve("releases", pkg.version);
try {
  // Only bundled browser assets and the pure-JS auth dependency ship. In particular,
  // PDF.js's optional Node canvas binary must not leak from the build host.
  await cp("dist", join(stage, "dist"), { recursive: true });
  await mkdir(join(stage, "node_modules"), { recursive: true });
  await cp("node_modules/jose", join(stage, "node_modules/jose"), {
    recursive: true,
  });
  await writeFile(
    join(stage, "package.json"),
    JSON.stringify(
      {
        name: pkg.name,
        productName: "Legible",
        version: pkg.version,
        main: pkg.main,
        type: "module",
        private: true,
        dependencies: { jose: jose.version },
      },
      null,
      2,
    ),
  );
  for (const target of targets) {
    const [platform, arch] = target.split("-");
    const [directory] = await packager({
      dir: stage,
      name: "Legible",
      platform,
      arch,
      electronVersion: electron.version,
      appVersion: pkg.version,
      win32metadata: {
        CompanyName: "AIRSHIP Lab",
        ProductName: "Legible",
        FileDescription: "Legible research paper reader",
      },
      out,
      overwrite: true,
      asar: true,
      prune: false,
    });
    // Local ad-hoc signing seals renamed helpers and resources on Apple Silicon.
    // It uses no developer certificate and does not notarize or publish anything.
    if (platform === "darwin") {
      if (process.platform !== "darwin")
        throw new Error(
          "Build Mac bundles on macOS so their signatures can be verified.",
        );
      const app = join(directory, "Legible.app");
      execFileSync(
        "codesign",
        [
          "--force",
          "--deep",
          "--sign",
          "-",
          "--preserve-metadata=entitlements,requirements,flags,runtime",
          app,
        ],
        { stdio: "inherit" },
      );
      execFileSync("codesign", ["--verify", "--deep", "--strict", app], {
        stdio: "inherit",
      });
    }
    const verification = await verifyPackage(directory, target, pkg.version);
    const archive = await archivePackage(directory, target, pkg.version);
    await writeFile(
      join(out, `${target}-checks.json`),
      JSON.stringify(
        {
          ...verification,
          archive,
          checkedAt: new Date().toISOString(),
          runtimeTested: false,
        },
        null,
        2,
      ),
    );
    console.log(`Prepared locally: ${archive.file} (not published)`);
  }
} finally {
  await rm(stage, { recursive: true, force: true });
}
