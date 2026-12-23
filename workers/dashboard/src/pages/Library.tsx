// Library (/library): everything of the person's, on Home or not: their apps by name, and their files, the last opened
// first, each under a tab with an address (/library/files). "library" is a reserved handle.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { Button, ghostButton } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { useAddMenu } from "../components/NewApp";
import { Skeleton, SkeletonReveal } from "../components/SkeletonReveal";
import { Tabs } from "../components/Tabs";
import { errorLine } from "../components/looks";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { fileLocation, hostLabel, openHomeFile } from "../lib/files";
import { useRemovals } from "../lib/remove-app";
import { say } from "../lib/say";
import { hostsThat, useFiles } from "../lib/use-files";
import { snippet, useOpenApp } from "../lib/use-open-app";

const TABS = [
  { value: "apps", label: "Apps" },
  { value: "files", label: "Files" },
] as const;

export function Library() {
  const navigate = useNavigate();
  const tab = useParams().tab === "files" ? "files" : "apps";
  return (
    // A column down the middle, as Explore's is: the title, a line about it, the tabs, and rows in two columns.
    <div className="library @container flex-1 min-w-0 box-border w-full max-w-252 mx-auto pt-12 px-6 pb-24 text-body leading-body max-desk:pt-6 max-[360px]:px-4">
      <h1 className="m-0 text-title-lg leading-8 font-medium tracking-[-0.01em]">Library</h1>
      <p className="mt-1 mx-0 mb-0 text-muted-foreground text-pretty">All your apps and files, on Home or not.</p>
      <Tabs label="Library" className="mt-4" items={TABS} value={tab} onChange={(to) => navigate(to === "apps" ? "/library" : `/library/${to}`, { replace: true })}>
        <div className="mt-8">{tab === "files" ? <Files /> : <Apps />}</div>
      </Tabs>
    </div>
  );
}

const failed = (e: unknown) => say(e instanceof Error ? e.message : String(e), true);

/** Rows in two columns, or one where the page is narrow. */
const rowGrid = "grid grid-cols-2 gap-x-8 gap-y-1 @max-[640px]:grid-cols-1 m-0 p-0 list-none [&>li]:min-w-0";

/** One app or file: its icon, its name over a line about it. The row opens it. */
function Row({ media, name, line, onClick }: { media: ReactNode; name: string; line: string; onClick: () => void }) {
  return (
    <button type="button" className="group/row w-full h-auto flex items-center gap-3 py-1.5 px-0 border-0 rounded-sm bg-transparent text-inherit text-start [--icon:40px] focus-visible:[outline:2px_solid_var(--fg)] focus-visible:outline-offset-2" onClick={onClick}>
      {media}
      <span className="flex-1 min-w-0 flex flex-col [&>span]:truncate">
        <span className="text-body leading-body font-medium underline-offset-3 group-hover/row:underline">{name}</span>
        <span className="text-ui leading-ui font-normal text-muted-foreground">{line}</span>
      </span>
    </button>
  );
}

function Apps() {
  const { launch } = useOpenApp(failed);
  const { removing } = useRemovals();
  const [apps, setApps] = useState<AppSummary[] | Error>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let stale = false;
    const read = () => void listApps().then((list) => !stale && setApps(list), (e: unknown) => !stale && setApps(e instanceof Error ? e : new Error(String(e))));
    read();
    const off = onAppsChanged(read);
    return () => {
      stale = true;
      off();
    };
  }, [again]);
  if (apps instanceof Error) return <Problem text={apps.message} retry={() => setAgain((n) => n + 1)} />;
  const shown = (apps ?? []).filter((a) => !removing.has(a.id)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <SkeletonReveal loading={!apps} skeleton={<RowsSkeleton />}>
      {!apps ? null : shown.length ? (
        <ul className={rowGrid} aria-label="Apps">
          {shown.map((a) => (
            <li key={a.id}>
              <Row media={<AppIcon name={a.name} icon={a.icon} appKey={a.key} />} name={a.name} line={snippet(a.description) ?? "App"} onClick={() => void launch(a.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="library" title="No apps yet" line="Apps you make or add are listed here." />
      )}
    </SkeletonReveal>
  );
}

function Files() {
  const { goFromHere } = useOpenApp(failed);
  const tree = useFiles();
  const files = useMemo(() => (tree && !(tree instanceof Error) ? tree.files.filter((f) => !f.home).sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || a.title.localeCompare(b.title)) : []), [tree]);
  if (tree instanceof Error) return <Problem text={tree.message} />;
  // Not empty until every host has answered.
  const loading = !tree || (!files.length && hostsThat(tree, "loading").length > 0);
  const away = hostsThat(tree, "unreachable");
  return (
    <>
      {away.length > 0 && <Problem text={`Some files aren't shown: ${away.map(hostLabel).join(", ")} didn't answer.`} />}
      <SkeletonReveal loading={loading} skeleton={<RowsSkeleton />}>
        {loading ? null : files.length ? (
          <ul className={rowGrid} aria-label="Files">
            {files.map((f) => (
              <li key={f.key}>
                <Row media={<AppIcon name={f.app.name} icon={f.app.icon} appKey={f.app.key} />} name={f.title} line={`${f.app.name} · ${fileLocation(f)}`} onClick={() => void openHomeFile(f).then(goFromHere(), failed)} />
              </li>
            ))}
          </ul>
        ) : (
          away.length === 0 && <Empty icon="file-01" title="No files yet" line="Files you make in your apps are listed here." />
        )}
      </SkeletonReveal>
    </>
  );
}

/** Where there is nothing to list yet: what would be here, and Create, the way to the first one. */
function Empty({ icon, title, line }: { icon: IconName; title: string; line: string }) {
  const add = useAddMenu();
  return (
    <section className="flex flex-col items-center gap-4 pt-18 text-center max-desk:pt-12">
      <span className="flex-none grid place-items-center size-10 rounded-md bg-muted text-ink-secondary">
        <Icon name={icon} size={20} />
      </span>
      <div className="flex flex-col gap-2 max-w-120">
        <h2 className="m-0 text-heading leading-heading font-medium">{title}</h2>
        <p className="m-0 text-muted-foreground text-balance">{line}</p>
      </div>
      <Button className="secondary" onClick={add.start}>
        Create
      </Button>
    </section>
  );
}

/** What went wrong, and the way to try again. */
const Problem = ({ text, retry }: { text: string; retry?: () => void }) => (
  <p className={errorLine} role="alert">
    {text}{" "}
    {retry && (
      <button type="button" className={ghostButton} onClick={retry}>
        Try again
      </button>
    )}
  </p>
);

/** The rows while they are read, in their own shape. */
const RowsSkeleton = () => (
  <ul className={rowGrid}>
    {[72, 96, 64, 88, 80, 104].map((w) => (
      <li key={w} className="flex items-center gap-3 py-1.5">
        <Skeleton width={40} height={40} radius={10} />
        <span className="flex flex-col gap-2">
          <Skeleton width={w} />
          <Skeleton width={w + 80} />
        </span>
      </li>
    ))}
  </ul>
);
