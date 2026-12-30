import { type AccessProblem } from "../../runtime/sandbox/sandbox";
import { CLOUD_NAME } from "../../../../../packages/protocol/src/live-workers";
import { Button, ghostButton } from "../../components/button";
import { appMessage } from "../../components/looks";
import { DRAFT_GONE } from "../../lib/guest";
import { useCloudSignIn } from "../../account/identity/host-accounts";
import { type Account } from "../../account/session";

/** The signed-in person, as a message about their access names them. */
function whoIs(account: Account) {
  const user = account.status === "signed-in" ? account.user : undefined;
  return user?.name && user.email ? `${user.name} (${user.email})` : (user?.name ?? user?.email ?? "another account");
}

/** Someone else's file that is gone went by its owner's Trash. */
const IN_TRASH = "Its owner put it in Trash.";

/**
 * A file that didn't open here, in place of what its app draws without it (an empty board, say): why, and what to do. A
 * link without a key brings most people here, so it speaks to whoever got one. `lost`: the name of one that was shared with this
 * same account, and isn't now.
 */
export function FileShut({ problem, app, lost, onHome, account, onSignIn, onSwitch, onNew }: { problem: AccessProblem | "guest-gone"; app: string; lost?: string; onHome: () => void; account: Account; onSignIn: () => void; onSwitch: () => void; onNew: () => void }) {
  const { named, signInLabel } = useCloudSignIn();
  const [title, text, action, act] =
    problem === "guest-gone"
      ? ["This draft was deleted", DRAFT_GONE, "New", onNew]
      : problem === "signed-out"
      ? [`Sign in to open this ${app} file`, named ? `It's in someone's ${CLOUD_NAME} account and opens for the people it's shared with. Sign in there or create an account.` : "It's in someone's account and opens for the people it's shared with. Sign in or create an account.", signInLabel, onSignIn]
      : lost !== undefined && problem === "not-member"
        ? [`You no longer have access to ${lost}`, "Ask its owner to share it with you again.", "Home", onHome]
      : lost !== undefined
        ? [`${lost} isn't here any more`, IN_TRASH, "Home", onHome]
      : problem === "not-member"
        ? [`This ${app} file isn't shared with you`, `You're signed in as ${whoIs(account)}. Ask the person who sent you the link to share the file with you, or switch to the account they shared it with.`, "Switch account", onSwitch]
        : [`This ${app} file isn't here`, "It was deleted, or the link is incomplete. Ask the person who sent it to send it again. If the file is yours, look in Trash."];
  return (
    <div className={appMessage} role="status" data-access={problem}>
      <h2>{title}</h2>
      <p>{text}</p>
      {act && <Button onClick={act}>{action}</Button>}
      {problem === "guest-gone" && (
        <button type="button" className={ghostButton} onClick={onSignIn}>
          Sign in
        </button>
      )}
    </div>
  );
}

/**
 * What's wrong with the person's access to the file the frame runs, said over it at once, with the one thing to do
 * (AUI-323: a signed-out window or a second account just sat there). Static text, no spinner; gone once a call
 * gets through. `lost`: the file had opened here for this same account, so somebody took their access away, or its owner
 * put it in Trash (missing): nothing to switch to, and the way on is Home, or `onAgain` once it is there for them again.
 * What the app still shows stays, to copy.
 */
export function AccessBar({
  problem,
  lost,
  onHome,
  onAgain,
  account,
  file,
  onSignIn,
  onSwitch,
  onRetry,
}: {
  problem: Exclude<AccessProblem, "needs-account" | "needs-start">;
  lost: boolean;
  onHome: () => void;
  onAgain?: () => void;
  account: Account;
  file: string;
  onSignIn: () => void;
  onSwitch: () => void;
  onRetry: () => void;
}) {
  const { named, signInLabel } = useCloudSignIn();
  const [text, action, act] =
    problem === "signed-out"
      ? [`You're signed out of ${named ? CLOUD_NAME : "Alto"}.`, signInLabel, onSignIn]
      : problem === "sign-in-required"
        ? [`${signInLabel} to use this app.`, signInLabel, onSignIn]
      : onAgain
          ? [`${file} is shared with you again.`, "Open", onAgain]
      : problem === "missing"
          ? [`${file} isn't here any more. ${IN_TRASH}`, "Home", onHome]
      : problem === "not-member"
          ? lost
            ? [`You no longer have access to ${file}.`, "Home", onHome]
            : [`You're signed in as ${whoIs(account)}, who isn't on ${file}.`, "Switch account", onSwitch]
      : problem === "no-answer"
          ? ["Alto can't reach this file right now.", "Try again", onRetry]
          : ["Alto can't reach your account right now. It keeps trying.", "Try again", onRetry];
  return (
    // What's wrong with the person's access to the frame's file: above the frame, over its skeleton.
    <div className="app-access relative z-2 flex items-center justify-center flex-wrap gap-[6px_12px] py-2 px-4 border-b border-b-border bg-background text-foreground text-ui text-center [&_span]:min-w-0 [&_span]:wrap-anywhere" role="status" data-access={problem}>
      <span>{text}</span>
      <button type="button" onClick={act}>
        {action}
      </button>
    </div>
  );
}
