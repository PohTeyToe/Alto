// Whether a comment is being written somewhere on the page: its words are only in its field (CommentField, comments.tsx)
// until it is sent. Dictate asks before the page starts again for the microphone (assistant/dictate.ts).
export const TALK_FIELD = "talk-field";
export const commenting = (): boolean => [...document.querySelectorAll<HTMLTextAreaElement>(`.${TALK_FIELD} textarea`)].some((field) => field.value.trim() !== "");
