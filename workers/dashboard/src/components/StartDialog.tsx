// New app (the header's plus): the dialog a new app starts from, after aiellie.apps' Apps (apps/apps/src/start.tsx).
// From scratch (Create app's name and icon), with the assistant (Developer's chat), or as a copy of an app this device
// has (a fork, lib/fork.ts). The other ways in, a URL, an app file, a local page and agents, are a row under them.
import { useEffect, useState } from "react";
import { listApps, type AppSummary } from "../lib/apps";
import { forkRefusal } from "../lib/fork";
import { AppIcon } from "./AppIcon";
import { IconButton } from "./Button";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";

export default function StartDialog({ onClose, onScratch, onAssistant, onCopy, more }: {
  onClose: () => void;
  onScratch: () => void;
  onAssistant: () => void;
  /** Forks the app, after its confirm: whether it was (false: cancelled). What went wrong is shown under the cards. */
  onCopy: (app: AppSummary) => Promise<boolean>;
  more: { icon: IconName; label: string; onClick: () => void }[];
}) {
  const [apps, setApps] = useState<AppSummary[]>();
  const [copying, setCopying] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stale = false;
    void listApps().then((all) => stale || setApps(all.filter((a) => !forkRefusal(a)).sort((a, b) => a.name.localeCompare(b.name))));
    return () => void (stale = true);
  }, []);
  /** Closes the dialog, then takes the way chosen. */
  const go = (way: () => void) => () => {
    onClose();
    way();
  };

  return (
    <Dialog className="new-app" dismissOnBackdrop onClose={onClose} aria-labelledby="new-app-title">
      <div className="new-app-scroll">
        <IconButton icon="cancel-01" label="Close" className="new-app-close" onClick={onClose} />
        <header className="new-app-head">
          <Icon name="add-01" />
          <h2 id="new-app-title">New app</h2>
        </header>
        <div className="new-app-tiles">
          <button type="button" onClick={go(onScratch)}>
            <Icon name="pencil-edit-02" />
            Start from scratch
          </button>
          <button type="button" onClick={go(onAssistant)}>
            <Icon name="sparkles" />
            Make it with the assistant
          </button>
        </div>
        <div className="new-app-more">
          {more.map((m) => (
            <button key={m.label} type="button" onClick={go(m.onClick)}>
              <Icon name={m.icon} />
              {m.label}
            </button>
          ))}
        </div>
        {!!apps?.length && (
          <>
            <h3 className="new-app-lead">
              <Icon name="git-fork" />
              Start with a copy of an app
            </h3>
            {problem && (
              <p className="new-app-problem" role="alert">
                {problem}
              </p>
            )}
            <ul className="new-app-cards">
              {apps.map((app) => (
                <li key={app.id}>
                  <button
                    type="button"
                    disabled={!!copying}
                    aria-busy={copying === app.id || undefined}
                    onClick={() => {
                      setCopying(app.id);
                      setProblem(undefined);
                      onCopy(app).then((made) => (made ? onClose() : setCopying(undefined)), (e: unknown) => {
                        setCopying(undefined);
                        setProblem(e instanceof Error ? e.message : String(e));
                      });
                    }}
                  >
                    <span className="new-app-card" aria-hidden>
                      <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
                    </span>
                    {app.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}
