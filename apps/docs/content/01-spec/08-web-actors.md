# Web actors

Draft.

```json
{
  "name": "Draw",
  "appos": {
    "actors": {
      "Board": { "main": "board.js" }
    }
  }
}
```

- The app manifest lists the app's actors: a name and the module that implements it.
- An actor is one instance of that class with its own state, addressed by an id.
- The app asks to create an actor. The host decides where it runs: this device, a cloud host, or a peer.
- The app code is the same wherever the actor runs, and only uses web standards.
- One authoritative actor per file. Clients talk to it; it orders every change.
- The host API creates actors (on a server, on this device, in the browser) and loads existing ones.
- An app can be a viewer over several actors at once, e.g. a private board and a team board.
- Auth lives outside the app. The platform assigns roles and claims; the app decides what each claim may do.
- Sharing is an API: the app gets a share call and designs its own share sheet.
