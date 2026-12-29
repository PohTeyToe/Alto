import { useContext } from "react";
import { Name } from "../../components/file-name";
import { ghostButton } from "../../components/button";
import { VerifiedMark } from "../../components/verified";
import { SettingsRow, SettingsSection } from "alto-ui/kit/settings";
import { type AppSummary } from "../records/model";
import { setPinned } from "../records/store";
import { publisherLabel } from "../catalog/publisher";
import { pinnableKey, pinOf } from "../install/app-source";
import { parseDid } from "../../../../../packages/app-bundle/src/swbn/identity";
import { takesUpdates } from "../updates/feed";
import { checkForUpdate } from "../updates/check";
import { InPanel, aboutRow } from "./parts";

/** Who the app is by, and whether Alto checked that, with why, as Pages' own App info says it. */
export function Author({ app }: { app: AppSummary }) {
  const by = publisherLabel(app);
  const [answer, why] = by.check
    ? ["Yes", `Alto checked that this build is signed by a key ${by.who} lists.`]
    : by.verified
      ? ["In part", "Alto checked the keys this build is signed by, but not who is behind them."]
      : by.keysChanged
        ? ["No", "Its author's keys changed since this build was signed."]
        : by.who
          ? ["Not yet", "Alto checks its author's keys as the app opens."]
          : by.unsigned
            ? ["No", "It came without a signature, so Alto signed it on this device to run it here."]
            : app.remote
              ? ["No", "It is loaded from its website, which signs nothing."]
              : ["No", "It is signed with a key of its own, which says nothing of who made it."];
  return (
    <SettingsSection name="Author">
      <SettingsRow label="By">
        <span className="min-w-0 text-end wrap-anywhere">{by.who ? <Name>{by.who}</Name> : by.text}</span>
      </SettingsRow>
      <SettingsRow label="Verified" about={why}>
        {by.check && <VerifiedMark who={by.who!} />}
        {answer}
      </SettingsRow>
      <AppPin app={app} />
    </SettingsSection>
  );
}

/**
 * Whose builds the app takes (src/apps/install/app-source.ts): any key its DID lists, or, pinned, only the key that signed the
 * build here. Offered for a did:web or did:plc app once its origin verified it.
 */
export function AppPin({ app }: { app: AppSummary }) {
  const pin = pinOf(app.source);
  const alone = useContext(InPanel);
  if (!pin && !pinnableKey(app)) return null;
  const did = parseDid(app.bundleId);
  const who = did?.method === "web" ? did.host : app.bundleId;
  const says = pin
    ? `Pinned to one key: only builds it signed are installed. If ${who} stops listing the key, the app stops opening.`
    : `Follows ${who}: builds signed by any key it lists are installed.`;
  const change = (
    <button
      type="button"
      className={ghostButton}
      onClick={() => void setPinned(app.id, !pin).then(() => (pin && takesUpdates(app) ? checkForUpdate(app.id) : undefined))}
    >
      {pin ? `Follow ${who}` : "Pin to this key"}
    </button>
  );
  if (alone) return <SettingsRow label="Signing key" about={says}>{change}</SettingsRow>;
  return (
    <div className={aboutRow} data-pinned={pin ? "" : undefined}>
      <span>{says}</span>
      {change}
    </div>
  );
}
