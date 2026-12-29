// /chat and /chat/<conversation>, where Alto's earlier chat was a page: the person's assistant opens in a tab of its
// own, Chat at that conversation. Signed out, the page says what Chat is and why it takes an account; only its button goes to the
// sign-in, which comes back here. What was said to it elsewhere in Alto (a new tab's field) is in Chat's box as it opens.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { AltoFace } from "../components/AltoFace";
import { PageSkeleton } from "../components/SkeletonReveal";
import { Button, ghostButton } from "../components/Button";
import { appLoading, appMessage } from "../components/looks";
import { addChat, useAssistant } from "../lib/assistant";
import { useAccount } from "../lib/cloud";
import { openApp } from "../lib/files";
import { noteOpened, startAsLast } from "../lib/last-opened";
import { getLiveFile } from "../lib/live-files";
import { openAt } from "../lib/opening";
import { signIn } from "../lib/sign-in";
import { forgetTold, toldAssistant } from "../lib/told";
import { useCloudSignIn } from "../lib/accounts";
import { CLOUD_NAME } from "../lib/live-workers/model";
import { cleanAppPath } from "../tabs/navigation/location";

/** Where the last opening is kept (last-opened.ts). */
const CHAT = "/chat";

export function ChatOpen() {
  const { thread } = useParams();
  const navigate = useNavigate();
  const assistant = useAssistant();
  const account = useAccount().status;
  const { named, signInLabel } = useCloudSignIn();
  const [problem, setProblem] = useState<string>();
  const [turn, setTurn] = useState(0);
  // Chat's own frame starts meanwhile, for a person whose assistant it was the last time.
  const again = useRef<ReturnType<typeof startAsLast>>(undefined);
  useEffect(() => {
    const start = (again.current = startAsLast(CHAT, thread ? `/c/${thread}` : "/"));
    return () => start.stop();
  }, [thread]);
  // Until who it is has been read; Chat being added changes it once more, which is no second open.
  const ready = !!assistant && account !== "loading";
  useEffect(() => {
    if (!ready || account === "signed-out") return;
    let gone = false;
    setProblem(undefined);
    void (async () => {
      const app = assistant!.app ?? (await addChat());
      const id = await openApp(app.id);
      const actor = id ? (await getLiveFile(id))?.actor : undefined;
      if (gone) return;
      again.current?.opens(actor);
      noteOpened(CHAT, actor && assistant!.own ? { did: app.bundleId, actor } : undefined);
      if (!id) return;
      const told = assistant!.own && !thread ? toldAssistant() : undefined;
      // An app's path has a limit: longer words stay kept, and Alto has them for the person to copy.
      const said = told && cleanAppPath(`/#${new URLSearchParams({ say: told.text, mode: told.mode })}`);
      if (said) forgetTold(told.id);
      openAt({ id, path: thread && assistant!.own ? `/c/${thread}` : (said ?? "/") }, (to) => navigate(to, { replace: true }));
    })().catch((e: unknown) => !gone && (again.current?.stop(), setProblem(e instanceof Error ? e.message : String(e))));
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, account, assistant?.did, thread, turn]);
  if (account === "signed-out")
    return (
      <div className={appMessage}>
        <AltoFace size={56} />
        <h2>Chat</h2>
        <p>{toldAssistant() ? "Sign in and your message is waiting for you in Chat." : "Say what you want to make, and Chat makes the app."} It keeps your conversations in your {named && `${CLOUD_NAME} `}account, so you need one.</p>
        <Button onClick={() => signIn(location.pathname)}>{signInLabel}</Button>
      </div>
    );
  return problem ? (
    <div className={appMessage} role="alert">
      <p>{problem}</p>
      <button type="button" className={ghostButton} onClick={() => setTurn((n) => n + 1)}>
        Try again
      </button>
    </div>
  ) : (
    <div className={`${appMessage} ${appLoading}`} role="status" aria-label="Opening the chat">
      <PageSkeleton />
    </div>
  );
}
