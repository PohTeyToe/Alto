import { useState } from "react";
import { createRoot } from "react-dom/client";
import { appos } from "appos-client";
import "../../app.css";

// Uncaught errors, rejections and files that fail to load are reported for the app by appOS's sandbox. An error the
// app catches and shows is reported with appos.reportError: a steady code for what failed, never what people wrote.
function App() {
  const [shown, setShown] = useState<string>();
  const [image, setImage] = useState(false);

  async function loadNotes() {
    try {
      const res = await fetch("/notes.json");
      if (!res.ok) throw new Error(`notes.json answered ${res.status}`);
      setShown(undefined);
    } catch (error) {
      setShown("Your notes didn't load.");
      appos.reportError("notes-didnt-load", error);
    }
  }

  return (
    <main>
      <h1>Error reports</h1>
      <p className="muted">Each button fails a different way.</p>
      <div className="row">
        <button
          onClick={() => {
            throw new Error("The click handler crashed");
          }}
        >
          Throw
        </button>
        <button onClick={() => void Promise.reject(new Error("Background sync failed"))}>Reject</button>
        <button onClick={() => setImage(true)}>Missing image</button>
        <button onClick={loadNotes}>Load notes</button>
      </div>
      {image && <img src="/missing.png" alt="" width={1} height={1} />}
      {shown && <p className="error">{shown}</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
