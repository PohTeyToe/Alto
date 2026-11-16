// node-pty 1.1.0 ships its macOS spawn-helper without the executable bit,
// so every spawn fails with "posix_spawnp failed". Runs after install and
// at startup (main.cjs); electron-builder keeps the mode in the .app.

const fs = require("node:fs");
const path = require("node:path");

function fixPty() {
  let root;
  try {
    root = path.dirname(require.resolve("node-pty/package.json")).replace("app.asar", "app.asar.unpacked");
  } catch {
    return;
  }
  for (const dir of ["prebuilds", "build/Release"]) {
    const base = path.join(root, dir);
    if (!fs.existsSync(base)) continue;
    const helpers = dir === "prebuilds" ? fs.readdirSync(base).map((d) => path.join(base, d, "spawn-helper")) : [path.join(base, "spawn-helper")];
    for (const helper of helpers) {
      try {
        const mode = fs.statSync(helper).mode;
        if ((mode & 0o111) !== 0o111) fs.chmodSync(helper, mode | 0o755);
      } catch {
        // Not there, or read-only (signed bundle): nothing to do.
      }
    }
  }
}

module.exports = { fixPty };
if (require.main === module) fixPty();
