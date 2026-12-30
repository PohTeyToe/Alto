// What Alto gives an app, each as a demo that calls it for real, in the page's order.
import type { Pieces } from "../../../../kit/shared/pieces.ts";

export const DEMOS: Pieces = [
  ["ask-model", "Ask a model", "alto.LanguageModel. The app needs no key and no server: the answer comes from the AI provider the person set up in Alto, who bills them. Alto asks them first."],
  ["recent-files", "Recent files", "alto.files. An app lists the person's files of its own kind, on every host they use, and opens one in a tab. It never sees another app's files here."],
  ["this-file", "This file", "alto.liveFile and alto.ready. Which file the page was opened on, where it lives, and which build is running."],
  ["share-file", "Share", "alto.share. Alto's own sheet, over the file that is open. The app has no accounts and no invitations of its own to keep."],
  ["dictate", "Dictate", "alto.voice. Speech to words, with the service the person picked in Alto. It listens until it is stopped."],
  ["tab-badge", "Tab badge", "alto.setBadge. A count on the app's tab, for what waits there. Zero takes it away."],
  ["share-selection", "Share a selection", "alto.setSelection. What is selected goes to the assistant beside the app, so a question can be about it. An app that says nothing shares nothing."],
  ["open-link", "Open a link", "alto.openExternal. A page outside Alto, from a press. The app stays where it is."],
];
