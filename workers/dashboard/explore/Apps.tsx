// The explore page's directory, after the design system's Explore and Catalog: a title, then a tab per kind of thing
// (apps, docs, demos), its items as catalog rows. Search is in the bar above (Explore.tsx).
// Apps come first: every app the App Store lists (./store-apps.ts) in one list, by name. A press on one opens its details
// in a sheet (AppDetails.tsx).
import type { ReactNode } from "react";
import type { App } from "./AppDetails";
import { AppIcon } from "./AppIcon";
import { IconButton, ListRow, Tabs } from "./ds";
import type { Strings } from "./strings";

/** `open`: where an app's add button goes (Home, or sign-in first: the store is in Home; Explore.tsx open). `onDetails`: its row was pressed. `added`: whether an app is the person's already: its button is a tick, and opens it. */
type Shows = { t: Strings; open: (app: App) => void; onDetails: (app: App) => void; added: (app: App) => boolean };

export type Tab = "apps" | "docs" | "demos";

/** `apps`: what is listed. `tab`, `onTab`: which of the three is shown. `docs`, `demos`: what the tabs after Apps show. `end`: a button at the end of the tabs' row (the shell's page has its search there). */
export function Apps({ apps, tab, onTab, docs, demos, end, ...shows }: Shows & { apps: App[]; tab: Tab; onTab: (tab: Tab) => void; docs: ReactNode; demos: ReactNode; end?: ReactNode }) {
  const { t } = shows;
  const tabs = (
    <Tabs
      label={t.explore}
      items={[
        { value: "apps", label: t.apps },
        { value: "docs", label: t.docs },
        { value: "demos", label: t.demos },
      ]}
      value={tab}
      onChange={(value) => onTab(value as Tab)}
    />
  );
  return (
    <div className="ex-explore" data-deploy-check="explore">
      <header className="ex-explore-head">
        <div className="ex-explore-intro">
          <h1>{t.explore}</h1>
          <p>{t.exploreText}</p>
        </div>
        {end ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            {tabs}
            {end}
          </div>
        ) : (
          tabs
        )}
      </header>
      {tab === "docs" ? (
        docs
      ) : tab === "demos" ? (
        demos
      ) : (
        <ul className="ex-rows" aria-label={t.apps}>
          {[...apps]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((app) => (
              <Row key={app.name} app={app} {...shows} />
            ))}
        </ul>
      )}
    </div>
  );
}

/** One app: the design system's ListRow, its icon as the media. The whole row opens its details, but for its button. */
function Row({ app, t, open, onDetails, added }: Shows & { app: App }) {
  const action = app.soon ? null : added(app) ? (
    <IconButton icon="tick-02" iconSize={18} label={`${t.added}: ${app.name}`} onClick={() => open(app)} />
  ) : (
    <IconButton icon="add-01" iconSize={18} label={`${t.add} ${app.name}`} onClick={() => open(app)} />
  );
  return (
    <li className="ex-row">
      <button type="button" className="ex-row-open" aria-label={app.name} aria-haspopup="dialog" onClick={() => onDetails(app)} />
      <ListRow title={app.name} description={app.description} media={<AppIcon name={app.name} {...(app.icon && { icon: app.icon })} size={36} />} action={action} />
    </li>
  );
}
