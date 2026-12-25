/**
 * Whether apps made on a device before Dec 19, 2026 that have files in the cloud move to a new key there (AUI-1139;
 * device-moves.ts, workers/cloud/own-moves.ts). Off: the cloud takes no such move and no browser brings one. The code
 * that reads them is live first, so a version it goes back to never shows or loses a move.
 */
export const KEY_MOVES_ON: boolean = false;
