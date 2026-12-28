import { Add01Icon, Delete02Icon, Download01Icon, Folder01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { alto, type AppFile } from "@alto-os/sdk";
import { AppName, useAppName } from "alto-ui/app-name";
import { errorText } from "alto-ui/error-text";
import type { HerePerson } from "alto-ui/here";
import { Dialog, Icon, Item, Line, Menu, SharePill, Sub, TextField } from "alto-ui/kit";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

type Open = { file: string; canEdit: boolean; people: HerePerson[]; run: (work: () => Promise<unknown>) => Promise<boolean>; download: () => void };

export function Bar({ open, left, right }: { open?: Open; left?: ReactNode; right?: ReactNode }) {
  return (
    <header className="bar">
      <div className="bar-side">
        {open ? (
          <NameMenu {...open} />
        ) : (
          <h1 className="pill is-words">
            <img src="/icon.svg" alt="" />
            <span><AppName /></span>
          </h1>
        )}
        {left}
      </div>
      {open && (
        <div className="bar-side">
          {!open.canEdit && (
            <p className="pill is-words">
              <span>View only</span>
            </p>
          )}
          {right}
          <SharePill people={open.people} onShare={() => void open.run(() => alto.share(open.file))} />
        </div>
      )}
    </header>
  );
}

function NameMenu({ file, download, canEdit, run }: Open) {
  const app = useAppName();
  /** The person's files of this app, this one among them once it is saved. */
  const [files, setFiles] = useState<AppFile[]>([]);
  const load = useCallback(() => void alto.files.list().then(setFiles, () => {}), []);
  useEffect(load, [load]);
  const mine = files.find((one) => one.actor === file);
  const name = mine?.name ?? app;
  const [naming, setNaming] = useState(false);
  return (
    <>
      <h1 className="sr-only">{name}</h1>
      <Menu
        label={name}
        width={200}
        onOpenChange={(open) => open && load()}
        trigger={
          <button type="button" className="pill is-words pill-name" aria-label={name}>
            <img src="/icon.svg" alt="" />
            <span>{name}</span>
            <Icon name="chevron-down" />
          </button>
        }
      >
        <Item icon={Add01Icon} onSelect={() => void run(() => alto.newLiveFile())}>
          New
        </Item>
        {files.length > 0 && (
          <Sub icon={Folder01Icon} label="Open" width={220}>
            {files.map((one) => (
              <Item key={one.address} checked={one === mine} onSelect={() => void (one !== mine && run(() => alto.files.open(one.address)))}>
                {one.name}
              </Item>
            ))}
          </Sub>
        )}
        <Line />
        {canEdit && mine && (
          <Item icon={PencilEdit02Icon} onSelect={() => setNaming(true)}>
            Rename
          </Item>
        )}
        <Item icon={Download01Icon} onSelect={download}>
          Download design
        </Item>
        {mine && (
          <>
            <Line />
            <Item icon={Delete02Icon} danger onSelect={() => void run(() => alto.files.delete(mine.address, { from: mine.name }))}>
              Delete
            </Item>
          </>
        )}
      </Menu>
      {mine && naming && <Rename file={mine} onClose={() => (setNaming(false), load())} />}
    </>
  );
}

function Rename({ file, onClose }: { file: AppFile; onClose: () => void }) {
  const [name, setName] = useState(file.name);
  const [error, setError] = useState<string>();
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || name.trim() === file.name) return onClose();
    alto.files.rename(file.address, name.trim(), { from: file.name }).then(onClose, (e: unknown) => setError(errorText(e)));
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Rename"
      foot={
        <>
          <button type="button" className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="rename" className="solid-btn">
            Save
          </button>
        </>
      }
    >
      <form id="rename" onSubmit={save}>
        <TextField label="Name" value={name} error={error} onChange={(e) => (setName(e.target.value), setError(undefined))} />
      </form>
    </Dialog>
  );
}
