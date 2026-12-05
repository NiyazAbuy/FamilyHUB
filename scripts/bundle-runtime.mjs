// Bundles the processes that run next to the web server into self-contained
// files in dist/, so the production image needs neither tsx nor drizzle-kit
// nor the full node_modules (docs/DEPLOYMENT.md):
//   dist/worker.mjs          background worker (src/worker/index.ts)
//   dist/migrate.mjs         SQL migrations (src/server/db/migrate.ts)
//   dist/telegram-setup.mjs  bot webhook and commands (src/server/telegram/setup.ts)
import { build } from "esbuild";

const entries = {
  worker: "src/worker/index.ts",
  migrate: "src/server/db/migrate.ts",
  "telegram-setup": "src/server/telegram/setup.ts",
};

await build({
  entryPoints: entries,
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // Server-only modules resolve the same way as under `tsx --conditions=react-server`.
  conditions: ["react-server"],
  tsconfig: "tsconfig.json",
  sourcemap: false,
  minify: false,
  legalComments: "none",
  logLevel: "info",
  // ESM output still has bundled CommonJS dependencies that call require().
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});
