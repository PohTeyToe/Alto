import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { theme } from "appos-client";
import "../../app.css";

// The sandbox already put the host's scheme on <html> (the "dark" class) before this script ran, so app.css styles
// the first paint right. theme tells the app's code which one it is, and when the host changes it.
function App() {
  const scheme = useSyncExternalStore(theme.onChange, theme.get);
  return (
    <main>
      <h1>{scheme === "dark" ? "🌙 Dark" : "☀️ Light"}</h1>
      <p className="muted">
        The host picks light or dark. Styles that key on the <code>dark</code> class follow it in every browser, with no
        flash on load.
      </p>
      <div className="card">theme.get() → "{scheme}"</div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
