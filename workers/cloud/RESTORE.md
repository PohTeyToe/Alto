# Taking a file back to an earlier moment

For whoever runs Alto Cloud, by hand, for the worst case: a bug, a deploy or a mistake lost or broke a file's data. One file at a time, up to 30 days back. Nothing in Alto shows it, and no app, owner or agent on a file can do it: `restore.ts` says why. Anybody with our Cloudflare login can, an agent on a computer that has it too.

**Never rehearsed on Cloudflare.** Local development has no history to restore from. Do the rehearsal below before you count on this.

## 1. Find the file and the moment

You need the app's DID, the file's id (`cloud-<Class>-<key>`) and a time just before the damage, with its zone. The `files` table in an export of its owner's `Drive` object (named by their user id) has each file's `app`, `id` and name. Worker logs go back 7 days: search `appos-cloud` for the app's DID and `actor-trashed`, `upgraded` or `runner-error`. If a deploy did it, take the moment before that deploy.

Often a few lost rows are all that is missing. Look first (`cf` 1.2.0 or later): this touches nothing and doesn't wake the file.

```sh
umask 077; mkdir look && cd look
NAME=$(printf 'room\n%s\n%s\n%s' "<app DID>" "<Class>" "<key>")
cf durable-objects export --worker appos-cloud --class AppRunner --name "$NAME" --timestamp 2026-12-20T17:30:00Z -o then.sqlite
```

The app's own tables are in a second database inside the object. If the export has only Alto's tables, it can't show the app's data; that says nothing about a restore. It is someone's private file: ask its owner first when you can, and delete the folder when you are done.

## 2. Restore

Not in the 10 minutes after a deploy of the cloud: a file may still start on the version before it.

Tell the owner: **everything written to the file since then goes.** Ask everyone to close it, or their page may send its newer changes again.

```sh
node scripts/restore.mjs run "<app DID>" cloud-<Class>-<key> 2026-12-20T17:30:00Z
```

It shows the file and asks you to type its id and the time. Keep the id it prints. The file must have been made at least a minute before that time, and a copy finished.

For a few seconds the file is shut: everyone gets "Alto is restoring this file", its schedules wait, and what was connected is cut off. Only one restore runs at a time.

- **The way back,** for 30 days: `node scripts/restore.mjs undo <id>` makes the file what it was just before the restore. What was written after the restore goes.
- **If it breaks off,** the file is shut, or will be the next time it starts. `node scripts/restore.mjs finish <id>` goes on from there. If the file isn't rewound yet, `node scripts/restore.mjs cancel <id>` gives it up instead, and says so when it is too late. No other restore begins before one of the two.
- **If it says nothing was changed,** the file is open again as it was. Try again, or another time.

The logs have `restore-started`, `restore-rewound`, `restore-access-back` and `restore-done`. Between the second and the third the file has the old list of who may open it, and answers nobody. If the bucket takes over a second to answer the file as it starts then, or fails (`restore-shut-unread`), the file opens with the old list until the bucket answers, or the restore is done. Both cut off whoever got in, but what they wrote stays: look for it. The restore needs the same bucket, so wait until it answers, and run `finish`. The record, `restores/<id>.json` in `appos-blobs`, stays: `undo` needs it.

## What it does and doesn't bring back

| | after a restore |
| --- | --- |
| **The app's data, its schedules, sign-ins the app keeps in the file** | As they were then. Schedules due since run at once, so a reminder or an email can go out twice. A sign-in ended since may need doing again. |
| **Who may open the file:** people, links, invites, agents, open to the web, webhook URL, connections | As now. Someone removed since stays out. The app's `onAccess` hears what its data doesn't know. |
| **Rights the app keeps in its own data** | As they were then, too: Alto can't tell them from other data. Example: a name an agent session had on the Board and its owner took back returns. Take it away again. |
| **Name, folder, Trash** | As now. |
| **The app's build** | The one of that moment, or the last one if that was pruned. It then updates as any file does, and `onUpgrade` runs again. |
| **Attachments** | Not brought back. One deleted since is still gone: the app finds nothing there. One replaced since may show its newer content. One added since stays in `appos-blobs`, where no file names it, under the prefix `run` prints as `attachments`. |
| **A file deleted for good** | Can't be brought back with this. |
| **Other files, other services** | An app that wrote to another file, GitHub or a mailbox doesn't take that back. |

## The rehearsal

With a made-up file and two accounts kept for tests, never a person's, in an app that has text, sharing, attachments and a live connection. About 25 minutes, most of it waiting. It touches that one file only.

Before it, by itself: one restore at a time rests on R2 writing `restores/shut.json` only if nobody else has since. With another key, write it 20 times at once with `If-None-Match: *`, then 20 times at once with `If-Match` and the etag it had: one write is stored each time. Repeat 10 times, and delete the key.

1. As the owner: write "one", add attachment A, share the file with the second account as an editor. Wait five minutes. Note the time, with its zone.
2. Write "two", delete A, add attachment B, remove the second account. Wait five minutes.
3. As the second account, ask for the file and open its live connection (a WebSocket, or the app's event stream) several times a second, and log each answer with its time. As the owner, keep one live connection open. Go on through steps 4 and 5.
4. `run` to a time before the file was made: refused. `run` to the noted time, and meanwhile `run` again in a second terminal: refused, naming the first.
   - Expect "one", A listed and empty, B gone from the file, and the second account still out.
   - The second account's log has no answer but "not a member" and "restoring", and no connection that opened.
   - The owner's connection was cut, and reconnects once the file is open.
   - From the logs, the gap: from `restore-rewound` to `restore-access-back`.
   - A CLI that asked for the file with the device sign-in, and was approved just before, polls all the while: it hears `authorization_pending`, then gets its tokens once the file is open.
5. `undo`. Expect "two" and B, and the second account still out.
6. Delete the file for good. `run` again: expect "There is no such file".
7. Write here what happened and how long the gap was, and take out the warning at the top.

Stop at the first step that differs. The file is made up, so nothing needs saving. Only this can show that the app's own data goes back with the rest.
