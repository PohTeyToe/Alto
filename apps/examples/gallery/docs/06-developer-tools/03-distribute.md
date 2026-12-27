# Sign an app and ship updates

Send a signed `.wbn` if people should be able to install your app in Alto. To offer updates, put the signed files and a small JSON feed on a public website. You can use static hosting. You don’t have to run an app server.

If you [made a draft inside Alto](../05-building-apps/01-build-in-alto.md), the **Publish** menu can [do this for you](../05-building-apps/02-publish-an-app.md). For [an app embedded on your own site](../03-embed-an-app.md), you can start with an unsigned bundle.

## Choose an identity

Start in the [reading-time project](02-local-development.md) with the [CLI installed](01-cli.md). Run this **once per app**. Use a private location outside your project and everything you serve or commit.

```sh
mkdir -p "$HOME/.alto-keys"
alto keygen "$HOME/.alto-keys/reading-time.key"
```

By default your public key identifies your app. Alto calls this ID a `did:key`. The app can show **Unverified publisher**. A key identifies the same signer across releases without establishing who owns it. Keep a secure backup of the private key. Anyone who has it can sign as this app. If you lose it, a replacement key makes a different app, even with the same name and URL.

If you want a domain as the identity, read [Use a domain](#use-a-domain) before your first release. The development key from `alto dev` is separate.

## Make a release

Choose one of the following paths. If you expect to distribute updates, include the feed from the start.

### One file to pass around

From the project directory, sign a single build.

```sh
alto sign . --key "$HOME/.alto-keys/reading-time.key" --build 1 --out ../reading-time.wbn
```

Drop `reading-time.wbn` onto Alto’s Home screen. Check the name, open it and try the calculator. To update this copy by hand, sign the next change with the same key and a higher build, then open the new file in Alto.

### A file that checks for updates

Choose a public HTTPS address you control. In the Vite project, create `public/manifest.webmanifest`. Replace the example URL with the exact address your JSON file will have. Use build 1 for a new identity, or a higher number if you already signed a build above.

```json
{
  "name": "Reading time",
  "start_url": "/",
  "version": "1.0.0",
  "alto": {
    "apis": [],
    "build": 1,
    "update": "https://downloads.example.com/reader/updates.json"
  }
}
```

```sh
alto publish . --key "$HOME/.alto-keys/reading-time.key" --out ../reader-releases
```

**This writes files locally.** Look in `../reader-releases` for a signed `.wbn` and `updates.json`. The feed lists the bundle filename in `src`. Upload the bundle first, then the feed, keeping them in the same directory. Only upload release files.

- Serve the URLs directly over HTTPS on port 443, without a login, cookies or redirects. Send `Access-Control-Allow-Origin: *` on the feed and the bundles. Alto reads them in the browser.
- Use `application/json` for the feed and `application/webbundle` for the bundles. Keep the feed within 256 KiB and 1,000 entries. Aim for bundles under 32 MiB so they also work on paths that download the entire file.
- Test both URLs in a signed-out browser. A site that returns an HTML landing page for missing files won’t work.

## Try the first update

1. Download the first signed `.wbn`. In a clean Alto profile, choose **New → App file → Choose a file** and select it. Open the app and check the version. Keep this profile for the update test.
2. Change something visible, set `version` to `"1.0.1"` and `alto.build` to `2` (or the next unused number). Run the same `alto publish` command in the same directory. Upload the new bundle, then the changed feed.
3. On Home, open **App info** from the app’s menu. Look under **Updates**, choose **Check for updates** and follow any prompts. When you see **Update ready**, close the app tab and open it again from Home. The calculator should say **Version 1.0.1**.

**Open by URL** works differently. For a signed `.wbn` URL, Alto follows what’s at that address. Use **App file** to test the release feed. Your static host should support [byte ranges](../03-embed-an-app.md#serve-a-signed-bundle) for bundles Alto reads as needed.

The version is a display label of 1–64 characters. The **build** is the positive integer Alto compares. Use a fresh, higher build for each new bundle, including a fix that restores older code. Test that code against files written by newer versions first.

People can choose **Automatic**, **Ask first** or **Off**. Automatic updates wait for a chance to switch versions. Expect old and new clients to overlap.

## Keep a beta channel

Add a `channels` object beside `update` inside `alto`. The example below is the value of `channels`. Ship a stable build that declares it so people can select **Channel → Beta** in **App info**.

```json
{
  "beta": "https://downloads.example.com/reader/updates-beta.json"
}
```

Use a fresh build number across **all** channels. Publish to beta first.

```sh
alto publish . --key "$HOME/.alto-keys/reading-time.key" --out ../reader-releases --channel beta
```

Upload the beta files for testing. When ready, promote the exact same bundle.

```sh
alto promote ../reader-releases --from beta --to stable
```

Upload the updated stable feed. If you chose other feed names, pass their `.json` paths relative to your current directory to `--from` and `--to`. Switching back from beta keeps the installed build until stable offers a higher one.

For automatic numbering, omit `alto.build`. The CLI reads each live feed you name and the feeds in `--out`, then adds one to the highest build. An unpublished feed should return HTTP 404. Run one release at a time.

## Use a domain

With a domain identity such as `did:web:example.com:apps:reader`, Alto looks up the keys your domain authorizes. Keep the domain, document and signing process under your control. Use the identity for **one** app.

1. Run `alto keygen "$HOME/.alto-keys/domain-reader.key" --did did:web:example.com:apps:reader`, substituting your domain and path.
2. Serve the **public JSON document** it prints at the indicated URL, here `https://example.com/apps/reader/did.json`. Set `Access-Control-Allow-Origin: *`. Keep the private key off the site.
3. Set `alto.did` to that exact ID in the manifest and use the matching key and `--did` with `alto sign` or `alto publish`. If the domain document names an update feed, it takes precedence over `alto.update`. Keep the two in sync.

## When a release doesn’t show up

- **No Updates section.** Check the manifest inside the installed bundle. A feed added after someone installed the app won’t be discovered by a key-only copy without a feed. Send them the new bundle.
- **Check failed.** Inspect the feed and bundle requests in the browser’s Network panel. Verify the status, content, CORS header, paths, signing identity and build numbers.
- **It installed as a second app.** Check which key or domain you used. Keep the old copy until you’ve accounted for its files. Removing it can delete device-only data.

See [the manifest reference](../07-app-development/01-manifest.md) for the other fields Alto reads.
