// New, in a panel beside an app's start page (start-pane.tsx): the file's name, and where it is kept, where there is a
// choice of it: the hosts there are, and in the cloud a folder. With no name and no folder it is what New makes
// anywhere (files/create.ts newOf), a draft for an app whose files start as one.
import { useId, useState } from "react";
import { Button } from "../../components/button";
import { HostIcon } from "../../components/glyph";
import { Icon } from "../../components/icon";
import { Menu, MenuItem } from "../../components/menu";
import type { InstalledApp } from "../records/model";
import { startsAsDraft } from "../../files/drafts/drafts";
import type { NewFileAt } from "../../files/create";
import { isServerHost } from "../../runtime/live-workers/hosts";
import { CLOUD } from "../../lib/live-workers/model";
import { lastPlace } from "../../files/picker/picker";
import { DEVICE, hostInSentence, hostLabel } from "../../files/location";

const label = "text-ui leading-ui text-kit-ink-2";
/** The kit's field (packages/ui/src/kit/kit.css .field). Larger words for a finger, or an iPhone enlarges the page around it. */
const field = "flex items-center gap-2 w-full h-8 min-w-0 m-0 py-0 px-[9px] border-0 rounded-[10px] bg-kit-surface text-kit-ink text-ui leading-ui [font-family:inherit] font-normal text-left outline-none [box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--fg)_12%,transparent)] pointer-coarse:text-[length:16px]";

/** `hosts`: where it can be kept, the likeliest first; this device alone for an app that keeps none elsewhere. */
export function NewFilePanel({ app, hosts, folders, busy, onMake }: { app: InstalledApp; hosts: string[]; folders: { id: string; path: string }[]; busy: boolean; onMake: (at: NewFileAt) => void }) {
  const group = useId();
  const [name, setName] = useState("");
  const [host, setHost] = useState(() => (app.placement === "server" ? hosts.find(isServerHost) : undefined) ?? hosts[0]!);
  const [picked, setFolder] = useState(() => lastPlace(app.bundleId)?.folder ?? "");
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  // The last one may be gone since.
  const folder = folders.find((f) => f.id === picked);
  // Only the cloud and this device name a file as it is made; another host names it after its app.
  const named = host === CLOUD || host === DEVICE;
  return (
    <form
      className="px-2 pt-1 flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onMake({ host, folder: host === CLOUD ? (folder?.id ?? "") : "", name: named ? name.trim() : "" });
      }}
    >
      {named && (
        <label className="flex flex-col gap-1.5">
          <span className={label}>Name</span>
          <input autoFocus type="text" className={`${field} placeholder:text-kit-ink-2`} placeholder={host === CLOUD && !folder && startsAsDraft(app) ? "Untitled" : app.name} maxLength={120} autoComplete="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      {hosts.length > 1 ? (
        <section className="flex flex-col gap-1.5" aria-labelledby={group}>
          <h3 id={group} className={`m-0 font-normal ${label}`}>Keep it on</h3>
          <div role="radiogroup" aria-labelledby={group} className="-mx-2 flex flex-col">
            {hosts.map((h) => (
              <label key={h} className="relative flex items-center gap-2.5 h-8 px-2 rounded-[10px] text-ui leading-ui cursor-pointer hover:bg-kit-hover has-focus-visible:bg-kit-hover">
                <input type="radio" className="absolute opacity-0 pointer-events-none" name={group} checked={h === host} onChange={() => setHost(h)} />
                <HostIcon host={h} size={16} />
                <span className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{hostLabel(h)}</span>
                {h === host && <Icon name="tick-02" size={16} />}
              </label>
            ))}
          </div>
        </section>
      ) : (
        <p className={`m-0 flex items-center gap-2 ${label}`}>
          <HostIcon host={host} size={16} />
          Kept on {hostInSentence(host)}
        </p>
      )}
      {host === CLOUD && folders.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span id={`${group}-folder`} className={label}>Folder</span>
          <button type="button" className={`${field} cursor-pointer [&:is(:hover,:focus-visible,[aria-expanded='true'])]:bg-kit-hover`} aria-labelledby={`${group}-folder ${group}-at`} aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
            <Icon name="folder-01" size={16} />
            <span id={`${group}-at`} className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{folder?.path ?? "Top of your files"}</span>
            <Icon name="arrow-down-01" size={14} />
          </button>
          {menu && (
            <Menu label="Folder" anchor={menu} align="start" onClose={() => setMenu(null)}>
              <MenuItem checked={!folder} onClick={() => setFolder("")}>
                Top of your files
              </MenuItem>
              {folders.map((f) => (
                <MenuItem key={f.id} checked={f === folder} onClick={() => setFolder(f.id)}>
                  {f.path}
                </MenuItem>
              ))}
            </Menu>
          )}
        </div>
      )}
      {app.placement === "server" && !isServerHost(host) && (
        <p className={`m-0 ${label}`}>
          {app.name} works best on a server. Agents reach it only while {host === DEVICE ? "this device" : hostInSentence(host)} is awake.
        </p>
      )}
      <Button type="submit" disabled={busy}>Create</Button>
    </form>
  );
}
