# Review app permissions

Check the app name, publisher and action on the prompt. Give the app the access it needs for the task you’re doing. If a request surprises you, choose **Don’t allow**.

## Change your answer

Open the account menu and choose **Settings → App permissions**. Find the app and the permission.

- **Turn off** stops future use of that permission.
- **Ask again** clears your decision. Go back to the app and repeat the action to see the question again.
- **Allow**, where shown, gives access directly. For AI or a connection with choices, use **Ask again** so you can review them.

You can also open **App info** from the app’s menu on Home. If Alto says a choice is waiting to save, check your connection and confirm the change in Settings before relying on it on another device.

## What the prompt means

| Request | What the app can do if you allow it |
| --- | --- |
| AI | Send text and files to your configured AI service. [Check where requests go and what you pay](03-ai-and-voice.md#control-spending). |
| Microphone | Use your microphone while open. Your browser may also ask for permission. |
| Names of files, apps and chats | List names, including items shared with you, and link to them. Reading contents requires separate access. |
| Clipboard | Read what you’ve copied while using the app, starting the next time it opens. |
| Local network | Try to reach devices on your network, such as a home server. |
| Notifications | Send alerts to devices where you’ve enabled notifications. These may appear on a lock screen. |
| Agent sessions | Ask to start a coding agent with the file open, see your sessions on that file and end ones the app started. |

**Sharing a file with a person** and **giving an app permission** are separate decisions. Removing a person from a file doesn’t change the app’s permissions. If you connected an [external assistant to a file](06-connect-an-agent.md#revoke-access), revoke it in **Share**. Turning off a permission can’t recall information already sent. [What apps can see](../04-help/02-your-data.md).

## Connect an outside service

Under **Settings → Connections**, choose the service and **Connect**. Complete its sign-in, return to the app and try the action again. You can be connected to a service and still decline an individual app’s request to use it.

- For **GitHub**, check whether the app asks to read or also change repositories, issues and pull requests. For a private repository, its owner may need to install Alto’s GitHub App and include that repository.
- An **Atmosphere** grant lets the app publish the record types it names, including changes and deletions. Other people can see the published records.
- For a **server** requested by an app, check the exact host before you supply a key or sign in. Use the Alto connection dialog.

Choose **Disconnect** or **Remove** in Connections to stop using a service through Alto. To block just one app, use **App permissions** instead.
