/**
 * Fetches a pull request from GitHub and lays it out as files for the agent's virtual filesystem.
 * Runs on fetch only, so Node and Workers share it.
 */
import { originalOf } from "./rewrite.js";
import { sha256hex } from "./timing.js";

export type PrRef = { owner: string; repo: string; pr: number };
export type PrFiles = Record<string, string>;
/** bodySha: sha256 of the PR body as GitHub has it (before originalOf), for rewrite-run.ts. */
export type PrMeta = { title: string; headSha: string; url: string; bodySha?: string };

const API = "https://api.github.com";
const MAX_FILE_BYTES = 400_000;

/** Lockfiles, snapshots and other generated output: listed by name only, never mounted. */
export function isGenerated(path: string): boolean {
  const base = path.split("/").pop() ?? path;
  return (
    /(^|-)lock\.(json|ya?ml)$/.test(base) || // pnpm-lock.yaml, package-lock.json
    /\.lockb?$/.test(base) || // uv.lock, Cargo.lock, poetry.lock, yarn.lock, bun.lockb, Gemfile.lock
    ["go.sum", "npm-shrinkwrap.json", "Package.resolved", "composer.lock", "mix.lock", "flake.lock"].includes(base) ||
    /\.snap$/.test(base) ||
    /(^|\/)__snapshots__\//.test(path) ||
    /\.min\.(js|css)$/.test(base) ||
    /(^|\/)(dist|build|vendor|generated)\//.test(path) ||
    /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|mp4|mov|pdf|zip|gz|wasm)$/i.test(base)
  );
}

export function parsePrRef(input: string): PrRef {
  const m =
    input.match(/^([\w.-]+)\/([\w.-]+)#(\d+)$/) ??
    input.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/) ??
    input.match(/^([\w.-]+)\/([\w.-]+)\/(\d+)$/);
  if (!m) throw new Error(`Not a PR reference: ${input} (want owner/repo#123)`);
  return { owner: m[1]!, repo: m[2]!, pr: Number(m[3]) };
}

function client(token: string) {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "user-agent": "pr-summary",
    "x-github-api-version": "2022-11-28",
  };
  async function get<T>(path: string, accept?: string): Promise<T> {
    const res = await fetch(path.startsWith("http") ? path : API + path, { headers: accept ? { ...headers, accept } : headers });
    if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}: ${(await res.text()).slice(0, 200)}`);
    return (accept?.includes("raw") ? await res.text() : await res.json()) as T;
  }
  async function all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page < 30; page++) {
      const batch = await get<T[]>(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) break;
    }
    return out;
  }
  async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${API}/graphql`, { method: "POST", headers, body: JSON.stringify({ query, variables }) });
    const body = (await res.json()) as { data?: T; errors?: unknown };
    if (!res.ok || !body.data) throw new Error(`GitHub GraphQL ${res.status}: ${JSON.stringify(body.errors).slice(0, 200)}`);
    return body.data;
  }
  return { get, all, graphql };
}

type User = { login: string } | null;
type PullFile = { filename: string; status: string; additions: number; deletions: number; patch?: string; previous_filename?: string };
type ReviewComment = { id: number; in_reply_to_id?: number; path: string; line?: number | null; original_line?: number | null; user: User; body: string; diff_hunk: string };

/** Drops HTML comments, badges and images that bots wrap their text in. */
export const clean = (text: string | null | undefined) =>
  (text ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(picture|source|img)[^>]*>/g, "")
    .replace(/<a [^>]*>\s*<\/a>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Bots fold their analysis and agent prompts into <details>; their point is outside it. */
const cleanBy = (u: User, text: string | null | undefined) => {
  let t = text ?? "";
  if (u?.login.endsWith("[bot]")) for (let prev = ""; prev !== t; ) [prev, t] = [t, t.replace(/<details>(?:(?!<details>)[\s\S])*?<\/details>/g, "")];
  return clean(t);
};

const who = (u: User) => (u ? `@${u.login}` : "@ghost");

export async function headSha(ref: PrRef, token: string): Promise<string> {
  const pr = await client(token).get<{ head: { sha: string } }>(`/repos/${ref.owner}/${ref.repo}/pulls/${ref.pr}`);
  return pr.head.sha;
}

export async function fetchPr(ref: PrRef, token: string): Promise<{ files: PrFiles; meta: PrMeta }> {
  const gh = client(token);
  const base = `/repos/${ref.owner}/${ref.repo}`;
  const pr = await gh.get<{
    title: string;
    body: string | null;
    user: User;
    state: string;
    merged_at: string | null;
    html_url: string;
    labels: { name: string }[];
    base: { ref: string };
    head: { ref: string; sha: string };
    additions: number;
    deletions: number;
    changed_files: number;
  }>(`${base}/pulls/${ref.pr}`);

  const [pullFiles, commits, issueComments, reviews, reviewComments, linked] = await Promise.all([
    gh.all<PullFile>(`${base}/pulls/${ref.pr}/files`),
    gh.all<{ sha: string; commit: { message: string; author: { name: string } | null } }>(`${base}/pulls/${ref.pr}/commits`),
    gh.all<{ user: User; body: string }>(`${base}/issues/${ref.pr}/comments`),
    gh.all<{ user: User; state: string; body: string }>(`${base}/pulls/${ref.pr}/reviews`),
    gh.all<ReviewComment>(`${base}/pulls/${ref.pr}/comments`),
    gh
      .graphql<{ repository: { pullRequest: { closingIssuesReferences: { nodes: { number: number; title: string; body: string; url: string; repository: { nameWithOwner: string } }[] } } } }>(
        `query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){closingIssuesReferences(first:10){nodes{number title body url repository{nameWithOwner}}}}}}`,
        { o: ref.owner, r: ref.repo, n: ref.pr },
      )
      .then((d) => d.repository.pullRequest.closingIssuesReferences.nodes)
      .catch(() => []),
  ]);
  const resolved = await gh
    .graphql<{ repository: { pullRequest: { reviewThreads: { nodes: { isResolved: boolean; comments: { nodes: { databaseId: number }[] } }[] } } } }>(
      `query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100){nodes{isResolved comments(first:1){nodes{databaseId}}}}}}}`,
      { o: ref.owner, r: ref.repo, n: ref.pr },
    )
    .then((d) => new Map(d.repository.pullRequest.reviewThreads.nodes.map((t) => [t.comments.nodes[0]?.databaseId, t.isResolved])))
    .catch(() => new Map<number | undefined, boolean>());

  const files: PrFiles = {};
  const state = pr.merged_at ? "merged" : pr.state;

  files["/pr/description.md"] = [
    `# ${pr.title}`,
    "",
    `${ref.owner}/${ref.repo}#${ref.pr} by ${who(pr.user)}, ${state}. ${pr.head.ref} → ${pr.base.ref}. +${pr.additions} −${pr.deletions} in ${pr.changed_files} files.`,
    pr.labels.length ? `Labels: ${pr.labels.map((l) => l.name).join(", ")}` : "",
    "",
    // A body we rewrote is read as its author wrote it, not as our own summary.
    clean(originalOf(pr.body ?? "")) || "(no description)",
    "",
  ].join("\n");

  const generated = pullFiles.filter((f) => isGenerated(f.filename));
  const source = pullFiles.filter((f) => !isGenerated(f.filename));
  const line = (f: PullFile) => `${f.status.padEnd(8)} +${f.additions} -${f.deletions}\t${f.previous_filename ? `${f.previous_filename} → ` : ""}${f.filename}`;
  files["/pr/files.txt"] = source.map(line).join("\n") + "\n";
  if (generated.length) files["/pr/generated.txt"] = generated.map((f) => f.filename).join("\n") + "\n";

  files["/pr/commits.txt"] = commits.map((c) => `${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0]}`).join("\n") + "\n";

  for (const f of source) {
    files[`/pr/diff/${f.filename}.patch`] = f.patch ?? "(GitHub did not return a patch: file too large or binary)\n";
    if (f.filename.startsWith("api-surface/")) files[`/pr/api-surface/${f.filename.slice("api-surface/".length)}.patch`] = f.patch ?? "";
  }

  // Full post-change contents of every touched, non-generated file, fetched at the head commit from the base repo
  // (PR commits are reachable there even when the fork is gone).
  const live = source.filter((f) => f.status !== "removed");
  for (let i = 0; i < live.length; i += 8) {
    await Promise.all(
      live.slice(i, i + 8).map(async (f) => {
        try {
          const text = await gh.get<string>(`${base}/contents/${f.filename.split("/").map(encodeURIComponent).join("/")}?ref=${pr.head.sha}`, "application/vnd.github.raw+json");
          if (text.length <= MAX_FILE_BYTES) files[`/pr/after/${f.filename}`] = text;
          else files[`/pr/after/${f.filename}`] = text.slice(0, MAX_FILE_BYTES) + `\n… (truncated at ${MAX_FILE_BYTES} bytes)\n`;
        } catch {
          /* submodules, symlinks: the patch is enough */
        }
      }),
    );
  }

  const conv: string[] = [];
  for (const r of reviews) if (r.body?.trim() || r.state !== "COMMENTED") conv.push(`## Review by ${who(r.user)}: ${r.state}\n\n${cleanBy(r.user, r.body)}\n`);
  for (const c of issueComments) conv.push(`## Comment by ${who(c.user)}\n\n${cleanBy(c.user, c.body)}\n`);
  void conv; // the summary is based on the PR content, not the conversation

  const roots = reviewComments.filter((c) => !c.in_reply_to_id);
  const threads = roots.map((root) => {
    const replies = reviewComments.filter((c) => c.in_reply_to_id === root.id);
    return [
      `## ${root.path}:${root.line ?? root.original_line ?? "?"}${resolved.has(root.id) ? (resolved.get(root.id) ? " (resolved)" : " (open)") : ""}`,
      "```diff",
      root.diff_hunk.split("\n").slice(-8).join("\n"),
      "```",
      ...[root, ...replies].map((c) => `**${who(c.user)}:** ${cleanBy(c.user, c.body)}`),
      "",
    ].join("\n");
  });
  void threads;

  for (const issue of linked) {
    files[`/pr/issues/${issue.number}.md`] = `# ${issue.title}\n\n${issue.repository.nameWithOwner}#${issue.number}\n\n${clean(issue.body) || "(no body)"}\n`;
  }

  files["/pr/README"] = [
    `${ref.owner}/${ref.repo}#${ref.pr}, mounted read-only.`,
    "",
    "description.md      title, author, branch, size, PR body",
    "files.txt           status +adds -dels path, one line per touched file",
    "commits.txt         one line per commit",
    "diff/<path>.patch   the patch of each touched file",
    "after/<path>        the full file after the change (deleted files have none)",
    linked.length ? "issues/<n>.md       issues this PR closes" : "",
    source.some((f) => f.filename.startsWith("api-surface/"))
      ? "api-surface/*.patch the repo's public API snapshot diffs (exported signatures, before → after)"
      : "",
    generated.length ? "generated.txt       lockfiles and generated files the PR touches (names only, not mounted)" : "",
  ]
    .filter((l, i) => i < 2 || l)
    .join("\n") + "\n";

  return { files, meta: { title: pr.title, headSha: pr.head.sha, url: pr.html_url, bodySha: await sha256hex(pr.body ?? "") } };
}

export type PrView = {
  title: string;
  bodyHtml: string;
  url: string;
  author: { login: string; avatar: string } | null;
  state: "open" | "closed" | "merged" | "draft";
  headSha: string;
  baseRef: string;
  headRef: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  createdAt: string;
};

type RawPr = {
  title: string;
  body_html?: string;
  html_url: string;
  user: { login: string; avatar_url: string } | null;
  state: string;
  draft?: boolean;
  merged_at: string | null;
  head: { sha: string; ref: string };
  base: { ref: string };
  additions: number;
  deletions: number;
  changed_files: number;
  created_at: string;
};

const toView = (pr: RawPr): PrView => ({
  title: pr.title,
  bodyHtml: pr.body_html ?? "",
  url: pr.html_url,
  author: pr.user && { login: pr.user.login, avatar: pr.user.avatar_url },
  state: pr.merged_at ? "merged" : pr.draft && pr.state === "open" ? "draft" : (pr.state as "open" | "closed"),
  headSha: pr.head.sha,
  baseRef: pr.base.ref,
  headRef: pr.head.ref,
  additions: pr.additions,
  deletions: pr.deletions,
  changedFiles: pr.changed_files,
  createdAt: pr.created_at,
});

/** The PR as GitHub shows it: title, the body rendered by GitHub, and the head commit the summary is keyed on. */
export async function prView(ref: PrRef, token: string): Promise<PrView> {
  return toView(await client(token).get<RawPr>(`/repos/${ref.owner}/${ref.repo}/pulls/${ref.pr}`, "application/vnd.github.full+json"));
}

type Etagged = { etag: string; view: PrView };
const etags = new Map<string, Etagged>();
/**
 * prView with GitHub's ETag: the last answer is kept per token and PR (in memory, then KV), and sent back as
 * If-None-Match, so an unchanged PR is a 304. GitHub still checks the token on every call, so a token that lost
 * access gets its 401 or 404 as before. Returns the status instead of throwing.
 */
export async function prViewCached(
  ref: PrRef,
  token: string,
  kv: KVNamespace,
  defer: (p: Promise<unknown>) => void,
): Promise<{ view: PrView; cached: boolean } | { status: number }> {
  const key = `etag:${await sha256hex(`${token}\n${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.pr}`)}`;
  const hit = etags.get(key) ?? (await kv.get<Etagged>(key, "json")) ?? undefined;
  const res = await fetch(`${API}/repos/${ref.owner}/${ref.repo}/pulls/${ref.pr}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github.full+json",
      "user-agent": "pr-summary",
      "x-github-api-version": "2022-11-28",
      ...(hit ? { "if-none-match": hit.etag } : {}),
    },
  });
  if (res.status === 304 && hit) {
    etags.set(key, hit);
    return { view: hit.view, cached: true };
  }
  if (!res.ok) return { status: res.status };
  const view = toView((await res.json()) as RawPr);
  const etag = res.headers.get("etag");
  if (etag) {
    const v: Etagged = { etag, view };
    etags.set(key, v);
    if (etags.size > 500) etags.delete(etags.keys().next().value!);
    defer(kv.put(key, JSON.stringify(v), { expirationTtl: 86400 }));
  }
  return { view, cached: false };
}

// --- single commits ------------------------------------------------------------------------------------------------
// A commit on a branch that ships without pull requests (nomOS's own main) is summarized like a PR: the same /pr
// layout, the same prompt and checks. Its "head" is the commit itself, so the cache key never moves.

export type CommitRef = { owner: string; repo: string; sha: string };
export type Target = PrRef | CommitRef;
export const isCommit = (t: Target): t is CommitRef => "sha" in t;
/** owner/repo#123 or owner/repo@sha, as people write them. */
export const targetLabel = (t: Target) => (isCommit(t) ? `${t.owner}/${t.repo}@${t.sha.slice(0, 7)}` : `${t.owner}/${t.repo}#${t.pr}`);

/** owner/repo@sha (7–40 hex), or a github.com commit URL. */
export function parseCommitRef(input: string): CommitRef {
  const m = input.match(/^([\w.-]+)\/([\w.-]+)@([0-9a-f]{7,40})$/i) ?? input.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/commit\/([0-9a-f]{7,40})/i);
  if (!m) throw new Error(`Not a commit reference: ${input} (want owner/repo@sha)`);
  return { owner: m[1]!, repo: m[2]!, sha: m[3]!.toLowerCase() };
}

type RawCommit = {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null; committer: { date: string } | null };
  author: { login: string; avatar_url: string } | null;
  stats?: { additions: number; deletions: number };
  files?: PullFile[];
  parents: { sha: string }[];
};

/** Trailers (Co-Authored-By:, Claude-Session:…) say nothing about the change. */
const withoutTrailers = (body: string) =>
  body
    .split("\n")
    .filter((l) => !/^(co-authored-by|signed-off-by|claude-session|tracehub-[\w-]+|change-id|reviewed-by):/i.test(l.trim()))
    .join("\n")
    .trim();

const commitToView = (c: RawCommit): PrView => {
  const [subject, ...rest] = c.commit.message.split("\n");
  const body = withoutTrailers(rest.join("\n"));
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    title: subject ?? c.sha.slice(0, 7),
    bodyHtml: body ? body.split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("\n") : "",
    url: c.html_url,
    author: c.author ? { login: c.author.login, avatar: c.author.avatar_url } : c.commit.author ? { login: c.commit.author.name, avatar: "" } : null,
    state: "merged",
    headSha: c.sha,
    baseRef: c.parents[0]?.sha.slice(0, 7) ?? "",
    headRef: c.sha.slice(0, 7),
    additions: c.stats?.additions ?? 0,
    deletions: c.stats?.deletions ?? 0,
    changedFiles: c.files?.length ?? 0,
    createdAt: c.commit.author?.date ?? c.commit.committer?.date ?? "",
  };
};

/** The commit as GitHub has it, or the status GitHub answered (401 a token it stopped accepting, 404 one that can't see it). */
export async function commitView(ref: CommitRef, token: string): Promise<{ view: PrView } | { status: number }> {
  const res = await fetch(`${API}/repos/${ref.owner}/${ref.repo}/commits/${ref.sha}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "pr-summary", "x-github-api-version": "2022-11-28" },
  });
  if (!res.ok) return { status: res.status === 422 ? 404 : res.status };
  return { view: commitToView((await res.json()) as RawCommit) };
}

/** A commit laid out as /pr, the way fetchPr lays out a pull request. */
export async function fetchCommit(ref: CommitRef, token: string): Promise<{ files: PrFiles; meta: PrMeta }> {
  const gh = client(token);
  const base = `/repos/${ref.owner}/${ref.repo}`;
  const c = await gh.get<RawCommit>(`${base}/commits/${ref.sha}`);
  const view = commitToView(c);
  const changed = c.files ?? [];
  const files: PrFiles = {};
  files["/pr/description.md"] = [
    `# ${view.title}`,
    "",
    `${ref.owner}/${ref.repo}@${c.sha.slice(0, 7)} by ${view.author ? (c.author ? `@${view.author.login}` : view.author.login) : "unknown"}, a single commit (no pull request). +${view.additions} −${view.deletions} in ${changed.length} files.`,
    "",
    withoutTrailers(c.commit.message.split("\n").slice(1).join("\n")) || "(no description beyond the subject)",
    "",
  ].join("\n");
  const generated = changed.filter((f) => isGenerated(f.filename));
  const source = changed.filter((f) => !isGenerated(f.filename));
  const line = (f: PullFile) => `${f.status.padEnd(8)} +${f.additions} -${f.deletions}\t${f.previous_filename ? `${f.previous_filename} → ` : ""}${f.filename}`;
  files["/pr/files.txt"] = source.map(line).join("\n") + "\n";
  if (generated.length) files["/pr/generated.txt"] = generated.map((f) => f.filename).join("\n") + "\n";
  files["/pr/commits.txt"] = `${c.sha.slice(0, 7)} ${view.title}\n`;
  for (const f of source) {
    files[`/pr/diff/${f.filename}.patch`] = f.patch ?? "(GitHub did not return a patch: file too large or binary)\n";
    if (f.filename.startsWith("api-surface/")) files[`/pr/api-surface/${f.filename.slice("api-surface/".length)}.patch`] = f.patch ?? "";
  }
  const live = source.filter((f) => f.status !== "removed");
  for (let i = 0; i < live.length; i += 8) {
    await Promise.all(
      live.slice(i, i + 8).map(async (f) => {
        try {
          const text = await gh.get<string>(`${base}/contents/${f.filename.split("/").map(encodeURIComponent).join("/")}?ref=${c.sha}`, "application/vnd.github.raw+json");
          files[`/pr/after/${f.filename}`] = text.length <= MAX_FILE_BYTES ? text : text.slice(0, MAX_FILE_BYTES) + `\n… (truncated at ${MAX_FILE_BYTES} bytes)\n`;
        } catch {
          /* submodules, symlinks: the patch is enough */
        }
      }),
    );
  }
  files["/pr/README"] = [
    `${ref.owner}/${ref.repo}@${c.sha.slice(0, 7)}, a single commit (this repo ships without pull requests), mounted read-only. Treat it as the PR.`,
    "",
    "description.md      subject, author, size, commit message body",
    "files.txt           status +adds -dels path, one line per touched file",
    "commits.txt         the one commit",
    "diff/<path>.patch   the patch of each touched file",
    "after/<path>        the full file after the change (deleted files have none)",
    source.some((f) => f.filename.startsWith("api-surface/")) ? "api-surface/*.patch the repo's public API snapshot diffs (exported signatures, before → after)" : "",
    generated.length ? "generated.txt       lockfiles and generated files the commit touches (names only, not mounted)" : "",
  ]
    .filter((l, i) => i < 2 || l)
    .join("\n") + "\n";
  return { files, meta: { title: view.title, headSha: c.sha, url: c.html_url } };
}
