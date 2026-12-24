/**
 * The CLI's version as src/update.ts (the Board CLI's copy) declares it, whatever expression it is given. The one-file
 * CLI gets the version there at build time (scripts/cli-bundle.ts), and a copy without the line is refused at the push
 * (sync-board.mjs --verify): it would stop every deploy.
 */
export const VERSION_LINE = /^export const CLI_VERSION\b[^=]*=[\s\S]*?;$/m;
