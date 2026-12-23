import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builtIndex = path.join(root, "dist", "index.html");
const offline = path.join(root, "Offline.html");

if (!fs.existsSync(builtIndex)) {
  throw new Error("dist/index.html is missing; run vite build first");
}
fs.copyFileSync(builtIndex, offline);
const size = fs.statSync(builtIndex).size;
console.log(
  `Built a self-contained page (${(size / 1024).toFixed(0)} KB) and refreshed Offline.html.`,
);
