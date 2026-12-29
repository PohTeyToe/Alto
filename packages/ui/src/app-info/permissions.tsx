import { DollarCircleIcon } from "@hugeicons/core-free-icons";
import { Fragment, useEffect, useRef, useState } from "react";
import { Icon, Item, Menu, SkeletonReveal } from "../kit";
import type { AppInfoProps } from "./index";
import { Fact, Facts, FactsSkeleton, mayIcon, Part, STATES } from "./parts";
import { permissionsOf, type AppPermission, type ListedApp } from "./says";

const custom = ({ limit, choices }: NonNullable<AppPermission["spend"]>) => choices.every((c) => c.limit !== limit);
/** What an app may use, and what the person answered. One is taken back here; allowing it is for Alto's own prompt, the next time the app asks. */
export function Permissions({ app, askLimit }: { app: ListedApp; askLimit: AppInfoProps["askLimit"] }) {
  const [read, setRead] = useState<AppPermission[]>();
  const [failed, setFailed] = useState<"read" | "change">();
  const here = useRef(true);
  const ask = async (op: Parameters<typeof permissionsOf>[1]) => {
    try {
      const now = await permissionsOf(app, op);
      if (here.current) (setRead(now), setFailed(undefined));
    } catch {
      if (here.current) setFailed(op === "read" ? "read" : "change");
    }
  };
  useEffect(() => {
    here.current = true;
    const again = () => void ask("read");
    again();
    // Alto's Settings, over this page, may have changed them.
    addEventListener("focus", again);
    return () => {
      here.current = false;
      removeEventListener("focus", again);
    };
  }, [app.key, app.version]);
  if (failed === "read" && !read)
    return (
      <Facts label="Permissions">
        <Fact name="Couldn't read its permissions">
          <button type="button" className="outline-btn" onClick={() => void ask("read")}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Permissions" count={read ? read.length : null}>
      <SkeletonReveal loading={!read} skeleton={<FactsSkeleton n={2} noted icons />}>
        {failed === "change" && <p role="alert">That wasn't saved. Try again.</p>}
        {!read?.length ? (
          <p>No permissions</p>
        ) : (
          <dl>
            {read.map(({ cap, name, detail, state, spend }) => (
              <Fragment key={name}>
              <Fact name={name} icon={mayIcon({ cap })} note={detail.split(/(?<=\.)\s/)[0]!.replace(/\.$/, "")}>
                {/* One that isn't here has nothing to take back yet. */}
                {state !== "unread" && !app.away ? (
                  <Menu
                    label={name}
                    align="end"
                    trigger={
                      <button type="button" className="outline-btn" aria-label={`${name}: ${STATES[state]}`}>
                        <span>{STATES[state]}</span>
                        <Icon name="chevron-down" size={14} />
                      </button>
                    }
                  >
                    {state === "granted" && <Item checked>{STATES.granted}</Item>}
                    <Item checked={state === "asks"} onSelect={() => state !== "asks" && void ask(`ask=${cap}`)}>
                      {STATES.asks}
                    </Item>
                    <Item checked={state === "denied"} onSelect={() => state !== "denied" && void ask(`off=${cap}`)}>
                      {STATES.denied}
                    </Item>
                  </Menu>
                ) : (
                  STATES[state]
                )}
              </Fact>
              {spend && (
                <Fact name={`${name} spend limit`} icon={DollarCircleIcon} note={spend.spent && `${spend.spent} spent today`}>
                  <Menu
                    label={`${name} spend limit`}
                    align="end"
                    trigger={
                      <button type="button" className="outline-btn" aria-label={`${name} spend limit: ${spend.label}`}>
                        <span>{spend.label}</span>
                        <Icon name="chevron-down" size={14} />
                      </button>
                    }
                  >
                    {spend.choices.map(({ limit, label }) => (
                      <Item key={label} checked={limit === spend.limit} onSelect={() => limit !== spend.limit && void ask(`limit=${limit ?? "none"}`)}>
                        {label}
                      </Item>
                    ))}
                    <Item checked={custom(spend)} onSelect={() => askLimit(custom(spend) ? String(spend.limit) : "", async (dollars) => setRead(await permissionsOf(app, `limit=${dollars}`)))}>
                      Custom
                    </Item>
                  </Menu>
                </Fact>
              )}
              </Fragment>
            ))}
          </dl>
        )}
      </SkeletonReveal>
    </Part>
  );
}
