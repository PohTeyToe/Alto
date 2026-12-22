import { Dialog } from "alto-ui/kit";
import { useRef, useState, type ReactNode } from "react";

/** A dialog's form: its fields, Cancel, and the main button, which waits for the file's answer. */
export function FormDialog({ title, about, action, ready, width, onClose, onSubmit, children }: { title: string; about?: string; action: string; ready: boolean; width?: number; onClose: () => void; onSubmit: () => Promise<boolean>; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const id = useRef(`form-${crypto.randomUUID()}`).current;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      about={about}
      width={width}
      foot={
        <>
          <button type="button" className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={id} className="solid-btn" disabled={!ready || busy}>
            {action}
          </button>
        </>
      }
    >
      <form
        id={id}
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          void onSubmit()
            .then((ok) => ok && onClose())
            .finally(() => setBusy(false));
        }}
      >
        {children}
      </form>
    </Dialog>
  );
}
