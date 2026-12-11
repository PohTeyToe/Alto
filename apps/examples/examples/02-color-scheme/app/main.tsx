import { createRoot } from "react-dom/client";
import "./app.css";
import { useMatchMedia } from "./use-match-media.ts";

function App() {
  const isDark = useMatchMedia("(prefers-color-scheme: dark)");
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
