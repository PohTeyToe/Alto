import { Toasts, type Toast } from "appos-ui/kit";
import { useState } from "react";

export default function ToastsExample() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [offline, setOffline] = useState(false);
  const say = (toast: Omit<Toast, "id">) => setToasts([{ id: Date.now(), ...toast }]);
  // In an app this is useStatewire's `connection`.
  const reconnect = () => setOffline(false);
  return (
    <>
      <button type="button" className="outline-btn" onClick={() => say({ text: "Plan removed.", action: { label: "Undo", run: () => {} } })}>
        Say something
      </button>
      <button type="button" className="outline-btn" onClick={() => say({ text: "That picture is too large. Use one under 10 MB.", problem: true })}>
        Say what went wrong
      </button>
      <button type="button" className="outline-btn" onClick={() => setOffline(!offline)}>
        {offline ? "Go online" : "Go offline"}
      </button>
      <Toasts connection={offline ? { degraded: true, status: "retrying", reconnect } : { degraded: false, reconnect }} toasts={toasts} onClose={() => setToasts([])} />
    </>
  );
}
