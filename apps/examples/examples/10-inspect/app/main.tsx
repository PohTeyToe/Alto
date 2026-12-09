import { createRoot } from "react-dom/client";
import "../../app.css";

function App() {
  return (
    <main>
      <h1>Sunrise</h1>
      <p className="muted">The host read this app's name and icon from its bundle before it ran a line of it.</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
