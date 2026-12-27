# Configure an embedded app

When you [embed an app](../03-embed-an-app.md), your page becomes its **host page**. It chooses the bundle, shows the frame, handles permissions and can provide AI. This differs from a **file host**, which stores files and runs their backends.

For an option by name, see the [Host API](#/host-api), [loader](#/host-loader) and [host services](#/host-services) references.

## Pick a source

| `src` | How the app is identified |
| --- | --- |
| `"/apps/hello.wbn"`, unsigned | The URL on your site, without query or fragment. Serve it from the same origin as the surrounding page. |
| URL of a signed `.wbn` | The signing identity. Use `did` to require the app you expect. [Serve a signed bundle](../03-embed-an-app.md#serve-a-signed-bundle). |
| `ArrayBuffer` or `Uint8Array` | A signed bundle in memory. An unsigned bundle needs a URL. |
| `{ remote: "https://example.com/app/" }` | The app served by that site. It must link a web app manifest and allow cross-origin reads of every asset. The sandbox fetches without site cookies. |

Use HTTPS for the outer page. In development, `http://localhost` and `http://127.0.0.1` work. Even a port change gives the site a different origin and a different copy of the app.

## See what loaded

Replace `main.jsx` in the [guest counter site](../03-embed-an-app.md#4-show-it). This component lets you switch themes while preserving the number in the app.

```jsx main.jsx
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AltoApp } from "@alto-os/host/react";

function Desk() {
  const [dark, setDark] = useState(false);
  const [status, setStatus] = useState("Checking the app…");

  return (
    <main>
      <button aria-pressed={dark} onClick={() => setDark(!dark)}>
        Dark mode
      </button>
      <p role="status">{status}</p>
      <AltoApp
        title="Guest counter"
        src="/hello.wbn"
        colorScheme={dark ? "dark" : "light"}
        style={{ width: "100%", height: 210, border: 0 }}
        onVerified={app => setStatus("Starting " + app.name + "…")}
        onLoad={app => setStatus(app.name + " is ready.")}
        onError={error => setStatus("Could not open the counter. " + error.code)}
      />
    </main>
  );
}

createRoot(document.getElementById("root")).render(<Desk />);
```

- `onVerified` means the host has checked the bundle. The sandbox still has to open it. `app.signed` distinguishes signed and unsigned sources.
- `onLoad` means the frame is ready to show. Any data the app needs can still be loading.
- `onError` receives an `EmbedError` with a code and message. For `wrong-app`, check the expected identity and what the URL serves before trying again.
- `onLog` receives entries with `level`, `text` and `time`. Treat them as private and untrusted. Show a short message to visitors instead of raw exception details.

`colorScheme` can be `"light"`, `"dark"` or `"system"`. Inside the app, use `prefers-color-scheme` and CSS `color-scheme`. The host can’t style individual elements inside the frame.

## Handle permissions

For a normal website, the supported capabilities are `ai` and `clipboard`. Don’t assume a visitor can open Alto files, use LiveWorkers, share a link, dictate audio or get cloud updates from a website embed. Offer an alternative or tell them how to open the app in Alto.

| Setting | What happens |
| --- | --- |
| `"denied"` | The request is refused. The app can keep running. |
| `"prompt"` or omitted | The React component asks when needed. Plain `embedApp` needs an `onPermissionRequest` callback or the request is denied. |
| `"granted"` | The site allows it. The service or browser must still support the request. |

With a custom prompt, `onPermissionRequest({ capability, app })` returns a boolean or a promise of one. Name the app and say what it wants. An answer lasts for this embed and can be requested again after a reload.

- **AI** also needs `services.ai`. [Try it without a key](02-provide-ai.md).
- **Clipboard** needs `clipboard-read` in the app’s `alto.permissions`. A new grant can require the app to restart before the browser will allow reading.

## Update or remove a frame

The React component updates the theme, services, permissions and callbacks without reloading the app. Changing `src`, `did`, `sandbox` or `salt` can start it again.

With `embedApp(iframe, options)`, keep the returned handle.

- `handle.update(options)` replaces the live settings. Pass all the settings you still want, including callbacks.
- `handle.destroy()` stops pending calls, removes listeners and blanks the frame. Use it on unmount.
- `await handle.erase()` clears this site’s local copy and its stored data. Ask for confirmation first. It doesn’t remove a hosted file.

For signed updates, `stageApp(src)` checks a candidate build. `stageApp(src, { apply: true })` stores an accepted higher build for the next open. Use the same sandbox, salt and trust store as the embed. A failed check should leave you serving the last usable build.

## Keep copies separate

The sandbox gives each app a separate origin for the surrounding site. For a signed app, `await keepSalt()` from `@alto-os/host` can give the page a stable private value for `salt`. Changing it starts a fresh copy. Don’t create a new salt on every render.

For a page with a restrictive frame policy, allow the sandbox origins you use. The default template is `https://{key}.apps.auiusercontent.com`. Use `copyOrigin` from the host package to get the origin for your app and page. If you add your own messages, check the sending frame and origin before acting on them.

## Collect errors deliberately

Without `forwardErrors` the host package doesn’t forward app error reports to your server. To receive them, give it an endpoint on your site. Check the body with `readErrorReports` from `@alto-os/host/server`. Limit request size and rate, and treat the claimed app ID and messages as input from the browser.

Reports are batched and may arrive twice or be lost when a page closes. Keep sensitive page contents out of errors. See the [error reports example](#/error-reports).
