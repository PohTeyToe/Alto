import { useState } from "react";
import { createRoot } from "react-dom/client";
import "../../app.css";

function App() {
  const [count, setCount] = useState(0);
  return (
    <main>
      <h1>Hello from an appOS app</h1>
      <p className="muted">This page runs on its own origin, {location.origin}, in appOS's sandbox.</p>
      <div className="row">
        <button className="primary" onClick={() => setCount(count + 1)}>
          Clicked {count} {count === 1 ? "time" : "times"}
        </button>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
