// An icon somebody added: its SVG as a picture, so nothing in it runs or loads.
import { useMemo, useState } from "react";

/** The SVG as an image's address. What it draws in the text's color is in the page's here, as an image has none to take. */
function addressOf(svg: string, dark: boolean): string {
  const start = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const says = (/\sxmlns\s*=/.test(start) ? "" : ' xmlns="http://www.w3.org/2000/svg"') + (/\scolor\s*=/.test(start) ? "" : ` color="${dark ? "#f3f3f3" : "#171717"}"`);
  return `data:image/svg+xml,${encodeURIComponent(svg.trim().replace(/<svg\b/i, `<svg${says}`))}`;
}

export function Svg({ svg, title, dark }: { svg: string; title: string; dark: boolean }) {
  const src = useMemo(() => addressOf(svg, dark), [svg, dark]);
  const [broken, setBroken] = useState<string>();
  return broken === src ? <p className="view-problem" role="alert">This SVG can’t be read.</p> : <img className="svg-picture" src={src} alt={title} draggable={false} loading="lazy" onError={() => setBroken(src)} />;
}
