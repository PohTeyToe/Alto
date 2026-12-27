# Web apps as files

Imagine two friends running a festival. They each open a counter app at a different door. What makes them count the same guests?

They have **two copies of the app** and **one shared file**. The app contains the buttons and the code for recording an arrival. The file holds the arrivals for this festival and decides who can record them.

## How web apps became services

In many web apps, the same company writes the software, runs the server and stores everyone’s data. Closing that service can make it hard to open your work again.

Alto separates those jobs. A developer can send you an app as a file. You can run it in Alto, and when it needs somewhere to keep shared data, use a file host such as Alto cloud. The author doesn’t need to operate a festival service.

## An app is a file

A [web bundle](#/file-format) (`.wbn`) holds pages and assets. It can also hold backend code. Its [manifest](07-app-development/01-manifest.md) describes how to start the app, the APIs it uses and what kinds of files it can open.

Alto checks a signed bundle against its app identity, called a **DID**. That identity is how Alto recognizes an [update](06-developer-tools/03-distribute.md), even if you downloaded the new bundle somewhere else. Two apps called *Counter* can have different identities.

You can also open a development build or [embed an unsigned app on your own site](03-embed-an-app.md). Those copies have different rules for identity and updates.

## Your data is files too

When you make an event, the host creates a **LiveWorker** for that file. It runs code from the app and has its own database. In the festival example, a tap on **Add guest** sends one request to the file.

1. The host identifies the caller and their access to the file.
2. The app’s backend checks that they can edit and records the arrival.
3. Both doors can read the new total. With [live sync](07-app-development/04-statewire.md), the other screen updates as well.

A second event gets a separate file with its own guest count. You can share the first one with a friend and keep the second one private.

## As safe as opening a website?

An app runs in a browser sandbox on its own origin. The shell, the part of Alto around the app, mediates requests such as using AI or the microphone. The host runs the backend separately.

A signature identifies a release. It can’t tell you whether the author is trustworthy. An app can read what you give it and can send data elsewhere. Review the publisher and [app permissions](03-ai-and-agents/02-app-permissions.md) before using it with private information.

## What changes

| You send someone | They get |
| --- | --- |
| The signed counter app | A copy of the software. They can start their own event. |
| A link to the festival file with view access | The running total for your event. |
| Edit access to that file | A way to count guests with you. |
| A download of the attendance list | A snapshot they can keep. Later arrivals won’t appear there. |

## What it isn’t

A hosted file lives on one host. You still depend on that host and on any outside services the app needs. Offline behavior varies. A device-only draft can disappear when the browser clears storage. Keep separate [copies of important work](02-apps-and-files/04-copies-and-trash.md).

To see the pieces together, [build the shared counter](07-app-development/03-live-files.md). For something smaller, [make a tally in the browser](05-building-apps/01-build-in-alto.md).
