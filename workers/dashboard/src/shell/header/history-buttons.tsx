// Back and Forward, as a browser has them: after the sidebar's toggle in the tabs' row (Layout.tsx). They take the
// steps the browser's own do, a page an app went to in its frame among them (shell/tabs/navigation/navigation.ts keeps those in the
// shell's history). One with nowhere to go in Alto is faint. ⌘[ and ⌘] are the same steps, as in a browser (Ctrl elsewhere).
import { useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { useShortcut } from "../../lib/use-shortcut";
import { IconButton } from "../../components/button";

// Which ways there are steps is only the Navigation API's to say: where a browser has none, neither is ever faint.
const steps = typeof navigation === "undefined" ? undefined : navigation;
const watch = (changed: () => void) => {
  steps?.addEventListener("currententrychange", changed);
  return () => steps?.removeEventListener("currententrychange", changed);
};

export function HistoryButtons() {
  const navigate = useNavigate();
  const back = useSyncExternalStore(watch, () => steps?.canGoBack ?? true);
  const forward = useSyncExternalStore(watch, () => steps?.canGoForward ?? true);
  useShortcut("mod+[", back ? () => navigate(-1) : undefined);
  useShortcut("mod+]", forward ? () => navigate(1) : undefined);
  return (
    <>
      <IconButton icon="arrow-left-02" label="Back" tip="Back" shortcut="mod+[" disabled={!back} onClick={() => navigate(-1)} />
      <IconButton icon="arrow-right-02" label="Forward" tip="Forward" shortcut="mod+]" disabled={!forward} onClick={() => navigate(1)} />
    </>
  );
}
