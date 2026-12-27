# Embed an app in your website

Put a working app on a page without giving it access to the rest of your site. You’ll make a small counter, turn it into one file and display it inside a React page. You can also [use a plain iframe](#without-react).

There are two projects here. **The app** goes in `hello/`. **Your site** surrounds it and decides which services to offer. Only the site needs `@alto-os/host`. You don’t need an Alto account.

If you downloaded this project, run `npm install` and `npm run dev` in the unzipped folder. Open the local URL and press **Add guest**. The script packs the app before starting Vite. The steps below show how to do it by hand.

## 1. Make a site

Use Node.js 22.18 or later and npm. Run these in a macOS or Linux shell.

```sh
mkdir my-site
cd my-site
npm init -y
npm install @alto-os/host react react-dom
npm install -D @alto-os/sdk vite@8
mkdir hello
```

If you already have a compatible site and a signed bundle, install `@alto-os/host` and skip to [showing the app](#4-show-it).

## 2. Write the app

Save this as `hello/index.html`. This app has no framework, external assets or stored data.

```html hello/index.html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>Guest counter</title>
    <style>
      body { font: 1rem system-ui; margin: 1rem; }
      output { display: block; font-size: 2rem; margin-bottom: .5rem; }
      button { font: inherit; padding: .5rem 1rem; min-height: 44px; }
    </style>
  </head>
  <body>
    Guests
    <output aria-label="Guests">0</output>
    <button>Add guest</button>
    <script>
      const count = document.querySelector("output");
      document.querySelector("button").onclick = () => {
        count.value = String(Number(count.value) + 1);
      };
    </script>
  </body>
</html>
```

## 3. Pack it

From `my-site`, run the command that comes with `@alto-os/sdk`.

```sh
npx alto-sdk pack hello --out public/hello.wbn
```

Check for `public/hello.wbn`. Vite serves this at `/hello.wbn`. Pack again when you edit the app. To pack an existing website, replace `hello` with its **built** folder containing `index.html`. Everything you include can be read by a visitor. Keep private configuration and keys outside it.

## 4. Show it

Create `index.html` in `my-site`, beside the `hello` directory. This is the outer page.

```html index.html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>Front desk</title>
    <style>
      body { font: 1rem/1.45 system-ui; max-width: 36rem; margin: auto; padding: 1rem; }
      h1 { font-size: 1.5rem; margin: 0 0 1rem; }
      iframe { border-radius: .8rem; outline: 1px solid GrayText; }
    </style>
  </head>
  <body>
    <h1>Front desk</h1>
    <div id="root"></div>
    <script type="module" src="/main.jsx"></script>
  </body>
</html>
```

Save this as `main.jsx` beside it.

```jsx main.jsx
import { createRoot } from "react-dom/client";
import { AltoApp } from "@alto-os/host/react";

createRoot(document.getElementById("root")).render(
  <AltoApp
    src="/hello.wbn"
    title="Guest counter"
    style={{ width: "100%", height: 200, border: 0 }}
    onError={(error) => console.error(error.code, error.message)}
  />
);
```

Start the site.

```sh
npx vite
```

Open the local address Vite prints. Look for **Front desk** and press **Add guest** twice. The count should be **2**. Refresh to start again at zero. When you’re done, stop Vite with Ctrl+C.

## What happened

Your page ran `<AltoApp>`. It opened the counter in a sandboxed frame on its own origin. The heading belongs to your page. The number and button belong to the app. The two can exchange messages, but neither can read the other’s DOM or browser storage directly.

For this **unsigned** bundle, the site must serve the file from its own origin, including the port. Whoever controls the URL controls the app. The URL without its query and fragment identifies it. Moving it to another path or embedding it from another site gives it separate storage. Treat frame storage as a cache. [Use a file](07-app-development/03-live-files.md) for data you need to keep.

## Without React

In a page with `<iframe title="Guest counter"></iframe>`, use `embedApp` from a JavaScript module built by your site.

```js
import { embedApp } from "@alto-os/host";

const frame = document.querySelector("iframe");
const counter = embedApp(frame, {
  src: "/hello.wbn",
  onError: (error) => console.error(error.code, error.message),
});

// Call counter.destroy() when the page removes the frame.
```

## Serve a signed bundle

[Sign the app](06-developer-tools/03-distribute.md) when other sites should embed it or when you need the same app identity across URL changes. Point `src` at the signed file. Set `did` to the expected signer’s ID to reject a different app at that address. A signed bundle can also be passed as bytes.

- Serve the bundle over HTTPS from a public host on port 443. Set `Access-Control-Allow-Origin: *` so the page and the sandbox can both read it.
- Support byte ranges. A request for `Range: bytes=0-65535` should return `206 Partial Content` and the original bytes up to that limit. Otherwise the browser may have to download the whole file.
- Keep each release at a stable URL. The sandbox may read a file later, when someone first opens a particular screen. A cached start doesn’t mean every screen works offline.

## If the frame stays blank

1. Confirm the bundle request returns a file. Some servers return the site’s HTML for a missing `.wbn`. Check your production base path too.
2. Check the browser console for `onError` and frame or connection policy errors. Use HTTPS or a local development address such as `http://localhost:5173`. The default sandbox uses subdomains of `apps.auiusercontent.com`.
3. Give the frame a visible height and check whether a browser setting or extension blocks the frame or its service worker.

## Next

Follow the [host guide](08-embedding/01-host-options.md) to set the theme, handle permissions and show errors. For an AI app, [connect a service](08-embedding/02-provide-ai.md) and enforce usage limits on your server.

See the [plain JavaScript example](#/without-react), [light and dark modes](#/color-scheme), [permission prompts](#/permissions) and [a spend limit](#/spend-limit).
