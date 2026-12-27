# Connect an outside service

Use a connection when an app should act as the person using it. Alto holds the sign-in or key. Your app sends a request and receives the response, which may contain private information. For a key you pay for and manage as the publisher, see [backend secrets](06-backends.md).

## Read a GitHub login

Start with a bundled app using [the SDK](02-sdk.md). Merge this into the `alto` object in its manifest. Rebuild and open the new bundle in Alto.

```json
{
  "connections": {
    "github": { "scopes": ["read"] }
  }
}
```

Add a button and a place for the answer to `index.html`.

```html
<button id="account">Show my GitHub login</button>
<p id="result" role="status"></p>
```

In the page module, make the request only after the person presses the button.

```js
import { alto } from "@alto-os/sdk";

const button = document.querySelector("#account");
const result = document.querySelector("#result");

button.onclick = async () => {
  button.disabled = true;
  result.textContent = "Checking GitHub…";
  try {
    const response = await alto.github.fetch("/user");
    if (!response.ok) {
      result.textContent = "GitHub returned " + response.status + ".";
      return;
    }
    const { login } = await response.json();
    result.textContent = "Connected as @" + login;
  } catch (error) {
    const messages = {
      "not-connected": "Sign in to Alto and connect GitHub in Settings, then try again.",
      reconnect: "Reconnect GitHub in Settings, then try again.",
      denied: "Access to GitHub is off for this app.",
    };
    result.textContent = messages[error.code] ?? "Couldn’t check GitHub. Try again later.";
  } finally {
    button.disabled = false;
  }
};
```

1. With a test account, [connect GitHub](../03-ai-and-agents/02-app-permissions.md#connect-an-outside-service). Alto may offer to do this on the first call. Press the button again after connecting.
2. Decline the app’s request. The rest of the app should still work.
3. In **Settings → App permissions**, choose **Ask again**. Press the button and allow the app. You should see your GitHub login.

A successful call to `/user` doesn’t guarantee access to a particular repository. Check `await alto.github.permission(owner, repo)` for `"admin"`, `"maintain"`, `"write"`, `"triage"`, `"read"` or `null`. Handle a failed request even after checking. A private repository may also need the GitHub App installed.

## Choose the access you need

Put each provider you use under `alto.connections`.

| Field | Value | What it allows |
| --- | --- | --- |
| `github` | `{ "scopes": ["read"] }` | Reads on GitHub’s API, including GraphQL queries. |
| `github` | `{ "scopes": ["write"] }` | Changes as well as reads. Ask for this only if the app makes changes. |
| `atproto` | `{ "scopes": ["repo:app.bsky.feed.post"] }` | Create, update or delete this record type on the person’s Atmosphere account. No general reads. |
| `custom` | `true` | Ask the person to add a server, such as their own API. |

A provider connection and the app’s grant are separate. Increasing scopes can cause a new prompt. `await alto.connections.list()` shows the connections this app can use now. An empty list doesn’t tell you whether the person has an account elsewhere.

## Make a request

`alto.github.fetch("/user")` is shorthand for `alto.connections.fetch("github", "https://api.github.com/user")`. The general form takes a connection ID, a full HTTPS URL on that connection’s server and optional `{ method, headers, body }`.

- The body can be text or an object to encode as JSON. Set the content type your API expects. Leave out credentials. Use this for text responses. Check `response.ok` and handle redirects yourself.
- For Atmosphere, use the server from the connection’s `url`. Use POST to `/xrpc/com.atproto.repo.createRecord`, `putRecord` or `deleteRecord` under the same prefix. Specify the allowed `collection` and leave out `repo`. Show what will be published and to which account before sending.
- For a custom server, call `await alto.connections.add({ url, label })` from a deliberate action. Explain the service and display its address. The person signs in or supplies a key in Alto’s dialog. Use the returned `id` for requests. To remove it, ask first, then call `await alto.connections.remove(id)`.

## From a LiveWorker

On a supporting host, `this.env.alto.connections` provides `list()` and `fetch()`. For a provider, the request runs as the current caller. A schedule or webhook has no signed-in caller. A backend can’t put a permission prompt on screen.

**Custom connections can be shared through a file.** By default, adding one while running a hosted file can let that file’s worker use it for the owner and editors. Explain this before connecting. Restrict server operations to what those people should be able to do. Keep private responses out of shared state.

## When a request fails

| Code | Action |
| --- | --- |
| `not-declared` or `scope` | Check the built manifest, method and provider grant. |
| `ask` | Make the first request in the page where Alto can ask. |
| `not-connected` or `reconnect` | Offer a way to open Settings. Let the person retry after connecting. |
| `denied` | Keep the rest of the app available. Don’t ask in a loop. |
| `host` or `not-found` | Check the exact server and refresh the list of connections. The person may have removed one. |
| `no-caller` | Run the action in the signed-in person’s request. |
| `unavailable` | If the request could change something, check what happened before retrying. |
