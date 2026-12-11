import { useState } from "react";
import { createRoot } from "react-dom/client";
import { streamText } from "ai";
import { apposModel } from "@assistant-ui/appos/ai-sdk";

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
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-5 py-6">
      <h1 className="text-xl font-semibold">AI SDK</h1>
      <form action={ask} className="flex gap-2">
        <input
          name="prompt"
          defaultValue="Name three things a sandbox protects."
          aria-label="Prompt"
          className="min-w-0 flex-1 rounded-lg border border-neutral-200 px-2.5 py-1.5 dark:border-neutral-800"
        />
        <button className="rounded-lg bg-blue-600 px-3 py-1.5 text-white dark:bg-blue-500">Ask</button>
      </form>
      {answer && (
        <p className="whitespace-pre-wrap rounded-xl border border-neutral-200 bg-neutral-100 px-3.5 py-3 dark:border-neutral-800 dark:bg-neutral-900">
          {answer}
        </p>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
