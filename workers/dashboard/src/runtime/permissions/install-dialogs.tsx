import { useRef } from "react";
import { Dialog, dialogActions } from "../../components/dialog";
import { AppIcon } from "../../components/app-icon";
import { answerAddPrompt, type AddPrompt } from "../../apps/install/add-question";
import { answerUrlInstallPrompt, type UrlInstallPrompt } from "../../apps/install/install-question";
import { answerNetworkPrompt, type NetworkUpdatePrompt } from "../../apps/updates/network-question";
import { answerPressPrompt, type PressPrompt } from "./press-question";
import { useArmed } from "../../components/use-armed";
import { noticeLine } from "../../components/looks";
import { installAddress } from "./prompt-looks";

/**
 * "Add an app from cdn.example?", for an address that is asked about itself (install-question.ts). It shows whole
 * in a box of its own, as text: the question's words are Alto's, never the URL's. An address Alto doesn't install
 * from (not https) gets a notice saying so instead, with the address shown the same way.
 */
function UrlInstallDialog({ prompt }: { prompt: UrlInstallPrompt }) {
  const answered = useRef(false);
  const armed = useArmed();
  const answer = (install: boolean) => {
    if (answered.current) return;
    answered.current = true;
    answerUrlInstallPrompt(prompt.id, install);
  };
  const who = prompt.asker === "agent" ? "An agent using Alto" : "A link";
  // A refused address may be long (a data: URL): its start is enough to know it.
  const shown = prompt.href.length > 300 ? `${prompt.href.slice(0, 300)}…` : prompt.href;
  if (!prompt.url) {
    return (
      <Dialog
        onClose={() => answer(false)}
        heading="Alto didn't add this app"
      >
        <p className={noticeLine}>{who} asked Alto to add an app from this address:</p>
        {/* An install's address (UrlInstallDialog): whole, as text, apart from the question's words. */}
        <code className={installAddress}>{shown}</code>
        <p className={noticeLine}>Alto adds apps only from https addresses, so it didn't ask you.</p>
        <div className={dialogActions}>
          <button type="button" autoFocus onClick={() => answer(false)}>
            OK
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      onClose={() => answer(false)}
      heading={`Add an app from ${prompt.url.host}?`}
    >
      <p className={noticeLine}>{who} asked Alto to add the app at this address:</p>
      <code className={installAddress}>{prompt.url.href}</code>
      <p className={noticeLine}>Add apps only from people you trust. It runs in its own sandbox, apart from your other apps and their data.</p>
      <div className={dialogActions}>
        <button type="button" className="ghost" autoFocus onClick={() => answer(false)}>
          Cancel
        </button>
        <button type="button" disabled={!armed} onClick={() => answer(true)}>
          Add
        </button>
      </div>
    </Dialog>
  );
}

/**
 * "Add Docs?", under the app's own icon and who made it: what it may ask for, who asks, and a word when another app the
 * person has goes by the same name (add-question.ts). "Update Docs to 1.2?" for a newer build of one they have, and "You
 * have Docs already", with Open, for the rest. Escape or Cancel: nothing changes.
 */
function AddDialog({ prompt }: { prompt: AddPrompt }) {
  const { name, have, twin } = prompt;
  const answered = useRef(false);
  const armed = useArmed();
  const answer = (yes: boolean) => {
    if (answered.current) return;
    answered.current = true;
    answerAddPrompt(prompt.id, yes);
  };
  const update = have?.kind === "update" ? have : undefined;
  return (
    <Dialog
      onClose={() => answer(false)}
      heading={update ? `Update ${name} to ${update.to}?` : have ? `You have ${name} already` : `Add ${name}?`}
      icon={<AppIcon name={name} icon={prompt.icon} appKey={prompt.did} />}
      description={<p>{prompt.by}</p>}
    >
      {twin && <p className={`${noticeLine} text-foreground!`} role="alert">{`This isn't the ${name} you know. That one is ${twin.charAt(0).toLowerCase()}${twin.slice(1)}.`}</p>}
      {update ? <p className={noticeLine}>{`It replaces ${update.from} and keeps what ${name} has.`}</p> : !have && prompt.uses.map((line) => <p key={line} className={noticeLine}>{line}</p>)}
      <p className={noticeLine}>{prompt.asker ? `${prompt.asker} asked for this.` : "A link asked for this."}</p>
      <div className={dialogActions}>
        <button type="button" className="ghost" autoFocus onClick={() => answer(false)}>
          {have && !update ? "Close" : "Cancel"}
        </button>
        <button type="button" disabled={!armed} onClick={() => answer(true)}>
          {update ? "Update" : have ? "Open" : "Add"}
        </button>
      </div>
    </Dialog>
  );
}

/** "Start Snake?": Alto couldn't tell that the person pressed in the app (press-question.ts). Escape or Not now: nothing happens. */
function PressDialog({ prompt }: { prompt: PressPrompt }) {
  const answered = useRef(false);
  const armed = useArmed();
  const answer = (yes: boolean) => {
    if (answered.current) return;
    answered.current = true;
    if (yes) prompt.go?.();
    answerPressPrompt(prompt.id, yes);
  };
  return (
    <Dialog onClose={() => answer(false)} heading={prompt.ask.heading} icon={<AppIcon name={prompt.name} icon={prompt.icon} appKey={prompt.appKey} />} description={<p>{prompt.by}</p>}>
      <p className={noticeLine}>{prompt.ask.text}</p>
      {prompt.ask.address && <code className={installAddress}>{prompt.ask.address}</code>}
      {prompt.ask.list && (
        <ul className={`${noticeLine} text-foreground! list-none p-0`}>
          {prompt.ask.list.map((line, i) => (
            <li key={i} className="truncate">
              {line}
            </li>
          ))}
        </ul>
      )}
      <div className={dialogActions}>
        <button type="button" className="ghost" autoFocus onClick={() => answer(false)}>
          Not now
        </button>
        <button type="button" disabled={!armed} onClick={() => answer(true)}>
          {prompt.ask.yes}
        </button>
      </div>
    </Dialog>
  );
}

/**
 * "Mail's update wants to reach: api.example.com": a newer build of the app whose backend may reach hosts the
 * installed one may not (alto.network). Allow installs it; Not now (or Escape) keeps the installed build, and Alto
 * asks again the next time the app opens.
 */
function NetworkUpdateDialog({ prompt }: { prompt: NetworkUpdatePrompt }) {
  const answered = useRef(false);
  const armed = useArmed();
  const answer = (allow: boolean) => {
    if (answered.current) return;
    answered.current = true;
    answerNetworkPrompt(prompt.id, allow);
  };
  return (
    <Dialog
      onClose={() => answer(false)}
      heading={`${prompt.appName}'s update wants to reach: ${prompt.hosts}`}
      icon={<AppIcon name={prompt.appName} icon={prompt.icon} appKey={prompt.appKey} />}
      description={<p>{prompt.publisher}</p>}
    >
      <p className={noticeLine}>
        With {prompt.to}, {prompt.appName}'s backend could send your data there; {prompt.from} can't. Not now keeps {prompt.from}, and Alto asks again the
        next time you open {prompt.appName}.
      </p>
      <div className={dialogActions}>
        <button type="button" className="ghost" autoFocus onClick={() => answer(false)}>
          Not now
        </button>
        <button type="button" disabled={!armed} onClick={() => answer(true)}>
          Allow
        </button>
      </div>
    </Dialog>
  );
}

export { UrlInstallDialog, AddDialog, PressDialog, NetworkUpdateDialog };
