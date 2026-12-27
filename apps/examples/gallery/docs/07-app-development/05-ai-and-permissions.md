# Add AI, voice and permissions

Give a person a useful app before asking them to turn anything on. In the [reading-time calculator](../06-developer-tools/02-local-development.md), counting words is local. Asking for a title can send the draft to a model. Make that a separate action and say what leaves the page.

## Suggest a title

For a test that uses no provider key, use [a simulated model on a website](../08-embedding/02-provide-ai.md#try-a-local-response). For a real call in Alto, [connect a provider](../03-ai-and-agents/03-ai-and-voice.md) and use sample text. Your provider can charge for it.

Declare `"ai"` in [`alto.apis`](01-manifest.md#declare-apis). For the reading-time calculator, create `public/manifest.webmanifest` with the following contents. If your app already has a manifest, add `"ai"` to its existing API list.

```json public/manifest.webmanifest
{
  "name": "Reading time",
  "start_url": "/",
  "alto": { "apis": ["ai"] }
}
```

Add this inside `<main>` in the calculator’s `index.html`.

```html index.html
<p>Suggesting a title sends this text to your AI provider.</p>
<button id="suggest">Suggest a title</button>
<button id="cancel" hidden>Stop</button>
<p id="answer" role="status"></p>
```

Append this to the calculator’s `main.js`, which already imports `alto` and defines `field`. The session lasts for one suggestion. The person’s original text stays as they wrote it.

```js main.js
const suggest = document.querySelector("#suggest");
const cancel = document.querySelector("#cancel");
const answer = document.querySelector("#answer");

suggest.onclick = async () => {
  const text = field.value.trim();
  if (!text) {
    answer.textContent = "Add a few words first.";
    return;
  }

  const stop = new AbortController();
  cancel.onclick = () => stop.abort();
  suggest.disabled = true;
  cancel.hidden = false;
  answer.textContent = "Thinking…";
  let session;
  try {
    session = await alto.LanguageModel.create({ maxOutputTokens: 100 });
    answer.textContent = await session.prompt(
      "Suggest a short title for this draft. Answer with just the title.\n\n" + text,
      { signal: stop.signal }
    );
  } catch (error) {
    const reasons = {
      denied: "AI access is off for this app.",
      "not-configured": "Set up an AI provider first.",
      "over-limit": "The app’s AI spending limit has no room for this request.",
      "rate-limited": "Too many requests. Try again later.",
    };
    answer.textContent = error.name === "AbortError"
      ? "Stopped."
      : reasons[error.code] ?? "No suggestion available. You can keep editing.";
  } finally {
    session?.destroy();
    suggest.disabled = false;
    cancel.hidden = true;
  }
};
```

Rebuild. Try the button with an empty draft, then with *Pack the blue mug for the cabin*. Refuse access once. You should still be able to calculate reading time and edit the draft.

## Choose how to use a model

- `await alto.LanguageModel.availability()` checks whether a session could be available. It doesn’t verify a working key, available funds or a successful request.
- `session.prompt(text)` returns a full string. `session.promptStreaming(text)` gives you a stream of text pieces. Append each to a text node. Treat output as untrusted input, especially if you render Markdown.
- A session keeps the conversation. Reuse one only for related turns. Use `session.clone()` to branch or `session.destroy()` to stop outstanding work and finish the session.
- `session.usage` reports tokens and estimated `costUsd`. A model name is a hint to the configured provider. Display the limits and errors you actually get.
- For tools, validate arguments in the code that executes each action. Ask for confirmation before sending, deleting or spending on someone’s behalf. A model requesting an action doesn’t establish consent.

Catch `CloudError` from `@alto-os/sdk` for service errors. A cancelled call can instead throw an `AbortError`. For `too-large`, send a shorter selection. For `provider` or `unavailable`, preserve the input and let the person retry. Never silently switch providers after someone declines.

## Dictate a line

Voice is separate from model access. In Alto, declare `"microphone"` in `alto.apis`. The shell handles the microphone and transcription service. Your app receives events. Start from a deliberate action and keep a visible Stop control while the session is active.

```js
import { alto } from "@alto-os/sdk";

export function dictate({ preview, commit, showError }) {
  const recording = alto.voice.transcribe({ language: "en" }, event => {
    if (event.event === "partial") preview(event.text);
    if (event.event === "final") {
      preview("");
      commit(event.text);
    }
    if (event.event === "error") showError(event.message);
  });
  return recording;
}
```

Supply functions for tentative text, confirmed text and an error message. Replace the previous partial transcript on every update. Only append a **final** segment once. Call `recording.stop()` from Stop, then wait for `recording.ended` before clearing the recording UI. Stop when leaving the screen too.

The `listening` event includes `provider` and `onDevice`. Use these if you tell someone where transcription happens. Always provide a way to type instead.

## Ask at the point of use

`await alto.permissions.query("ai")` can return `"prompt"`, `"granted"` or `"denied"`. `request` asks for a decision if needed. For AI, the first prompt can trigger the request itself. Avoid asking for every permission when the app starts.

| Feature | Manifest | SDK permission |
| --- | --- | --- |
| Model call | `apis: ["ai"]` | `ai` |
| Transcription | `apis: ["microphone"]` | `microphone` |
| Read clipboard | `permissions: ["clipboard-read"]` | `clipboard` |
| Contact local devices | `permissions: ["local-network"]` | `local-network` |
| GitHub or Atmosphere | `connections` with the scopes you need | `github` or `atproto` |

A browser permission can still be needed after Alto grants access. A new clipboard grant takes effect in a fresh frame. Save changes before `alto.restart()`, then let the person press Paste again. For editable fields, ordinary keyboard and system Paste often suffice.

A website using `@alto-os/host` has its own [permissions and services](../08-embedding/01-host-options.md). Test both allowed and declined paths there too.
