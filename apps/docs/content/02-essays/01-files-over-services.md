# Files over services

## Software for the masses

Building software used to be hard. It needed specialized teams, and teams needed funding. So we made software for the masses instead of for individuals: one app for millions of people, built by whoever could afford to build it.

Multi-user software was the hardest of all. So it became cloud-hosted, closed source, hard to host and shaped around a server. In large part that wasn't because it's best for users. It was because the people with the skills were organized and funded to build it that way. The economics shaped the architecture.

## AI unwinds it

Now one person can build what used to take a team. You no longer need VC funding to make a simple app, and simple apps get commoditized. I wrote about what that looks like day to day in [Malleable software](https://simonfarshid.com/posts/malleable-software).

When building is cheap, different things matter:

- Independence from the developer. The app keeps working after they lose interest.
- Owning your copy and your data.
- Changing it yourself, or asking your agent to.
- Software close to the actual user, so their needs show up instead of the median user's.

None of these work when the app is a URL to someone else's server.

## Files over services

Today an app is a service. You get access to it, but no copy. When the company shuts down or changes its plans, your app goes with it.

appOS turns that around. The app is a file. You own it. You can send it to a friend, fork it and run it anywhere.

I call it a live file: a file that runs. It has its own code, storage, schedule and access list. Sharing the file shares that one thing. If someone sends you a file, you open it and it runs. There is no install step.

## We've been here before

Desktop computers were document-centric. You double-clicked a document and the OS found the app. Apps were tools. Documents were what you owned.

In the 90s, OpenDoc and OLE compound documents tried to go further. The document was the container, and apps were parts inside it. It was too complex for developers, and vendors had little reason to back it. Apple killed OpenDoc in 1997.

The closest ancestor is HyperCard. A stack was one file with the UI, the data and the scripts. You sent someone a stack and it ran. The app was the file.

Mobile flipped this. iOS was app-centric by design: your data lived inside the app, and there was no Files app until 2017. SaaS went further still. The vendor's server owns the data, and files disappeared.

None of them had the network part. A HyperCard stack couldn't be shared live. A live file is closer to a stack with its own backend.

## Why it's safe now

Office had live documents too. Macros and ActiveX became one of the main ways computers got infected, because they ran with all of your permissions.

The web changed that. Every web page is untrusted code that runs safely, billions of times a day. An appOS file runs in the browser's sandbox, on its own origin, with no access to other apps. To the browser it's one more web page. What's left is trust: who made this file, and what it's allowed to reach.

## Infrastructure as code in reverse

The live part has to run somewhere. The usual answer is a platform: keep your state in our objects, call our APIs. Once that's in your code, you're tied to that vendor, and nobody else will want to get behind it.

appOS does the reverse. App code only touches web standards. Each file's backend is one [WinterTC](https://wintertc.org) fetch handler: a request comes in, a response goes out. Cloudflare, Deno, Vercel, Node and Bun all agree on that API. Any host can run it however it likes, and your code never references a hosted service.

Sync stays out of the spec. Sync engines are young, and tying the file format to one of them would be a mistake. Apps bring their own library. WinterTC is the one backend standard people already agree on, so that's the whole contract.

## What appOS is

appOS is a home screen of live files. An app is a Signed Web Bundle, identified by a DID. Every app runs on its own sandbox origin. A file's backend runs on any host that speaks WinterTC.

It's early. The details are under Spec, starting with [App files](../01-spec/01-app-files.md) and [Cloud backends](../01-spec/04-cloud.md).
