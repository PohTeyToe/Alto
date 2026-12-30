// Whether a comment is being written somewhere on the page: its words are only in its field (CommentField, comments.tsx)
// until it is sent. The field marks itself while sending it would change something: words in a new one, other words in
// one that is edited (the same words, or none, is a cancel). Dictate asks before the page starts again for the
// microphone (assistant/dictate.ts).
export const TALK_FIELD = "talk-field";
export const UNSENT = "data-unsent";
export const commenting = (): boolean => !!document.querySelector(`.${TALK_FIELD}[${UNSENT}]`);
