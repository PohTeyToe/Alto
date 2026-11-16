import { useEffect, useRef, useState } from "react";
import { notifications, signIn, signOut, useAccount } from "../lib/cloud";

type Notice = Awaited<ReturnType<typeof notifications>>[number];

/**
 * The header's account control: "Sign in" (assistant-ui accounts), or the
 * person's initial, which opens their appOS ID (what others add to rooms),
 * the notifications apps sent them, and Sign out. Hidden where the cloud is
 * not available (the Vite dev server).
 */
export function AccountButton() {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<Notice[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    void notifications().then(setNotes, () => setNotes([]));
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("pointerdown", close);
    return () => removeEventListener("pointerdown", close);
  }, [open]);

  if (account.status === "loading" || account.status === "unavailable") return null;
  if (account.status === "signed-out") {
    return (
      <button className="account-signin ghost" onClick={() => signIn()}>
        Sign in
      </button>
    );
  }
  const { user } = account;
  const label = user.name ?? user.email ?? "Account";
  return (
    <div className="account" ref={ref}>
      <button
        className="account-button"
        aria-label={`Account: ${label}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {user.image ? <img src={user.image} alt="" /> : <span>{label.slice(0, 1).toUpperCase()}</span>}
      </button>
      {open && (
        <div className="account-menu" role="dialog" aria-label="Account">
          <p className="account-name">{label}</p>
          {user.email && user.name && <p className="account-email">{user.email}</p>}
          <p className="account-label">Your appOS ID</p>
          <p className="account-id">
            <code data-testid="appos-id">{user.id}</code>
            <button className="ghost" onClick={() => void navigator.clipboard.writeText(user.id)}>
              Copy
            </button>
          </p>
          <p className="account-label">Notifications</p>
          {notes === null ? (
            <p className="account-empty">Loading…</p>
          ) : notes.length === 0 ? (
            <p className="account-empty">None yet.</p>
          ) : (
            <ul className="account-notes">
              {notes.slice(0, 8).map((n) => (
                <li key={`${n.at}-${n.title}`}>
                  <strong>{n.title}</strong>
                  {n.body && <span>{n.body}</span>}
                </li>
              ))}
            </ul>
          )}
          <button className="ghost account-signout" onClick={() => void signOut().then(() => setOpen(false))}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
