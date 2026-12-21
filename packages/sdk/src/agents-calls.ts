// The calls of alto.agents (index.ts), which the build tools look for in an app's code (apis.ts), as files-calls.ts
// lists alto.files's. Nothing to import: index.ts reads it as a type, apis.ts in Node.

/** Every call of alto.agents: index.ts fails to compile while this and alto.agents differ. */
export const AGENTS_CALLS = ["start", "attach", "list", "detach", "end", "watch", "show"] as const;
