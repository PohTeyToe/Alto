// Rebuilds build/icon.icns from build/icon.svg (needs rsvg-convert and
// macOS iconutil). The .icns is committed, so builds don't need either.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const svg = path.join(__dirname, "build/icon.svg");
const set = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "appos-icon-")), "icon.iconset");
fs.mkdirSync(set);
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const px = size * scale;
    const name = scale === 1 ? `icon_${size}x${size}.png` : `icon_${size}x${size}@2x.png`;
    execFileSync("rsvg-convert", ["-w", String(px), "-h", String(px), "-o", path.join(set, name), svg]);
  }
}
execFileSync("iconutil", ["-c", "icns", "-o", path.join(__dirname, "build/icon.icns"), set]);
fs.rmSync(path.dirname(set), { recursive: true, force: true });
console.log("wrote build/icon.icns");
