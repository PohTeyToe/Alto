// Alto on Home: the shell's mascot in the corner, which opens the assistant in a floating panel (AskAI). It is the
// Developer page's assistant (pages/DevAsk.tsx useDevAssistant), with conversations of its own that last as long as
// Home is the page. An app it makes or opens doesn't take the page: it is in Developer, with the person's drafts.
// A module of its own, loaded after Home, as it brings the assistant's runtime.
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { DevAsk, useDevAssistant } from "../pages/DevAsk";
import { AltoFace } from "./AltoFace";

export default function AltoChat() {
  const assistant = useDevAssistant(true);
  return (
    <AssistantRuntimeProvider runtime={assistant.runtime}>
      <DevAsk title="Alto" face={(size) => <AltoFace size={size} />} onNew={assistant.startNew} />
    </AssistantRuntimeProvider>
  );
}
