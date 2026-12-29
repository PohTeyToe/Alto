// A file tree beside the code of the file that is open, with a line between them to drag. An entry of its own, so an app
// without it doesn't load the resizing.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

/** How much of it the files take, in percent: beside the code, or over it where it is narrow. */
export interface FilesAt {
  beside?: number;
  over?: number;
}
/** From this wide on, the files are beside the code. */
const BESIDE = 480;

/** The files, and the code they open: side by side where there is room, else one over the other, with a line between them to drag. */
export function FilesSplit({ at, onAt, children: [files, code] }: { at: FilesAt; onAt: (now: FilesAt) => void; children: [ReactNode, ReactNode] }) {
  const node = useRef<HTMLDivElement>(null);
  const [way, setWay] = useState<"beside" | "over">();
  useLayoutEffect(() => {
    // Hidden it has no width, and stays as it was.
    const measure = () => {
      const width = node.current!.offsetWidth;
      if (width) setWay(width < BESIDE ? "over" : "beside");
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(node.current!);
    return () => sizes.disconnect();
  }, []);
  return (
    <div ref={node} className="files-split">
      {way && (
        <Group key={way} orientation={way === "beside" ? "horizontal" : "vertical"} onLayoutChanged={(now, { isUserInteraction }) => isUserInteraction && onAt({ [way]: Math.round(now.files!) })}>
          <Panel id="files" defaultSize={`${at[way] ?? 36}%`} minSize={way === "beside" ? 120 : 64}>
            {files}
          </Panel>
          <Separator className="panels-handle" aria-label="Resize the files" />
          <Panel id="code" minSize={way === "beside" ? 160 : 96}>
            {code}
          </Panel>
        </Group>
      )}
    </div>
  );
}
