// The Find deals map's worker (MapLibre GL 6 draws its tiles in a module worker of its own file): copied from the
// package to public/maplibre/ after every install, so the site serves it from its own address, and the map is told
// where it is (components/finder/deal-map.tsx setWorkerUrl). The copy is not kept in git (.gitignore).
import fs from "node:fs";
import path from "node:path";

const from = path.join("node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const to = path.join("public", "maplibre", "maplibre-gl-worker.mjs");
if (!fs.existsSync(from)) {
  console.error(`[maplibre] ${from} is missing: the Find deals map will not draw`);
  // From the build (--strict) a missing worker fails it: a deployment never goes live with a map that cannot draw.
  // From an install it is only said (an install with the package left out on purpose is not stopped).
  process.exit(process.argv.includes("--strict") ? 1 : 0);
}
fs.mkdirSync(path.dirname(to), { recursive: true });
fs.copyFileSync(from, to);
console.log(`[maplibre] worker copied to ${to}`);
