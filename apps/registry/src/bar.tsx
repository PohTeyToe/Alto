// The bar: the registry by its file's name, a field to find a component, what the page adds at its end, and for a file Share.
import { ArrowLeft02Icon, DropletIcon, Search01Icon } from "@hugeicons/core-free-icons";
import { AppName } from "alto-ui/app-name";
import { alto } from "@alto-os/sdk";
import { Bar, cx, IconButton, Segments, SharePill, TextField } from "alto-ui/kit";
import { ThemeToggle } from "alto-ui/kit/theme";
import { useEffect, useState, type ReactNode } from "react";
import { Mark } from "../../kit/src/mark";
import { altoHref, openPage, useAltoPage, type Page } from "./alto/route";
import { setGlass, useGlass } from "./glass";

function GlassToggle() {
  const on = useGlass();
  return <IconButton icon={DropletIcon} label="Liquid glass" on={on} onClick={() => setGlass(!on)} />;
}

/** How everything is drawn: on glass, and light or dark. */
export const Looks = () => (
  <div className="pill looks">
    <GlassToggle />
    <ThemeToggle />
  </div>
);

const PAGES: { value: Page; label: string }[] = [
  { value: "components", label: "Components" },
  { value: "alto", label: "Alto" },
];
/** The components, or everything about Alto. In the bar, and on a phone, where it has no room, at the foot. */
const Pages = ({ page }: { page: Page }) => (
  <div className="registry-pages">
    <Segments label="Page" value={page} options={PAGES} onChange={openPage} />
  </div>
);

/** What the person called this registry; nothing until it has a name. */
function useName(file?: string) {
  const [name, setName] = useState<string>();
  useEffect(() => {
    if (!file) return;
    const load = () => void alto.files.list().then((all) => setName(all.find((one) => one.actor === file)?.name), () => {});
    load();
    // It may be renamed in Alto meanwhile.
    addEventListener("focus", load);
    return () => removeEventListener("focus", load);
  }, [file]);
  return name;
}

/** `file`: its LiveWorker's id. */
export function AppBar({ file, query, onQuery, viewOnly, onShare, children }: { file?: string; query?: string; onQuery?: (query: string) => void; viewOnly?: boolean; onShare?: () => void; children?: ReactNode }) {
  const name = useName(file);
  const alto = useAltoPage();
  return (
    <Bar
      left={
        <>
          <span className={cx("pill kit-mark", name && "is-named")}>
            <Mark />
            {name ? <span className="registry-name">{name}</span> : <span className="sr-only"><AppName /></span>}
          </span>
          {alto.slug && onQuery && (
            <div className="pill">
              <IconButton icon={ArrowLeft02Icon} label="Everything about Alto" onClick={() => (location.hash = altoHref())} />
            </div>
          )}
          {onQuery && <Pages page={alto.open ? "alto" : "components"} />}
          {onQuery && !alto.slug && (
            <div className="registry-find">
              <TextField label={alto.open ? "Search Alto" : "Search components"} placeholder="Search" icon={Search01Icon} clear value={query ?? ""} onChange={(e) => onQuery(e.target.value)} />
            </div>
          )}
        </>
      }
      right={
        <>
          {viewOnly && (
            <p className="pill is-words">
              <span>View only</span>
            </p>
          )}
          {children}
          <Looks />
          {onShare && <SharePill people={[]} onPeople={() => {}} onShare={onShare} />}
        </>
      }
    />
  );
}
