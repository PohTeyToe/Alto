/**
 * Which CLI runs the Board module's code: this one, the Alto CLI. The Board CLI's own copy of this file
 * (assistant-ui/board packages/cli/src/edition.ts) says "board" and what asks it; `pnpm -C packages/appos-cli sync:board` leaves this one out.
 */

/** `cli` is also the command, as the CLI's own lines name it. */
export const edition: { cli: "board" | "alto" } = { cli: "alto" };

/** The Alto CLI runs this code. */
export const appos = () => edition.cli === "alto";
