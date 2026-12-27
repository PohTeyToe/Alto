# Provide AI to an embedded app

The app calls `alto.LanguageModel`. Your site decides whether it can make a call and which model answers. Test the whole interface with a fixed response before connecting a paid provider.

**Download project** includes a working app and site. With Node.js 22.18 or later and npm, run `npm install` and `npm run dev` in the unzipped folder. [Check the prompt](#test-the-prompt) in your browser. The steps below explain what’s in the project.

## Try a local response

Use the two projects from [Run your app locally](../06-developer-tools/02-local-development.md) and [Embed an app](../03-embed-an-app.md).

1. Add [Suggest a title](../07-app-development/05-ai-and-permissions.md#suggest-a-title) to the reading-time app. Run `npm run build` in that project.
2. Copy its `dist/app.wbn` to `my-site/public/reader.wbn`. Leave `hello.wbn` alone so the unsigned apps keep separate identities.
3. Replace the **site’s** `main.jsx` with the code below. The app’s source stays the same.

```jsx main.jsx
import { createRoot } from "react-dom/client";
import { AltoApp } from "@alto-os/host/react";

async function* sampleTitle({ signal }) {
  if (signal.aborted) return;
  yield { type: "stream-start", warnings: [] };
  yield { type: "response-metadata", modelId: "sample" };
  yield { type: "text-start", id: "title" };
  yield { type: "text-delta", id: "title", delta: "A weekend at the cabin" };
  yield { type: "text-end", id: "title" };
  yield {
    type: "finish",
    finishReason: { unified: "stop" },
    usage: { inputTokens: { total: 12 }, outputTokens: { total: 5 } },
  };
}

createRoot(document.getElementById("root")).render(
  <AltoApp
    title="Reading time"
    src="/reader.wbn"
    style={{ width: "100%", height: 480, border: 0 }}
    services={{ ai: sampleTitle }}
    permissions={{ ai: "prompt" }}
  />
);
```

## Test the prompt

If you set up the site by hand, run `npx vite` in `my-site`. Open the local URL. Paste a few words and choose **Suggest a title**. Decline the request. The calculator should still work. Refresh, try again and allow it. You should get **A weekend at the cabin** regardless of the input. No model was contacted. The usage numbers are test data.

This service returns an async iterable of stream parts. A service can also return a `ReadableStream`. The request carries `options`, an optional model hint and an abort `signal`.

## Send calls through your server

When you’re ready for live answers, replace the sample service with `aiGateway` from `@alto-os/host`. This helper calls **your** backend. It doesn’t use the visitor’s AI Gateway app in Alto.

```jsx
import { aiGateway } from "@alto-os/host";

const service = aiGateway({ url: "/api/ai" });
```

Pass `services={{ ai: service }}`, `permissions={{ ai: "prompt" }}` and a `spendLimit` to `<AltoApp>`. The helper posts JSON containing `options` and an optional `model`. It sends same-origin credentials by default. You can supply headers, for example for your site’s CSRF token.

On the server, use `aiResponse` from `@alto-os/host/server`. The function below is the part of a POST handler that runs **after** your site has authenticated the request, checked its origin, limited its size and checked the caller’s allowance. Supply your configured AI SDK streaming model on the server.

```js
import { aiErrorResponse, aiResponse } from "@alto-os/host/server";

export async function reply(request, model) {
  if (!model) {
    return aiErrorResponse(503, "unavailable", "No model configured.");
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return aiErrorResponse(400, "bad-request", "Expected a JSON request.");
  }
  return aiResponse(body, {
    model: () => model,
    signal: request.signal,
  });
}
```

Return that response directly so the browser can read the stream. The server chooses the model. Keep provider keys on the server, and enforce output, request rate and total spending limits there. Don’t log full prompts or provider responses by default. The [gateway example](#/ai-gateway) includes a route and a client.

## Test your limits

The host package meters estimated US dollars per app and UTC day for this visitor on this site. By default it stores the estimate in the page’s localStorage, falling back to memory if unavailable.

| `spendLimit` | Behavior |
| --- | --- |
| Omitted | $5 per day |
| `0` | No AI spending |
| `0.01` to `10000` | The daily amount in US dollars, rounded to cents |
| `null` | No client-side limit |

The host estimates the input and reserves room for an answer before a call starts. With a small budget you can see `over-limit` even on the first call. The estimate can differ from the bill. Requests can arrive at your endpoint directly. **Enforce a budget on the server** even when the browser has a limit.

1. With the sample service, set `spendLimit={0}`. Try an allowed call and check that the app explains the limit.
2. With your server connected, test refusal before using a paid model. For example, return `aiErrorResponse(429, "rate-limited", "Try again later.")` and check that the draft stays intact.
3. With a small test budget, try one short call. Test cancellation and check your provider’s usage report.

See [AI errors](#/ai-errors), [permission prompts](#/permissions) and [spend limits](#/spend-limit) for examples.
