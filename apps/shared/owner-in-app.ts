// Who may read or change what a file keeps secret (a pasted token, a provider's key, a sign-in): its owner, in the
// app's own page. One rule for every LiveWorker that keeps one.

/** A LiveWorker's caller (env.alto.caller()), as far as the rule reads it. */
export type Caller = { role?: string; via?: string; web?: boolean; signed?: boolean; serving?: unknown };

/**
 * Whether the call is the file's owner's own, from the app's page. Not a command line's or an agent's (`via`), not
 * another file's, not the open web's or a signed address's, and not the host's own call for another app (`serving`).
 */
export const ownerInApp = (c: Caller | undefined): boolean => c?.role === "owner" && !c.via && !c.web && !c.signed && !c.serving;
