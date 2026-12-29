import { useContext } from "react";
import { type AppSummary } from "../records/model";
import { GrantList, useGrants } from "../../runtime/permissions/grant-list";
import { type FramePermission } from "../../../../../packages/app-bundle/src/swbn/manifest";
import { InPanel, aboutList } from "./parts";

// Permissions

/** What the app may use beyond its sandbox (src/runtime/permissions/permissions.ts), when it ever asked or its build declares any: what it asked for, each to turn off or ask again, then what it declares. In a panel it says so when there is none. */
export function Permissions({ did, name, declared, network }: { did: string; name: string; declared?: FramePermission[]; network?: AppSummary["network"] }) {
  const alone = useContext(InPanel);
  const grants = useGrants().known[did];
  const reaches = network === "public" || !!network?.length;
  if (!grants && !declared?.length && !reaches) return alone ? <p className="text-kit-ink-2 text-pretty">{name} hasn't asked for anything. It asks the first time it needs something of Alto.</p> : null;
  return (
    <section>
      {!alone && <h4>Permissions</h4>}
      {grants && <GrantList did={did} appName={name} grants={grants} />}
      {(declared?.length || reaches) && (
        <ul className={aboutList} aria-label="Declared by the app">
          {declared?.map((p) => (
            <li key={p}>
              <span>{DECLARED[p].label}</span>
              <small>{DECLARED[p].detail}</small>
            </li>
          ))}
          {reaches && (
            <li>
              <span>{network === "public" ? "Any public website" : "Websites"}</span>
              <small>{networkDetail(network)}</small>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** alto.network as App info says it: what the app's backend may reach in the cloud (workers/cloud/runtime/network/egress.ts). */
function networkDetail(network: "public" | string[]): string {
  return network === "public"
    ? "Declared by the app. Its backend can reach any public website over https, never a private network or Alto itself."
    : `Declared by the app. Its backend can reach ${network.join(", ")} over https.`;
}

/** alto.permissions as App info shows them: the app declares them, and the browser asks before the first use, after Alto's own prompt (ASKED_FRAME_PERMISSIONS: the clipboard and the local network). */
const DECLARED: Record<FramePermission, { label: string; detail: string }> = {
  "local-network": { label: "Local network", detail: "Declared by the app. Alto asks you as it first opens, then your browser asks before it first reaches a device on your network." },
  "clipboard-read": { label: "Clipboard", detail: "Declared by the app. Alto asks you when the app first needs it, then your browser asks before it first reads what you copied." },
};
