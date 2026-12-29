import { PackageIcon } from "@hugeicons/core-free-icons";
import { useEffect, useState, type ReactNode } from "react";
import { Icon, SkeletonReveal } from "../kit";
import { logoOf } from "./logos";
import { AppPicture, connectsBy, DOES, Fact, Facts, FactsSkeleton, Part, ThingsSkeleton } from "./parts";
import { connectionsOf, dependenciesOf, eventsKnown, readTools, toolCount, toolName, toolsKnown, toolWords, type AppConnection, type ListedApp } from "./says";
import { eventIcon, toolIcon } from "./tool-icons";

/** The packages an app is built with, each with its logo and version. */
export function Dependencies({ app }: { app: ListedApp }) {
  const [read, setRead] = useState<Awaited<ReturnType<typeof dependenciesOf>> | "failed">();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    void dependenciesOf(app).then(
      (now) => !gone && setRead(now),
      () => !gone && setRead("failed"),
    );
    return () => {
      gone = true;
    };
  }, [app.key, app.version, tries]);
  if (read === "failed")
    return (
      <Facts label="Dependencies">
        <Fact name="Couldn't read its dependencies">
          <button type="button" className="outline-btn" onClick={() => (setRead(undefined), setTries(tries + 1))}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Dependencies" count={!read ? null : read === "unlisted" ? undefined : read.length}>
      <SkeletonReveal loading={!read} skeleton={<ThingsSkeleton />}>
        {read === "unlisted" ? (
          <p>This version doesn't list them</p>
        ) : !read?.length ? (
          <p>No dependencies</p>
        ) : (
          <ul>
            {read.map(({ name, version }) => {
              const logo = logoOf(name);
              return (
                <li key={name}>
                  {logo ? <img className="about-logo" src={logo} alt="" width={18} height={18} draggable={false} /> : <Icon name={PackageIcon} size={18} />}
                  <span>{name}</span>
                  <small>{version}</small>
                </li>
              );
            })}
          </ul>
        )}
      </SkeletonReveal>
    </Part>
  );
}

/** What an app uses outside itself: other apps, each a press away, then accounts, servers and websites. */
export function Connections({ app, onApp }: { app: ListedApp; onApp: (key: string) => void }) {
  const [read, setRead] = useState<AppConnection[] | "failed">();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    const load = () =>
      void connectionsOf(app).then(
        (now) => !gone && setRead(now),
        () => !gone && setRead((had) => (Array.isArray(had) ? had : "failed")),
      );
    load();
    // An account connected in Alto's Settings, over this page, shows here.
    addEventListener("focus", load);
    return () => {
      gone = true;
      removeEventListener("focus", load);
    };
  }, [app.key, app.version, tries]);
  if (read === "failed")
    return (
      <Facts label="Connections">
        <Fact name="Couldn't read its connections">
          <button type="button" className="outline-btn" onClick={() => (setRead(undefined), setTries(tries + 1))}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Connections" count={read ? read.length : null}>
      <SkeletonReveal loading={!read} skeleton={<ThingsSkeleton />}>
        {!read?.length ? (
          <p>No connections</p>
        ) : (
          <ul>
            {read.map(({ kind, name, detail, key, icon }) => (
              <li key={`${kind}:${key ?? name}:${detail}`}>
                {kind === "app" ? (
                  <button type="button" className="about-file" onClick={() => onApp(key!)}>
                    <AppPicture app={{ name, icon }} size={18} />
                    <span>{name}</span>
                    <small>{detail}</small>
                  </button>
                ) : (
                  <>
                    <Icon name={connectsBy({ kind, name, detail })} size={18} />
                    <span>{name}</span>
                    <small>{detail}</small>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </SkeletonReveal>
    </Part>
  );
}

/** What agents can do with a file, through its app, and what it tells them of as it happens. `children`: what goes between the two. */
export function Tools({ app, can, children }: { app: ListedApp; /** Alto says them here. */ can: boolean; children?: ReactNode }) {
  const [tools, setTools] = useState(() => toolsKnown(app));
  useEffect(() => {
    if (!can || tools) return;
    let gone = false;
    void readTools(app).then(
      (read) => !gone && setTools(read),
      () => !gone && setTools([]),
    );
    return () => {
      gone = true;
    };
  }, [can, app, tools]);
  if (!can) return children;
  const events = eventsKnown(app);
  const unread = toolCount(app) === null;
  return (
    <>
      <Part label="Tools" count={!tools ? null : unread ? undefined : tools.length}>
        {tools?.length !== 0 && <p>What agents can do in {app.name}</p>}
        <SkeletonReveal loading={!tools} skeleton={<FactsSkeleton n={3} noted icons />}>
          {tools && tools.length > 0 ? (
            <dl>
              {tools.map((t) => (
                <Fact key={t.name} name={toolName(t)} icon={toolIcon(t)} note={toolWords(t)}>
                  {t.does && DOES[t.does]}
                </Fact>
              ))}
            </dl>
          ) : (
            <p>{unread ? "Couldn't be read" : "No tools"}</p>
          )}
        </SkeletonReveal>
      </Part>
      {children}
      <Part label="Events" count={!tools ? null : unread ? undefined : events.length}>
        {events.length > 0 && <p>What {app.name} tells agents of</p>}
        <SkeletonReveal loading={!tools} skeleton={<FactsSkeleton n={1} noted icons />}>
          {events.length > 0 ? (
            <dl>
              {events.map((e) => (
                <Fact key={e.name} name={toolName(e)} icon={eventIcon(e)} note={toolWords(e)} />
              ))}
            </dl>
          ) : (
            <p>{unread ? "Couldn't be read" : "No events"}</p>
          )}
        </SkeletonReveal>
      </Part>
    </>
  );
}
