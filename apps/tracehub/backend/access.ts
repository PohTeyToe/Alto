// Who may read and upload a repository's traces on this host: the one place the host decides it. Every route asks
// here, per repository, before it reads or stores anything.
//
// Open question (AUI-695): the hosted TraceHub's rule is GitHub write access to the repository (PRIVACY.md, "Who sees
// a trace"); appOS can't see GitHub access yet. Until that is settled this answers by the file's roles, the only
// identity the platform vouches for here: someone with a role reads, owners and editors upload. Either answer replaces
// the body of `access` and nothing else.
import type { RepoScope } from "../upstream/tracehub/src/storage/keys";

export type Role = "owner" | "editor" | "viewer";
export interface Caller {
  user?: string;
  roles: Role[];
  via?: string;
}

export interface Access {
  read: boolean;
  upload: boolean;
  /** Why not, in words the CLI prints. */
  reason?: string;
}

export async function access(caller: Caller & { user: string }, _scope: RepoScope): Promise<Access> {
  const read = caller.roles.length > 0;
  const upload = caller.roles.some((r) => r === "owner" || r === "editor");
  return {
    read,
    upload,
    ...(!read ? { reason: "You have no role in this TraceHub host." } : !upload ? { reason: "Viewers read this TraceHub host; ask its owner to make you an editor to upload." } : {}),
  };
}
