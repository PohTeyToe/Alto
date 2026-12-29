import { useContext, useState } from "react";
import { ghostButton } from "../../components/button";
import { SettingsRow } from "alto-ui/kit/settings";
import { Icon } from "../../components/icon";
import { HoverPreview } from "alto-ui/hover-preview";
import { type AppSummary } from "../records/model";
import { releaseLabel } from "../../../../../packages/app-bundle/src/swbn/release";
import type { UpdateMode } from "../../../../../packages/app-bundle/src/swbn/updates";
import { aheadOfFeed, channelOptions, currentChannel, feedUrl, updateMode, updateStatus } from "../updates/feed";
import { checkForUpdate, setChannel, setUpdateMode } from "../updates/check";
import { installUpdate } from "../updates/now";
import { previewPanel } from "../../components/looks";
import { InPanel, aboutRow, Pick, Fact, Facts, Address, when } from "./parts";

// Updates

const MODES: { value: UpdateMode; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "ask", label: "Ask first" },
  { value: "off", label: "Off" },
];

/** Where the app's builds come from, for an app that names an update manifest: how they are installed, the channel, and how the last check went. In a panel the check and the update are at its foot (AppUpdatesPanel). */
export function Updates({ app }: { app: AppSummary }) {
  const alone = useContext(InPanel);
  const [busy, setBusy] = useState(false);
  const u = app.updates;
  const status = updateStatus(app);
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    void fn().finally(() => setBusy(false));
  };
  return (
    <section>
      {!alone && (
        <h4>
          Updates
          {/* The button isn't disabled as it checks: that would take the focus and the pointer from it, and the preview with them. */}
          <HoverPreview
            label="Check for updates"
            pressShows
            className={`${previewPanel} [&_p]:mt-0.5 [&_p]:mx-0 [&_p]:mb-0 [&_p]:text-muted-foreground`}
            content={
              <div role="status">
                <strong>{busy ? "Checking" : "Check for updates"}</strong>
                {u?.lastCheck && <p>Last checked {when(u.lastCheck)}</p>}
                {!busy && <p>{u?.lastError ? "Check failed." : status ?? (u?.lastCheck ? "Up to date." : "Not checked yet.")}</p>}
              </div>
            }
          >
            <button type="button" aria-label="Check for updates" aria-busy={busy} aria-disabled={busy} onClick={() => busy || run(() => checkForUpdate(app.id, { manual: true }))}>
              <Icon name="refresh" />
            </button>
          </HoverPreview>
        </h4>
      )}
      <Facts>
        <Fact label="Install updates">
          <Pick label="Install updates" value={updateMode(app)} choices={MODES} onPick={(mode) => void setUpdateMode(app.id, mode)} />
        </Fact>
        <ChannelPicker app={app} run={run} busy={busy} />
        <Fact label="Feed">
          <Address>{feedUrl(app)!}</Address>
        </Fact>
        {alone && (
          <SettingsRow
            label={u?.lastError ? "Check failed" : u?.lastCheck ? (status ? "Checked" : "Up to date") : "Not checked yet"}
            about={
              <span role="status">
                {status && <span className={`block ${status === u?.lastError ? "text-danger" : ""}`}>{status}</span>}
                {u?.lastCheck && `Last checked ${when(u.lastCheck)}`}
              </span>
            }
          >
            {null}
          </SettingsRow>
        )}
        {alone && u?.updated && (
          <Fact long label={`Updated to ${releaseLabel(u.updated)}`}>
            {u.updated.from || u.updated.fromBuild !== undefined ? `From ${releaseLabel({ version: u.updated.from, build: u.updated.fromBuild })}, on ` : "On "}
            {when(u.updated.at)}
          </Fact>
        )}
      </Facts>
      {!alone && (status || u?.updated) && (
        <div className={aboutRow}>
          <span>
            {status && (
              <span className={status === u?.lastError ? "about-wrong text-danger" : undefined} role="status">
                {status}
              </span>
            )}
            {u?.updated && (
              <small>
                Updated to {releaseLabel(u.updated)}
                {u.updated.from || u.updated.fromBuild !== undefined ? ` from ${releaseLabel({ version: u.updated.from, build: u.updated.fromBuild })}` : ""} on{" "}
                {new Date(u.updated.at).toLocaleString()}.
              </small>
            )}
          </span>
          {u?.available && (
            <button type="button" className={ghostButton} disabled={busy} onClick={() => run(() => installUpdate(app.id))}>
              Update to {releaseLabel(u.available)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const CUSTOM = "custom";

/**
 * The channel picker: the channels the manifest declares (stable is
 * alto.update), plus "Custom feed URL" for development. Every feed goes
 * through the same URL rules and install checks.
 */
function ChannelPicker({ app, run, busy }: { app: AppSummary; run: (fn: () => Promise<unknown>) => void; busy: boolean }) {
  const selected = currentChannel(app);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(app.updates?.customFeed ?? "");
  const showUrl = editing || selected === CUSTOM;
  const named = selected === CUSTOM ? "this feed" : selected[0].toUpperCase() + selected.slice(1);
  const alone = useContext(InPanel);
  const ahead = aheadOfFeed(app) && `You'll stay on ${releaseLabel(app)} until ${named} has a newer build.`;
  const choices = [...channelOptions(app).map((o) => ({ value: o.name, label: o.name[0].toUpperCase() + o.name.slice(1) })), { value: CUSTOM, label: "Custom feed URL" }];
  return (
    <>
      <Fact label="Channel" about={!editing && ahead}>
        <Pick
          label="Channel"
          value={editing ? CUSTOM : selected}
          choices={choices}
          disabled={busy}
          onPick={(value) => {
            setEditing(value === CUSTOM);
            if (value !== CUSTOM) run(() => setChannel(app.id, { channel: value }));
          }}
        />
      </Fact>
      {!editing && !alone && ahead && (
        <dd className="col-start-2 @max-[560px]:col-start-1 text-muted-foreground" role="status">
          {ahead}
        </dd>
      )}
      {showUrl && (
        <Fact label="Feed URL">
          {/* Another feed's address, and what takes it. */}
          <form
            className="about-feed flex flex-1 gap-2 min-w-0 [&_input]:flex-1 [&_input]:min-w-0 [&_input]:h-7 [&_input]:py-0 [&_input]:px-3 [&_input]:border-0 [&_input]:rounded-[10px] [&_input]:outline-none [&_input]:bg-(color:--start-tile) [&_input]:text-inherit [&_input]:[font-family:inherit] [&_input]:text-[length:inherit] [&_input]:[font-weight:inherit] [&_input]:[font-style:inherit] [&_input]:leading-[inherit] pointer-coarse:[&_input]:text-[length:16px]"
            onSubmit={(e) => {
              e.preventDefault();
              setEditing(false);
              run(() => setChannel(app.id, { customFeed: url }));
            }}
          >
            <input type="url" aria-label="Feed URL" placeholder="https://example.com/app/updates.json" value={url} onChange={(e) => setUrl(e.target.value)} required />
            <button className={ghostButton} disabled={busy}>
              Use feed
            </button>
          </form>
        </Fact>
      )}
    </>
  );
}
