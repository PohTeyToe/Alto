// What a grid's Add starts a cell with (grid.tsx), and the Components template is filled with: plain HTML in the kit's
// own classes, which every cell has the styles of.
import type { Cell } from "../backend/src/doc";

export const PIECES: Cell[] = [
  {
    name: "Buttons",
    html: `<button class="solid-btn">Create</button>
<button class="muted-btn">Save a copy</button>
<button class="outline-btn">Cancel</button>
<button class="solid-btn is-danger">Remove</button>`,
  },
  {
    name: "Fields",
    html: `<div style="display: grid; gap: 12px; width: 232px">
  <label class="field"><input placeholder="Name"></label>
  <label class="field"><textarea>Meet at arrivals</textarea></label>
</div>`,
  },
  {
    name: "Switches",
    html: `<div style="display: grid; gap: 12px; width: 232px">
  <label class="panel-switch">Booked <button class="switch" role="switch" aria-checked="true"></button></label>
  <label class="panel-switch">Shared <button class="switch" role="switch" aria-checked="false"></button></label>
</div>`,
  },
  {
    name: "Card",
    html: `<ul class="card" style="width: min(320px, 100%)">
  <li style="padding: 10px">Check in at the flat</li>
  <li style="padding: 10px">Dinner at eight</li>
</ul>`,
  },
  {
    name: "Notices",
    html: `<div style="display: grid; gap: 8px; width: min(320px, 100%)">
  <div class="notice is-good"><div class="notice-words"><p>Everything is booked</p></div></div>
  <div class="notice is-problem"><div class="notice-words"><p>The flight couldn't be booked</p></div></div>
</div>`,
  },
];
