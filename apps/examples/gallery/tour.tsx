// The tours over the guides' pictures. A picture's size and where each place is on it, in pixels, wide and on a phone, are in
// tour-boxes.json, which the guides' shots script writes as it takes them; for a picture taken by hand they are in the tours' own list.
import { useState } from "react";
import measured from "./tour-boxes.json";
import { tours, type Box, type Place, type TourName } from "./tour-data.ts";

/** [width, height, phone height]. All phone captures are 390 pixels wide. */
type Size = [width: number, height: number, phone: number];
const taken = measured as unknown as Record<string, { size: Size; places: Record<string, Record<"desktop" | "phone", Box>> } | undefined>;

function boxOf(tour: string, { label, picture = tour, ...by }: Place, view: "desktop" | "phone"): Box {
  const box = by[view] ?? taken[picture]?.places[label]?.[view];
  if (!box) throw new Error(`No box for ${label} on ${picture}`);
  return box;
}

// The picture is a second way to select the same places as the labeled buttons below it.
function Highlight({ tour, size, places, index, select, mobile }: {
  tour: string; size: string; places: Place[]; index: number; select: (i: number) => void; mobile?: boolean;
}) {
  const view = mobile ? "phone" : "desktop";
  const [x, y, width, height] = boxOf(tour, places[index], view);
  return (
    <svg aria-hidden className={mobile ? "tour-mobile" : "tour-desktop"} viewBox={`0 0 ${size}`} fill="none">
      {places.map((place, i) => {
        if (place.picture !== places[index].picture) return null;
        const [left, top, w, h] = boxOf(tour, place, view);
        return (
          <rect key={place.label} className="tour-target" x={left} y={top} width={w} height={h} rx="10" onClick={() => select(i)}>
            <title>{place.label}</title>
          </rect>
        );
      })}
      <rect x={x} y={y} width={width} height={height} rx="10" stroke="white" strokeWidth="5" vectorEffect="non-scaling-stroke" />
      <rect x={x} y={y} width={width} height={height} rx="10" stroke="#155cdb" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** The sizes of the pictures taken by hand. */
const sizes: Record<string, Size> = { skill: [970, 608, 560], "skill-save": [970, 608, 560], desk: [624, 324, 324], chat: [540, 273, 273] };

export function Tour({ screen }: { screen: HTMLImageElement }) {
  const tour = screen.dataset.tour as TourName;
  const { places, label, start } = tours[tour];
  const [index, setIndex] = useState(start);
  const current = places[index];
  const view = current.picture ?? tour;
  const [width, height, mobileHeight] = taken[view]?.size ?? sizes[view];
  return (
    <figure className="doc-tour" data-guide={tour}>
      <div className="tour-view">
        <picture>
          <source media="(max-width: 600px)" srcSet={screen.getAttribute(`data-${view}-phone`)!} width={390} height={mobileHeight} />
          <img src={screen.getAttribute(`data-${view}`)!} width={width} height={height} alt={current.picture ? current.label + " in Alto" : screen.alt} loading="lazy" />
        </picture>
        <Highlight tour={tour} size={`${width} ${height}`} places={places} index={index} select={setIndex} />
        <Highlight tour={tour} size={`390 ${mobileHeight}`} places={places} index={index} select={setIndex} mobile />
      </div>
      <figcaption>
        <div role="group" aria-label={label}>
          {places.map(({ label }, i) => (
            <button key={label} type="button" aria-pressed={index === i} onClick={() => setIndex(i)}>{label}</button>
          ))}
        </div>
        <div className="tour-tip" aria-live="polite">{current.description}</div>
      </figcaption>
    </figure>
  );
}
