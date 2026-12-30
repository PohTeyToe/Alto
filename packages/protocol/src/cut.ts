// Text shortened on purpose, to be shown: a title, a name, the start of something long. Words somebody is to keep are never cut (alto-ui/too-long).

/** The first `max` characters of `text`, never half an emoji. */
export const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, "").trim();
