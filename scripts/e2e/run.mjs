// Bundles pipeline.ts with the app's real lib code (Next-only imports swapped
// for small shims) and runs it with .env.local loaded.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.join(root, "node_modules/.cache/e2e/pipeline.mjs");

await build({
  entryPoints: [path.join(here, "pipeline.ts")],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "external",
  tsconfig: path.join(root, "tsconfig.json"),
  alias: {
    "server-only": path.join(here, "shims/empty.ts"),
    "next/server": path.join(here, "shims/next-server.ts"),
    "next/headers": path.join(here, "shims/next-headers.ts"),
    "next/navigation": path.join(here, "shims/next-navigation.ts"),
  },
  logLevel: "warning",
});

const r = spawnSync(process.execPath, ["--env-file=.env.local", out], { cwd: root, stdio: "inherit", env: process.env });
process.exit(r.status ?? 1);
