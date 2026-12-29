import { Words } from "alto-ui/app-info";
import { ScrollFade, Skeleton } from "alto-ui/kit";
import { useRef, type ReactNode } from "react";
import { useBrowse } from "./browse-context";
import { GroupWait } from "./entry-parts";
import { type Column, useColumns } from "./table-columns";
import { Around } from "./cards";

/** The shape of what is on its way, in each view: as many as were here the last time, under a day or a kind when in that order. */
export function PaneSkeleton() {
  const b = useBrowse();
  const { view } = b;
  const here = b.had.here || 8;
  const n = Array.from({ length: view === "table" ? Math.max(1, Math.min(b.page.size, here - b.page.at * b.page.size)) : Math.min(here, 40) }, (_, i) => i);
  const wide = (i: number, least: number, step: number) => least + ((i * 2) % 5) * step;
  const grouped = (things: ReactNode) =>
    !b.query && (b.order.by === "kind" || b.order.by === "date") ? (
      <div className="group">
        <p>
          <Words width={72} line={view === "list" ? 22 : 16} />
        </p>
        {things}
      </div>
    ) : (
      things
    );
  const rows = (n: number[]) =>
    n.map((i) => (
      <div key={i} className="item">
        <Skeleton width={36} height={36} radius={10} />
        <span className="row-words">
          <Words width={wide(i, 64, 14)} line={20} />
          <Words width={wide(i + 1, 120, 20)} />
        </span>
        <span className="more-wait">
          <Skeleton width={14} height={4} />
        </span>
      </div>
    ));
  const icons = (n: number[]) =>
    n.map((i) => (
      <div key={i} className="tile">
        <Skeleton width={48} height={48} radius={12} />
        <Words width={wide(i, 44, 8)} />
      </div>
    ));
  if (view === "cards") {
    // What is known of a visit from before is only how many.
    const kinds = b.had.here && b.had.kinds?.length ? b.had.kinds : [{ as: "cards" as const, n: n.length }];
    let from = 0;
    return (
      <div className="tiles cards">
        {kinds.map(({ as, n: many }, at) => {
          const part = n.slice(from, (from += many));
          return (
            <div key={at} className="group">
              {kinds.length > 1 && !b.query && (
                <p>
                  <Words width={48} line={20} />
                </p>
              )}
              <Around as={as}>
                {as === "list"
                  ? rows(part)
                  : as === "icons"
                    ? icons(part)
                    : part.map((i) => (
                        <div key={i} className="tile big">
                          <span className="big-ground" />
                          <Words width={wide(i, 56, 10)} line={20} />
                          <Words width={wide(i + 1, 40, 8)} line={16} />
                        </div>
                      ))}
              </Around>
            </div>
          );
        })}
      </div>
    );
  }
  if (view === "icons")
    return (
      <div className="tiles">
        {grouped(icons(n))}
      </div>
    );
  if (view === "gallery")
    return (
      <div className="gallery">
        <div className="gallery-stage">
          <Skeleton width={144} height={144} radius={36} />
          <Words width={112} line={20} />
          <Words width={176} />
          <span className="button-wait">
            <Skeleton width={60} height={36} radius={18} />
          </span>
        </div>
        <div className="gallery-strip">
          <ScrollFade x>
            <div className="thumbs">
              {n.map((i) => (
                <div key={i} className="thumb">
                  <Skeleton width={40} height={40} radius={10} />
                  <Words width={wide(i, 32, 7)} line={16} />
                </div>
              ))}
            </div>
          </ScrollFade>
        </div>
      </div>
    );
  if (view === "columns")
    return (
      <div className="columns-wait">
        {/* A folder's own is beside the one it is in. */}
        {(b.place.at === "folder" && b.place.folder && !b.query ? [0, 1] : [0]).map((column) => (
          <div key={column} className="column">
            {grouped(
              n.map((i) => (
                <div key={i} className="column-row">
                  <Skeleton width={20} height={20} radius={5} />
                  <Words width={wide(i + column, 64, 16)} />
                </div>
              )),
            )}
          </div>
        ))}
      </div>
    );
  if (view === "list")
    return (
      <div className="list">
        {grouped(rows(n))}
      </div>
    );
  return <RowsSkeleton n={n} wide={wide} grouped={grouped} />;
}

/** The columns with only a word or a number in them. */
const NARROW: Column["id"][] = ["size", "limit", "version", "channel"];

const GROUPED: Column["id"][] = ["people", "tools", "events", "permissions", "connections", "dependencies"];

function RowsSkeleton({ n, wide, grouped }: { n: number[]; wide: (i: number, least: number, step: number) => number; grouped: (things: ReactNode) => ReactNode }) {
  const b = useBrowse();
  const table = useRef<HTMLDivElement>(null);
  const { shown, line, style } = useColumns(b, table);
  const more = (
    <span className="more-wait">
      <Skeleton width={14} height={4} />
    </span>
  );
  const box = <Skeleton width={16} height={16} radius={5} />;
  return (
    <div className="rows" ref={table} data-line={line} style={style}>
      <div className="rows-head">
        <span className="row-start">
          {box}
          <Words width={32} line={16} />
        </span>
        {shown.map(({ id, label }) => (
          <Words key={id} width={label.length * 6} line={16} />
        ))}
        <span className="more-wait">
          <Skeleton width={16} height={16} radius={5} />
        </span>
      </div>
      <div className="rows-body">
        {grouped(
          n.map((i) => (
            <div key={i} className="row">
              <span className="row-start">
              {box}
              <span className="row-name">
                <Skeleton width={20} height={20} radius={5} />
                <span className="row-words">
                  <Words width={wide(i, 72, 18)} />
                  <span className="row-meta">
                    <Words width={wide(i + 1, 120, 20)} line={16} />
                  </span>
                </span>
              </span>
              </span>
              {shown.map(({ id }, at) => (
                <span key={id} className="row-cell">
                  {/* Few files are shared, so few rows have anything there. */}
                  {id === "from" ? <Skeleton width={i % 3 ? 56 : 44} height={20} radius={6} /> : GROUPED.includes(id) ? (id === "people" ? i % 4 === 1 : id !== "tools" || i % 3 === 0) && <GroupWait /> : id === "link" ? i % 4 === 1 && <Words width={62} /> : id === "start" ? i % 3 === 0 && <Words width={20} /> : <Words width={NARROW.includes(id) ? 40 : wide(i + at, 60, 10)} />}
                </span>
              ))}
              {more}
            </div>
          )),
        )}
      </div>
    </div>
  );
}
