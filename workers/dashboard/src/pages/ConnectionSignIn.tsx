import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { finishSignIn } from "../lib/connections-account";

/**
 * /settings/connections: where a custom connection's own server sends the sign-in window back (Alto's Add connection
 * dialog opened it). It adds the connection, tells the dialog's window, and closes.
 */
export function ConnectionSignIn() {
  const location = useLocation();
  const [done, setDone] = useState<{ ok: boolean; message: string }>();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void finishSignIn(new URLSearchParams(location.search)).then((r) => {
      setDone(r);
      if (r.ok) window.close();
    });
  }, [location.search]);
  return (
    <div className="page w-full max-w-180 my-0 mx-auto py-12 px-4 settings [&_h1]:mt-0 [&_h1]:mx-0 [&_h1]:mb-6 [&_h1]:text-[length:22px] [&_section]:mt-0 [&_section]:mx-0 [&_section]:mb-8 [&_section]:pt-4 [&_section]:border-t [&_section]:border-t-border [&_h2]:mt-0 [&_h2]:mx-0 [&_h2]:mb-2 [&_h2]:text-[length:15px] [&_h3]:mt-4 [&_h3]:mx-0 [&_h3]:mb-1.5 [&_h3]:text-ui">
      <h1>Connections</h1>
      <p className="settings-hint [.settings-head>&]:col-span-full [.settings_.settings-head_&]:max-w-[64ch] [.settings_.settings-head_&]:mt-0.5 [.settings_.settings-head_&]:mx-0 [.settings_.settings-head_&]:mb-0 [.settings_.settings-head_&]:text-pretty [.settings-pane_&]:max-w-[64ch] [.settings-pane_&]:text-pretty [&&.settings-hint]:[.settings-pane_.settings-row+&]:-mt-2 [&&.settings-hint]:[.settings-pane_.settings-row+&]:mx-0 [&&.settings-hint]:[.settings-pane_.settings-row+&]:mb-3 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:-mt-2 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:mx-0 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:mb-3 [.settings-pane_.settings-row>span>&]:block [&.settings-hint.settings-hint]:[.settings-pane_.settings-row>span>&]:mt-0.5 [&.settings-hint.settings-hint]:[.settings-pane_.settings-row>span>&]:mx-0 [&.settings-hint.settings-hint]:[.settings-pane_.settings-row>span>&]:mb-0 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mt-0.5 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mx-0 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mb-3 mt-1 mx-0 mb-3 text-muted-foreground text-body leading-body [&.settings-hint.settings-hint.settings-hint]:[.settings-key_&]:mt-0.5 [&&.settings-hint.settings-hint.settings-hint.settings-hint]:[.grant-list_&]:m-0 [&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mt-1 [&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mx-0 [&&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mb-0 [.about_&]:text-muted-foreground [.about_&]:text-[length:inherit] [.about_&]:leading-[inherit]" role="status">
        {done ? done.message : "Finishing the sign-in…"}
      </p>
    </div>
  );
}
