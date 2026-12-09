import { useState } from "react";
import { createRoot } from "react-dom/client";
import { streamText } from "ai";
import { apposModel } from "appos-client/ai-sdk";
import "../../app.css";

// apposModel() is an AI SDK language model that the shell serves, so the whole AI SDK works in an appOS app. The id
// is a hint: the shell decides which model answers.
function App() {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string>();

  async function ask(form: FormData) {
    setAnswer("");
    setError(undefined);
    try {
      const result = streamText({ model: apposModel("claude-haiku-5-5"), prompt: String(form.get("prompt")) });
      for await (const text of result.textStream) setAnswer((a) => a + text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main>
      <h1>AI SDK</h1>
      <form action={ask} className="row">
        <input name="prompt" defaultValue="Name three things a sandbox protects." aria-label="Prompt" />
        <button className="primary">Ask</button>
      </form>
      {answer && <p className="card">{answer}</p>}
      {error && <p className="error">{error}</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
