# App files

An appOS app is a signed Web Bundle (`.swbn`): a static web app packed into one file and signed by its DID. See [Signing and identity](02-signing.md).

## Install an app

Drag a `.swbn` onto appOS. An unsigned `.wbn` works too: it is signed on this device and becomes an app of your own. To install from a URL, open the home screen with an `install` parameter:

```
/?install=<url-of-bundle>
```

The URL must allow cross-origin requests. Installing the same DID again updates the app and keeps its data.

A share link, `/a/<did>`, opens an app in a tab without installing it. If the DID document lists an update feed (an `AppOSUpdates` service), appOS fetches the newest version from there. Install keeps it.
