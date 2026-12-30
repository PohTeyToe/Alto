import { useEffect, useState } from "react";
import type { InstalledApp } from "../../apps/records/model";
import { buildFiles } from "../dev-apps";
import { appBytes } from "../../apps/bundles/bytes";
import { NO_FLUSH } from "./editor";
import { devEmpty, DevCode } from "./code";

type FilesRead = { build: string | undefined; files: ReturnType<typeof buildFiles> };

/**
 * The files AppCode read of each app, by its id, while the build is the same: shown again, they aren't read again. The
 * last FILES_KEPT apps shown only, as appBytes keeps a few bundles (apps/bundles/bytes.ts): the one shown longest ago goes first.
 */
const filesRead = new Map<string, FilesRead>();

const FILES_KEPT = 8;

/** An app's files read before, now the last shown. */
function filesKept(id: string): FilesRead | undefined {
  const kept = filesRead.get(id);
  if (kept) {
    filesRead.delete(id);
    filesRead.set(id, kept);
  }
  return kept;
}

function keepFiles(id: string, read: FilesRead) {
  filesRead.delete(id);
  filesRead.set(id, read);
  while (filesRead.size > FILES_KEPT) filesRead.delete(filesRead.keys().next().value!);
}

/**
 * An installed app's code: the files of the build it runs (its stored bundle, or the one its host serves, checked as
 * appBytes checks it), to read. They are its publisher's and as built; Fork to Drafts makes a copy to edit. Developer
 * shows it, and App info's Sandbox, whose one skeleton stands for it until `onRead` says the files are
 * read (or couldn't be).
 */
export function AppCode({ app, onRead }: { app: InstalledApp; onRead?: () => void }) {
  const build = app.bundleHash ?? app.hash;
  const kept = filesKept(app.id);
  const [code, setCode] = useState<ReturnType<typeof buildFiles> | Error | undefined>(() => (kept && kept.build === build ? kept.files : undefined));
  useEffect(() => {
    const was = filesRead.get(app.id);
    // Read before, of this build (App info's Code side shown again): as it was, at once.
    if (was && was.build === build) {
      setCode(was.files);
      onRead?.();
      return;
    }
    let stale = false;
    setCode(undefined);
    void appBytes(app)
      .then((bytes) => buildFiles(new Uint8Array(bytes)))
      .then(
        (read) => {
          keepFiles(app.id, { build, files: read });
          if (!stale) setCode(read);
        },
        (e: unknown) => !stale && setCode(e instanceof Error ? e : new Error(String(e))),
      )
      .finally(() => !stale && onRead?.());
    return () => {
      stale = true;
    };
    // The build it runs: an update is another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id, build]);
  if (code instanceof Error) {
    return (
      <div className={devEmpty} role="alert">
        <b>Its files couldn&apos;t be read</b>
        <span>{code.message}</span>
      </div>
    );
  }
  return code ? <DevCode key={build} app={{ id: app.id, name: app.name, ...code }} flush={NO_FLUSH} onApp={() => {}} readOnly /> : null;
}
