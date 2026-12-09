# Light and dark

The host decides whether the app is light or dark, with `colorScheme` on `<AppOSApp>`: `"light"`, `"dark"`, or `"system"` (the default), which follows the host page's own `prefers-color-scheme`. Changing it doesn't reload the app.

- The sandbox puts the `dark` class on the app's `<html>` before the app's first paint, so the app styles on the class ([app.css](../app.css)), not on the media query, which Chromium doesn't pass into the frame.
- In the app's code, `theme` from `appos-client` says which scheme is on and when it changes.
