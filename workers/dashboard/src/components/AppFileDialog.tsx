import { useRef } from "react";
import { isIos } from "../lib/pwa";
import { Dialog, dialogActions } from "./Dialog";
import { FileInput } from "./FileInput";

const KINDS = {
  app: { heading: "Add an app file", accept: [".wbn"], prompt: "Drag and drop an app file here", hint: "A .wbn file" },
  /** Developer's "Zip file…": an app's files, which become a draft. */
  zip: { heading: "Add a zip file", accept: [".zip"], prompt: "Drag and drop a zip file here", hint: "A .zip of an app's files: it becomes a draft" },
};

/**
 * Add's "App file…": a place to drop a .wbn, or pick one (or another `kind` of file). iOS greys out files
 * whose type it doesn't know when `accept` lists custom extensions, so there it takes any file and the caller checks
 * it (installFromFile, zipToDraft).
 */
export default function AppFileDialog({ onClose, onFile, kind: which = "app" }: { onClose: () => void; onFile: (file: File) => void; kind?: keyof typeof KINDS }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const kind = KINDS[which];
  return (
    // Sheets: Trash, confirm, Create app and Open by URL (HomeSheets.tsx).
    <Dialog ref={dialog} className="sheet [--dialog-width:420px] [&>form:not(.dialog-actions)]:mt-5" dismissOnBackdrop onClose={onClose} heading={kind.heading}>
      <FileInput
        accept={isIos() ? undefined : kind.accept}
        prompt={kind.prompt}
        hint={kind.hint}
        onFile={(file) => {
          onFile(file);
          dialog.current?.close();
        }}
      />
      <div className={dialogActions}>
        <button type="button" className="ghost h-7 inline-flex items-center py-0 px-2.5 border border-transparent font-normal no-underline rounded-full hover:text-foreground hover:bg-hover bg-muted text-inherit [&:hover:not(:disabled)]:bg-muted [&:hover:not(:disabled)]:[box-shadow:inset_0_0_0_100vmax_var(--hover)]" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
