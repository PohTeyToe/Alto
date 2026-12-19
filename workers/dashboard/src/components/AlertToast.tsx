import { useEffect, useState } from "react";
import { IconButton } from "./Button";

/** What went wrong, for the person to act on: what happened, what it is about, and the way on. */
export interface Alert {
  title: string;
  detail?: string;
  action?: { label: string; run: () => void };
}

/**
 * An alert as a toast: at the top of the page, under the header, in the look of the chat's Set up AI card
 * (SettingsCard.tsx) and the kit's card toast (packages/ui/src/kit/kit.css .toast.is-card): Alto's mark, what happened
 * over what it is about, the way on, and Dismiss. It drops in, and fades up out where it was (styles.css .alert-toast).
 */
export function AlertToast({ alert, onClose }: { alert: Alert | null; onClose: () => void }) {
  // The last one stays drawn while it fades out.
  const [shown, setShown] = useState(alert);
  useEffect(() => {
    if (alert) return setShown(alert);
    const gone = setTimeout(() => setShown(null), 150);
    return () => clearTimeout(gone);
  }, [alert]);
  if (!shown) return null;
  return (
    <div className="alert-toast" role="alert" data-leaving={alert ? undefined : ""}>
      <img src="/icons/icon.svg" alt="" draggable={false} />
      <p>
        <span>{shown.title}</span>
        {shown.detail && <span>{shown.detail}</span>}
      </p>
      {shown.action && (
        <button
          type="button"
          className="alert-toast-act"
          onClick={() => {
            shown.action!.run();
            onClose();
          }}
        >
          {shown.action.label}
        </button>
      )}
      <IconButton label="Dismiss" icon="cancel-01" onClick={onClose} />
    </div>
  );
}
