// Copies the barcode recognition engine (zxing-wasm) into public/vendor so it
// is served from our own origin: the CSP allows no CDN. Runs before `dev` and
// `build`; the copy is not committed (.gitignore).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
// The package exports the file itself, not its package.json.
const source = require.resolve("zxing-wasm/reader/zxing_reader.wasm");
const target = path.join("public", "vendor", "zxing", "zxing_reader.wasm");
mkdirSync(path.dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`copied ${path.relative(process.cwd(), source)} → ${target}`);
