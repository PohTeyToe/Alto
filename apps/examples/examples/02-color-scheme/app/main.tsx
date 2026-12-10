import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";

// The host's scheme is this page's prefers-color-scheme, so app.css styles the first paint right with the media query,
// and the app's code reads the same query, which fires "change" when the host switches.
const dark = matchMedia("(prefers-color-scheme: dark)");
const subscribe = (onChange: () => void) => {
  dark.addEventListener("change", onChange);
  return () => dark.removeEventListener("change", onChange);
};

function App() {
  const isDark = useSyncExternalStore(subscribe, () => dark.matches);
  return (
    <main>
      <h1>{isDark ? "🌙 Dark" : "☀️ Light"}</h1>
      <p className="muted">
        The host picks light or dark, and it reaches the app as plain <code>prefers-color-scheme</code>, with no flash
        on load.
      </p>
      <div className="card">matchMedia("(prefers-color-scheme: dark)").matches → {String(isDark)}</div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
