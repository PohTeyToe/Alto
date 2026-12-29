// Words somebody is asked about, or told they went, shown so that none of them hide (agents/assistant/start-sheet.tsx, host-calls.ts).

/** The words as they go, with what the eye can't see shown: characters that draw nothing or turn the direction as their number, and long runs of empty lines as how many. The joiner inside an emoji stays. */
export function plainly(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/(?!\n|\t|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d(?=\p{Extended_Pictographic}))[\p{C}\p{Zl}\p{Zp}\u034f\u115f\u1160\u2800\u3164\uffa0]/gu, (c) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`)
    .replace(/(?:^[^\S\n]*\n){4,}/gm, (run) => `[${run.split("\n").length - 1} empty lines]\n`);
}
