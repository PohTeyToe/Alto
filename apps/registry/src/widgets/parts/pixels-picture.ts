export const WIDE = 48;
export const HIGH = 24;

export const COLORS: Record<string, { name: string; hex: string }> = {
  a: { name: "Night", hex: "#2b2d6e" },
  b: { name: "Violet", hex: "#7a4fb0" },
  c: { name: "Pink", hex: "#ee6c9a" },
  d: { name: "Peach", hex: "#ffab7d" },
  e: { name: "Sun", hex: "#ffe08a" },
  f: { name: "White", hex: "#fff8ec" },
  g: { name: "Leaf", hex: "#3f9c74" },
  h: { name: "Pine", hex: "#1f5b57" },
  i: { name: "Water", hex: "#58b8d8" },
  j: { name: "Brick", hex: "#b8433f" },
};

/** What is there to start with: a house by the water as the sun goes down. */
export function house() {
  let picture = "";
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) picture += square(x, y);
  return picture;
}

function square(x: number, y: number) {
  const inside = (x0: number, y0: number, x1: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  // The house: chimney, roof, walls, a lit window, a door.
  if (inside(14, 8, 15, 10)) return "j";
  if (y >= 8 && y <= 12 && Math.abs(x - 11.5) <= (y - 7) * 1.4) return "j";
  if (inside(7, 13, 16, 17)) return inside(8, 14, 10, 15) ? "e" : inside(13, 14, 14, 17) ? "a" : "f";
  // Two pines.
  for (const [at, top] of [[21, 9], [3, 11]] as const) {
    if (y >= top && y <= 16 && Math.abs(x - at) <= ((y - top) % 4) * 0.8 + (y - top) * 0.15) return "h";
    if (x === at && y === 17) return "a";
  }
  // The ground, then the water with the sun on it.
  if (y >= 18 + Math.round(Math.max(0, x - 22) / 3)) return y < 20 + Math.round(Math.max(0, x - 22) / 3) ? "g" : "h";
  if (y >= 17) return Math.abs(x - 36) < 5 - (y % 2) * 2 ? "e" : "i";
  if (Math.hypot(x - 36, y - 15) < 5.4) return "e";
  // Stars, then the sky in bands.
  if ([5, 60, 82, 127, 164, 236].includes(y * WIDE + x)) return "f";
  return y < 4 + (x % 2) ? "a" : y < 8 + (x % 2) ? "b" : y < 13 + (x % 2) ? "c" : "d";
}
