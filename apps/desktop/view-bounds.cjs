// Native bounds for a Browser view over its pane (main.cjs, browser:place).
// The pane's rect is fractional CSS px (canvas zoom, positions); setBounds
// takes whole window points. Rounding each of x, y, width, height on its own
// can leave the right or bottom edge a point short, showing a sliver of the
// pane behind. So: floor the left and top edges, ceil the right and bottom.

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Float noise (e.g. 300 * 1.1 = 330.00000000000006) shouldn't add a point.
const EPS = 1e-6;

function viewBounds(place, pageZoom = 1) {
  const z = Number.isFinite(pageZoom) && pageZoom > 0 ? pageZoom : 1;
  const left = num(place.x) * z;
  const top = num(place.y) * z;
  const right = left + Math.max(0, num(place.width)) * z;
  const bottom = top + Math.max(0, num(place.height)) * z;
  const x = Math.floor(left + EPS);
  const y = Math.floor(top + EPS);
  return {
    x,
    y,
    width: Math.max(0, Math.ceil(right - EPS) - x),
    height: Math.max(0, Math.ceil(bottom - EPS) - y),
  };
}

module.exports = { viewBounds };
