// Alto's apps on the Alto page, each shown by its widget: the widget's file, the app's name and its folder in apps/, which
// its address ends in. Only apps that Registry's widgets already name: the App Store's own list is for its members.
export const APPS: [widget: string, name: string, app: string][] = [
  ["canvas-widget", "Canvas", "canvas"],
  ["pages-widget", "Pages", "pages"],
  ["stickies-widget", "Stickies", "stickies"],
  ["slides-widget", "Slides", "slides"],
  ["chat-panel", "Chat", "chat"],
  ["inbox-widget", "Inbox", "inbox"],
  ["community-widget", "Community", "community"],
  ["calendar-widget", "Calendar", "calendar"],
  ["mail-widget", "Mail", "mail"],
  ["brain-dump-widget", "Brain Dump", "braindump"],
  ["favorite-files", "Library", "browse"],
  ["video", "Preview", "preview"],
  ["tic-tac-toe-widget", "Tic-tac-toe", "tictactoe"],
  ["shiplog-widget", "Shiplog", "shiplog"],
  ["pr-summaries-widget", "PR Summaries", "prsummary"],
];

export const appHref = (app: string) => `https://alto-os.com/a/did:web:alto-os.com:apps:${app}`;
