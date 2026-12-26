// The explore page's directory, after the design system's Explore and Catalog: a title, then every app the store lists
// (./store-apps.ts) by name, as catalog rows under their categories. A press on one opens its details in a
// sheet (AppDetails.tsx). Search is in the bar above (Explore.tsx).
import type { ReactNode } from "react";
import type { App } from "./AppDetails";
import { AppIcon } from "./AppIcon";
import { IconButton, ListRow } from "./ds";
import type { Strings } from "./strings";
import { STORE_NAME } from "../src/name";

/** `open`: where an app's add button goes (Home, or sign-in first: the store is in Home; Explore.tsx open). `onDetails`: its row was pressed. `added`: whether an app is the person's already: its button is a tick, and opens it. */
type Shows = { t: Strings; open: (app: App) => void; onDetails: (app: App) => void; added: (app: App) => boolean; /** An app is being added: its button waits. */ adding: (app: App) => boolean; /** An app's details open beside the page, and not over it: whose are, by its DID. */ beside?: { open?: string } };

/**
 * `apps`: what is listed. `end`: a button at the end of the title's row (the shell's page has its search there).
 * `catalog`: where the list itself is, as data, linked under the apps, for whoever may read it.
 */
export function Apps({ apps, end, catalog, ...shows }: Shows & { apps: App[]; end?: ReactNode; catalog?: string }) {
  const { t } = shows;
  const sorted = [...apps].sort((a, b) => a.name.localeCompare(b.name));
  const shelves = [
    ...Object.entries(t.categories).map(([key, label]) => ({ key, label, apps: sorted.filter((app) => app.category === key) })),
    { key: "other", label: t.catOther, apps: sorted.filter((app) => !Object.hasOwn(t.categories, app.category)) },
  ].filter((shelf) => shelf.apps.length > 0);
  return (
    <div className="ex-explore" data-deploy-check="explore">
      <header className="ex-explore-head">
        <div className="ex-explore-intro">
          <h1>{STORE_NAME}</h1>
          <p>{t.exploreText}</p>
        </div>
        {end}
      </header>
        <div className="ex-explore-shelves">
          {shelves.map(({ key, ...shelf }) => (
            <Rows key={key} id={`ex-apps-${key}`} {...shelf} {...shows} />
          ))}
          {/* The list itself, as the file Alto reads it from. */}
          {catalog && (
            <p className="ex-catalog">
              <a href={catalog} target="_blank" rel="noreferrer">
                catalog.json
              </a>
            </p>
          )}
        </div>
    </div>
  );
}

/** Apps under a heading. */
function Rows({ id, label, apps, ...shows }: Shows & { id: string; label: string; apps: App[] }) {
  return (
    <section className="ex-explore-section" aria-labelledby={id}>
      <h2 id={id}>{label}</h2>
      <ul className="ex-rows">
        {apps.map((app) => (
          <Row key={app.did} app={app} {...shows} />
        ))}
      </ul>
    </section>
  );
}

/** One app: the design system's ListRow, its icon as the media. The whole row opens its details, but for its button. */
function Row({ app, t, open, onDetails, beside, added, adding }: Shows & { app: App }) {
  const button = app.soon ? null : added(app) ? (
    <IconButton icon="tick-02" iconSize={18} label={`${t.added}: ${app.name}`} onClick={() => open(app)} />
  ) : (
    <IconButton icon="add-01" iconSize={18} disabled={adding(app)} label={`${t.add} ${app.name}`} onClick={() => open(app)} />
  );
  return (
    <li className="ex-row">
      <button type="button" className="ex-row-open" aria-label={app.name} {...(beside ? { "aria-expanded": beside.open === app.did } : { "aria-haspopup": "dialog" as const })} onClick={() => onDetails(app)} />
      <ListRow title={app.name} description={app.description} media={<AppIcon name={app.name} {...(app.icon && { icon: app.icon })} size={36} />} action={app.team ? <span className="ex-row-end"><span className="ex-app-soon">Team</span>{button}</span> : button} />
    </li>
  );
}
