#!/usr/bin/env node
import { appendFileSync, chmodSync, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, statfsSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify, styleText } from "node:util";
import process$1, { stdin, stdout } from "node:process";
import f__default from "node:readline";
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/args.ts
var VALUE_FLAGS = /* @__PURE__ */ new Set([
	"pr",
	"from",
	"timeout",
	"repo",
	"session",
	"host"
]);
function parseArgs(argv) {
	const positional = [];
	const flags = {};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--") return {
			positional,
			flags,
			rest: argv.slice(i + 1)
		};
		if (arg === "-h") {
			flags["help"] = true;
			continue;
		}
		if (!arg.startsWith("--")) {
			positional.push(arg);
			continue;
		}
		const [name, value] = arg.slice(2).split(/=(.*)/s, 2);
		if (value !== void 0) flags[name] = value;
		else if (VALUE_FLAGS.has(name) && i + 1 < argv.length) flags[name] = argv[++i];
		else flags[name] = true;
	}
	return {
		positional,
		flags,
		rest: []
	};
}
function flagValue(args, name) {
	const value = args.flags[name];
	return typeof value === "string" ? value : void 0;
}
function prOf(args, required = false) {
	const raw = flagValue(args, "pr");
	if (raw === void 0 && !required) return void 0;
	const pr = Number(raw);
	if (!Number.isSafeInteger(pr) || pr < 1) throw new Error(required ? "--pr <number> is required; see \"tracehub context --help\"" : "--pr <number> must be a pull request number");
	return pr;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/github.ts
var GITHUB = "https://github.com";
var GITHUB_API = "https://api.github.com";
var CLIENT_ID_DEFAULT = "Iv23limQrRDTbi0xJG3f";
var ENV_CLIENT_ID = "TRACEHUB_GITHUB_CLIENT_ID";
var REQUEST_TIMEOUT_MS$2 = 15e3;
var ACCESS_TOKEN_LIFE_S = 28800;
var SLOW_DOWN_S = 5;
function clientId(env = process.env) {
	return env[ENV_CLIENT_ID] || CLIENT_ID_DEFAULT;
}
var GitHubRefusal = class extends Error {
	code;
	constructor(code, description) {
		super(`${code} ${description}`.trim());
		this.code = code;
	}
};
function githubClient(env = process.env, fetchFn = fetch) {
	return {
		clientId: clientId(env),
		fetchFn
	};
}
async function answerOf(res) {
	let answer = {};
	try {
		answer = await res.json();
	} catch {}
	if (typeof answer["error"] === "string") {
		const description = answer["error_description"];
		throw new GitHubRefusal(answer["error"], typeof description === "string" ? description : "");
	}
	if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
	return answer;
}
async function post(client, path, form) {
	const body = new URLSearchParams({
		client_id: client.clientId,
		...form
	});
	return answerOf(await client.fetchFn(`${GITHUB}${path}`, {
		method: "POST",
		headers: {
			accept: "application/json",
			"content-type": "application/x-www-form-urlencoded",
			"user-agent": "tracehub-cli"
		},
		body: body.toString(),
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS$2)
	}));
}
function tokensOf(answer) {
	const { access_token, refresh_token, expires_in } = answer;
	if (typeof access_token !== "string") throw new Error("GitHub sent no access token");
	const life = typeof expires_in === "number" ? expires_in : ACCESS_TOKEN_LIFE_S;
	return {
		accessToken: access_token,
		refreshToken: typeof refresh_token === "string" ? refresh_token : null,
		expiresAt: Date.now() + life * 1e3
	};
}
async function startDeviceLogin(client) {
	const { device_code, user_code, verification_uri, interval, expires_in } = await post(client, "/login/device/code", {});
	if (typeof device_code !== "string" || typeof user_code !== "string" || typeof verification_uri !== "string" || typeof expires_in !== "number") throw new Error("GitHub sent no device code");
	return {
		deviceCode: device_code,
		userCode: user_code,
		verificationUri: verification_uri,
		intervalS: typeof interval === "number" ? interval : SLOW_DOWN_S,
		expiresAt: Date.now() + expires_in * 1e3
	};
}
var sleep$1 = (ms) => new Promise((done) => setTimeout(done, ms));
async function awaitTokens(client, device, wait = sleep$1) {
	const form = {
		device_code: device.deviceCode,
		grant_type: "urn:ietf:params:oauth:grant-type:device_code"
	};
	let intervalS = device.intervalS;
	while (Date.now() < device.expiresAt) {
		await wait(intervalS * 1e3);
		try {
			return tokensOf(await post(client, "/login/oauth/access_token", form));
		} catch (err) {
			if (!(err instanceof GitHubRefusal)) throw err;
			if (err.code === "slow_down") intervalS += SLOW_DOWN_S;
			else if (err.code !== "authorization_pending") throw err;
		}
	}
	throw new GitHubRefusal("expired_token", "");
}
async function refreshTokens(client, refreshToken) {
	return tokensOf(await post(client, "/login/oauth/access_token", {
		grant_type: "refresh_token",
		refresh_token: refreshToken
	}));
}
async function loginOf(client, token) {
	const { login } = await answerOf(await githubResponse("/user", token, REQUEST_TIMEOUT_MS$2, client.fetchFn));
	if (typeof login !== "string") throw new Error("GitHub named no user");
	return login;
}
async function githubGet(path, token) {
	const res = await githubResponse(path, token);
	if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}`);
	return res.json();
}
async function pullCommits(repo, number, token) {
	const base = `/repos/${repo.owner}/${repo.repo}/pulls/${number}`;
	const pull = await githubGet(base, token);
	const commits = [];
	for (let page = 1; page <= 3; page++) {
		const listed = await githubGet(`${base}/commits?per_page=100&page=${page}`, token);
		for (const c of listed) commits.push({
			sha: c.sha,
			message: c.commit?.message ?? "",
			authorAt: c.commit?.author?.date ?? "",
			committedAt: c.commit?.committer?.date ?? ""
		});
		if (listed.length < 100) break;
	}
	return {
		author: pull.user?.login ?? "",
		head: pull.head?.ref ?? "",
		commits
	};
}
function githubResponse(path, token, timeoutMs = REQUEST_TIMEOUT_MS$2, fetchFn = fetch, redirect) {
	return fetchFn(`${GITHUB_API}${path}`, {
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${token}`,
			"user-agent": "tracehub-cli",
			"x-github-api-version": "2022-11-28"
		},
		...redirect ? { redirect } : {},
		signal: AbortSignal.timeout(timeoutMs)
	});
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/files.ts
function readJsonObject(file) {
	if (!existsSync(file)) return {};
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8"));
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : {};
	} catch {
		return {};
	}
}
function listDir(dir) {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}
function fileEntry(file) {
	try {
		const stat = statSync(file);
		return stat.isFile() ? {
			file,
			mtimeMs: stat.mtimeMs
		} : void 0;
	} catch {
		return;
	}
}
var NEWLINE$1 = 10;
function firstLineOf(file) {
	const fd = openSync(file, "r");
	try {
		const chunk = Buffer.alloc(65536);
		const parts = [];
		for (;;) {
			const read = readSync(fd, chunk, 0, chunk.length, null);
			const bytes = chunk.subarray(0, read);
			const end = bytes.indexOf(NEWLINE$1);
			parts.push(Buffer.from(end === -1 ? bytes : bytes.subarray(0, end)));
			if (read === 0 || end !== -1) break;
		}
		return Buffer.concat(parts).toString("utf8");
	} finally {
		closeSync(fd);
	}
}
function* walkClaudeTranscripts(projectsDir, sessionFile) {
	const sessions = sessionFile ? [sessionFile] : listDir(projectsDir).flatMap((project) => listDir(join(projectsDir, project)).map((name) => join(projectsDir, project, name)));
	for (const path of sessions) {
		if (!sessionFile && path.endsWith(".jsonl")) {
			const entry = fileEntry(path);
			if (entry) yield {
				...entry,
				id: basename(path, ".jsonl")
			};
			continue;
		}
		const parent = sessionFile ?? `${path}.jsonl`;
		const dir = join(sessionFile ? sessionFile.replace(/\.jsonl$/, "") : path, "subagents");
		for (const name of listDir(dir).sort()) {
			if (!/^agent-[A-Za-z0-9_-]+\.jsonl$/.test(name)) continue;
			const entry = fileEntry(join(dir, name));
			if (entry) yield {
				...entry,
				id: basename(name, ".jsonl"),
				parent
			};
		}
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/paths.ts
var GIT_STATE_DIR = "tracehub";
var ENV_SESSION_ID = "TRACEHUB_ID";
var ENV_DISABLE = "TRACEHUB";
var ENV_SHARE_PARENT = "TRACEHUB_PARENT";
var ENV_CLAUDE_CONFIG_DIR = "CLAUDE_CONFIG_DIR";
var ENV_CODEX_HOME = "CODEX_HOME";
var ENV_TEST = "TRACEHUB_TEST";
var ENV_TEST_PUSH_BUDGET = "TRACEHUB_TEST_PUSH_BUDGET_MS";
var ENV_TEST_CALL_WAIT = "TRACEHUB_TEST_CALL_WAIT_MS";
var ENV_TEST_FREE_BYTES = "TRACEHUB_TEST_FREE_BYTES";
function override(name) {
	const value = process.env[name];
	if (value === void 0 && (process.env["TRACEHUB_TEST"] !== void 0 || process.env["VITEST"] !== void 0)) throw new Error(`${name} must be set while ${ENV_TEST} or VITEST is`);
	return value;
}
function home() {
	return override("TRACEHUB_HOME") ?? homedir();
}
function agentDir(variable, fallback) {
	return process.env[variable] || join(home(), fallback);
}
function claudeProjectsDir() {
	return join(agentDir(ENV_CLAUDE_CONFIG_DIR, ".claude"), "projects");
}
function codexSessionsDir() {
	return join(agentDir(ENV_CODEX_HOME, ".codex"), "sessions");
}
function opencodeDb() {
	return join(home(), ".local", "share", "opencode", "opencode.db");
}
function configDir() {
	const base = override("XDG_CONFIG_HOME") ?? join(home(), ".config");
	return join(base, "tracehub");
}
function consentFile() {
	return join(configDir(), "consent.json");
}
function providersFile() {
	return join(configDir(), "providers.json");
}
function encodeClaudeCwd(cwd) {
	return cwd.replace(/[^A-Za-z0-9-]/g, "-");
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/host.ts
var HOSTED_API_URL = "https://assisted-by.aui.dev";
var HOSTED_WEB_URL = "https://tracehub.aui.dev";
var ENV_TRACEHUB = "TRACEHUB_URL";
`${HOSTED_WEB_URL}`;
var REQUEST_TIMEOUT_MS$1 = 15e3;
var SIGN_IN_TIMEOUT_MS = 6e5;
var REFRESH_BEFORE_EXPIRY_MS$1 = 3e5;
function hostFile() {
	return join(configDir(), "host.json");
}
function savedHost() {
	const { url } = readJsonObject(hostFile());
	return typeof url === "string" && url ? url : void 0;
}
function currentHost(env = process.env) {
	const forced = env[ENV_TRACEHUB]?.replace(/\/+$/, "");
	if (forced) return {
		api: forced,
		web: forced,
		app: false
	};
	const saved = savedHost();
	if (saved) return {
		api: saved,
		web: saved,
		app: true
	};
	return {
		api: HOSTED_API_URL,
		web: HOSTED_WEB_URL,
		app: false
	};
}
var isHosted = (url) => [HOSTED_API_URL, HOSTED_WEB_URL].includes(new URL(url).origin);
function parseHostUrl(input) {
	let url;
	try {
		url = new URL(input.trim());
	} catch {
		return { error: "Type the host's address, https://…" };
	}
	const local = [
		"localhost",
		"127.0.0.1",
		"[::1]"
	].includes(url.hostname);
	if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return { error: "A host's address starts with https://" };
	if (url.search || url.hash || url.username || url.password) return { error: "Type the address alone, without ? or #" };
	if (isHosted(url.href)) return {
		url: HOSTED_API_URL,
		app: false
	};
	if (url.pathname.replace(/\/+$/, "") === "") return { error: "That is a site, not a host: copy the TraceHub file's address (Files → Copy link)" };
	return {
		url: url.href.replace(/\/+$/, ""),
		app: true
	};
}
function saveHost(url) {
	const file = hostFile();
	if (!url) {
		rmSync(file, { force: true });
		return;
	}
	mkdirSync(configDir(), {
		recursive: true,
		mode: 448
	});
	writeFileSync(file, `${JSON.stringify({ url }, null, 2)}\n`, { mode: 384 });
}
var HostSignInError = class extends Error {};
function tokensFile() {
	return join(configDir(), "hosts.json");
}
function readAllTokens() {
	return readJsonObject(tokensFile());
}
function readHostTokens(url) {
	const t = readAllTokens()[url];
	return t && typeof t.accessToken === "string" ? t : void 0;
}
function writeHostTokens(url, tokens) {
	const all = readAllTokens();
	if (tokens) all[url] = tokens;
	else delete all[url];
	const file = tokensFile();
	if (!Object.keys(all).length) {
		if (existsSync(file)) rmSync(file, { force: true });
		return;
	}
	mkdirSync(configDir(), {
		recursive: true,
		mode: 448
	});
	writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`, { mode: 384 });
	chmodSync(file, 384);
}
function forgetHostTokens(url) {
	if (url) {
		const had = !!readHostTokens(url);
		writeHostTokens(url, void 0);
		return had;
	}
	const had = existsSync(tokensFile());
	rmSync(tokensFile(), { force: true });
	return had;
}
var b64url = (bytes) => bytes.toString("base64url");
async function getJson(url, init = {}, fetchFn = fetch) {
	const res = await fetchFn(url, {
		redirect: "error",
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS$1),
		...init,
		headers: {
			accept: "application/json",
			"user-agent": "tracehub-cli",
			...init.headers
		}
	});
	const body = await res.json().catch(() => ({}));
	return {
		status: res.status,
		body
	};
}
async function authServerOf(host, fetchFn) {
	const origin = new URL(host).origin;
	const { status, body } = await getJson(`${origin}/.well-known/oauth-authorization-server`, {}, fetchFn);
	const on = (u) => {
		try {
			return typeof u === "string" && new URL(u).origin === origin;
		} catch {
			return false;
		}
	};
	const methods = body["code_challenge_methods_supported"];
	if (status !== 200 || body["issuer"] !== origin || !on(body["authorization_endpoint"]) || !on(body["token_endpoint"]) || !Array.isArray(methods) || !methods.includes("S256")) throw new HostSignInError(`${origin} doesn't sign the CLI in as an appOS host does (no OAuth metadata, ${status})`);
	return body;
}
async function tokenRequest(endpoint, form, fetchFn) {
	const { status, body } = await getJson(endpoint, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams(form).toString()
	}, fetchFn);
	const { access_token, refresh_token, expires_in } = body;
	if (status === 200 && typeof access_token === "string") return {
		clientId: form["client_id"],
		tokenEndpoint: endpoint,
		accessToken: access_token,
		refreshToken: typeof refresh_token === "string" ? refresh_token : null,
		expiresAt: Date.now() + (typeof expires_in === "number" ? expires_in : 3600) * 1e3
	};
	const description = body["error_description"] ?? body["error"];
	return { error: typeof description === "string" ? description : `${status}` };
}
function loopback(state) {
	return new Promise((ready, fail) => {
		let settle;
		const code = new Promise((ok, no) => settle = {
			ok,
			no
		});
		const server = createServer((req, res) => {
			const url = new URL(req.url ?? "/", "http://127.0.0.1");
			if (url.pathname !== "/callback") {
				res.writeHead(404).end();
				return;
			}
			const page = (text) => res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(`${text}\n`);
			if (url.searchParams.get("state") !== state) {
				page("This sign-in isn't the one tracehub started. Close this tab.");
				return;
			}
			const got = url.searchParams.get("code");
			if (got) {
				page("tracehub is signed in. Close this tab and go back to it.");
				settle.ok(got);
			} else {
				page("The sign-in didn't happen. Close this tab.");
				settle.no(new HostSignInError(url.searchParams.get("error_description") ?? url.searchParams.get("error") ?? "The sign-in was cancelled in the browser."));
			}
		});
		server.on("error", fail);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			const port = typeof address === "object" && address ? address.port : 0;
			const timer = setTimeout(() => settle.no(new HostSignInError("The sign-in timed out.")), SIGN_IN_TIMEOUT_MS);
			ready({
				port,
				code,
				close: () => {
					clearTimeout(timer);
					server.close();
				}
			});
		});
	});
}
async function resolveHost(host, fetchFn) {
	const url = new URL(host);
	try {
		const { status, body } = await getJson(`${url.origin}/.well-known/oauth-protected-resource${url.pathname}`, {}, fetchFn);
		const resource = body["resource"];
		const servers = body["authorization_servers"];
		if (status === 200 && typeof resource === "string" && Array.isArray(servers) && servers.some((s) => typeof s === "string" && new URL(s).origin === new URL(resource).origin) && new URL(resource).pathname.replace(/\/+$/, "") === url.pathname.replace(/\/+$/, "")) return resource.replace(/\/+$/, "");
	} catch {}
	return host;
}
async function signInToHost(host, options) {
	const as = await authServerOf(host, options.fetchFn);
	const clientId = options.clientId ?? "https://tracehub.aui.dev/cli/appos-client.json";
	const verifier = b64url(randomBytes(32));
	const state = b64url(randomBytes(24));
	const back = await loopback(state);
	try {
		const redirect = `http://127.0.0.1:${back.port}/callback`;
		const url = new URL(as.authorization_endpoint);
		const query = {
			response_type: "code",
			client_id: clientId,
			redirect_uri: redirect,
			code_challenge: b64url(createHash("sha256").update(verifier).digest()),
			code_challenge_method: "S256",
			resource: host,
			state
		};
		for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
		options.openBrowser(url.href);
		const code = await back.code;
		const tokens = await tokenRequest(as.token_endpoint, {
			grant_type: "authorization_code",
			code,
			client_id: clientId,
			redirect_uri: redirect,
			code_verifier: verifier,
			resource: host
		}, options.fetchFn);
		if ("error" in tokens) throw new HostSignInError(`appOS didn't sign tracehub in: ${tokens.error}`);
		writeHostTokens(host, tokens);
		return tokens;
	} finally {
		back.close();
	}
}
async function hostAccessToken(host, fetchFn) {
	const tokens = readHostTokens(host);
	const again = `run "tracehub setup" to sign in to ${host}`;
	if (!tokens) throw new HostSignInError(`not signed in to this TraceHub host; ${again}`);
	if (tokens.expiresAt - Date.now() > REFRESH_BEFORE_EXPIRY_MS$1) return tokens.accessToken;
	if (!tokens.refreshToken) {
		writeHostTokens(host, void 0);
		throw new HostSignInError(`the sign-in to this TraceHub host ended; ${again}`);
	}
	const next = await tokenRequest(tokens.tokenEndpoint, {
		grant_type: "refresh_token",
		refresh_token: tokens.refreshToken,
		client_id: tokens.clientId,
		resource: host
	}, fetchFn);
	if ("error" in next) {
		if (readHostTokens(host)?.refreshToken === tokens.refreshToken) writeHostTokens(host, void 0);
		throw new HostSignInError(`the sign-in to this TraceHub host ended (${next.error}); ${again}`);
	}
	writeHostTokens(host, next);
	return next.accessToken;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/uploadPolicy.ts
var UPLOAD_OWNER = "assistant-ui";
var UPLOAD_POLICY_ERROR = "trace uploads require one unambiguous GitHub repository owned by assistant-ui; nothing was uploaded";
function parseGitHubRemote(remote) {
	const match = /^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(remote);
	if (!match) return void 0;
	const repo = match[2].toLowerCase();
	if (repo === "." || repo === "..") return void 0;
	return {
		owner: match[1].toLowerCase(),
		repo
	};
}
function parseUploadRemote(remote) {
	const target = parseGitHubRemote(remote);
	return target?.owner === "assistant-ui" ? target : void 0;
}
function sameTarget(a, b) {
	return a.owner === b.owner && a.repo === b.repo;
}
function repositoryOfRemotes(remotes) {
	const repos = remotes.map(parseGitHubRemote);
	const first = repos[0];
	return first && repos.every((repo) => repo && sameTarget(first, repo)) ? first : void 0;
}
function targetOfUploadRemotes(remotes) {
	const repo = repositoryOfRemotes(remotes);
	return repo?.owner === "assistant-ui" ? repo : void 0;
}
async function githubRepository(repo, token, timeoutMs, fetchFn, check) {
	if (timeoutMs <= 0) throw new Error("upload budget exhausted; nothing was uploaded");
	let response;
	try {
		response = await githubResponse(`/repos/${repo.owner}/${repo.repo}`, token, timeoutMs, fetchFn, "error");
	} catch {
		throw new Error(`GitHub could not verify ${check}; nothing was uploaded`);
	}
	if (!response.ok) throw new Error(`GitHub answered ${response.status} when verifying ${check}; nothing was uploaded`);
	return response.json();
}
async function verifyUploadOwnership(target, token, timeoutMs, fetchFn = fetch) {
	const parsed = parseUploadRemote(`https://github.com/${target.owner}/${target.repo}`);
	if (!parsed || !sameTarget(parsed, target)) throw new Error(UPLOAD_POLICY_ERROR);
	const data = await githubRepository(target, token, timeoutMs, fetchFn, "repository ownership");
	if (data?.owner?.type !== "Organization" || data.owner.login?.toLowerCase() !== "assistant-ui" || data.full_name?.toLowerCase() !== `${target.owner}/${target.repo}`) throw new Error(UPLOAD_POLICY_ERROR);
}
async function verifyFork(fork, target, token, timeoutMs, fetchFn = fetch) {
	const data = await githubRepository(fork, token, timeoutMs, fetchFn, "the fork's parent");
	if (data?.fork !== true || data.full_name?.toLowerCase() !== `${fork.owner}/${fork.repo}` || data.parent?.full_name?.toLowerCase() !== `${target.owner}/${target.repo}`) throw new Error(`${fork.owner}/${fork.repo} is not a fork of ${target.owner}/${target.repo}; nothing was uploaded`);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/tracehub.ts
var REQUEST_TIMEOUT_MS = 15e3;
function tracehubUrl(env = process.env) {
	return currentHost(env).api;
}
function webUrl(env = process.env) {
	return currentHost(env).web;
}
async function bearerFor(baseUrl, githubToken) {
	const host = currentHost();
	return host.app && baseUrl === host.api ? hostAccessToken(host.api) : githubToken;
}
var TracehubError = class extends Error {
	status;
	body;
	constructor(status, message, body = {}) {
		super(message);
		this.status = status;
		this.body = body;
	}
};
async function errorOf(res) {
	let body = {};
	try {
		body = await res.json();
	} catch {}
	const message = typeof body["error"] === "string" ? `${res.status === 413 ? "413 " : ""}${body["error"]}` : `${res.status} ${res.statusText}`;
	return new TracehubError(res.status, message, body);
}
var TracehubClient = class {
	baseUrl;
	token;
	deadline;
	verified = /* @__PURE__ */ new Map();
	constructor(baseUrl, token, opts = {}) {
		this.baseUrl = baseUrl;
		this.token = token;
		this.deadline = opts.deadline;
	}
	timeLeft() {
		if (this.deadline === void 0) return REQUEST_TIMEOUT_MS;
		return Math.min(REQUEST_TIMEOUT_MS, this.deadline - Date.now());
	}
	verifyTarget(target) {
		const key = `${target.owner}/${target.repo}`;
		let verified = this.verified.get(key);
		if (!verified) {
			verified = verifyUploadOwnership(target, this.token, this.timeLeft());
			this.verified.set(key, verified);
		}
		return verified;
	}
	async verifyPush(push) {
		await this.verifyTarget(push.target);
		if (push.fork) await verifyFork(push.fork, push.target, this.token, this.timeLeft());
	}
	get app() {
		const host = currentHost();
		return host.app && this.baseUrl === host.api;
	}
	async request(method, path, body) {
		const timeLeft = this.timeLeft();
		if (timeLeft <= 0) throw new TracehubError(0, "upload budget exhausted");
		const json = body === void 0 ? void 0 : JSON.stringify(body);
		const gzipped = json !== void 0 && this.app;
		const res = await fetch(`${this.baseUrl}${path}`, {
			method,
			headers: {
				"user-agent": "tracehub-cli",
				authorization: `Bearer ${await bearerFor(this.baseUrl, this.token)}`,
				...json === void 0 ? {} : { "content-type": gzipped ? "application/gzip" : "application/json" }
			},
			...json === void 0 ? {} : { body: gzipped ? gzipSync(json) : json },
			signal: AbortSignal.timeout(timeLeft)
		});
		if (!res.ok) throw await errorOf(res);
		return res;
	}
	async putTrace(target, traceId, name, upload, commit) {
		await this.verifyTarget(target);
		const repo = `/repos/${target.owner}/${target.repo}`;
		const stored = await (await this.request("PUT", `${repo}/traces/${traceId}/sessions/${name}`, upload)).json();
		if (commit && this.app) await this.request("PUT", `${repo}/commits/${commit}/traces/${traceId}`);
		return stored;
	}
	async retractTrace(target, traceId) {
		return await (await this.request("DELETE", `/repos/${target.owner}/${target.repo}/traces/${traceId}`)).json();
	}
	async linkCommit(target, sha, traceId) {
		await this.verifyTarget(target);
		const repo = `/repos/${target.owner}/${target.repo}`;
		return await (await this.request("PUT", `${repo}/commits/${sha}/traces/${traceId}`)).json();
	}
	async checkPull(target, number) {
		await this.verifyTarget(target);
		const repo = `/repos/${target.owner}/${target.repo}`;
		await this.request("POST", `${repo}/pulls/${number}/check`);
	}
	async putContext(target, number, context) {
		await this.verifyTarget(target);
		const repo = `/repos/${target.owner}/${target.repo}`;
		return await (await this.request("PUT", `${repo}/pulls/${number}/context`, { context })).json();
	}
	async deleteContext(target, number, refs) {
		await this.verifyTarget(target);
		const repo = `/repos/${target.owner}/${target.repo}`;
		const query = refs.map((ref) => `ref=${encodeURIComponent(ref)}`).join("&");
		return await (await this.request("DELETE", `${repo}/pulls/${number}/context?${query}`)).json();
	}
};
async function readPage(path, token) {
	const origin = new URL(webUrl()).origin;
	const url = new URL(`${webUrl()}${path}.json`);
	if (url.origin !== origin) throw new Error(`page URL must be on ${origin}`);
	const res = await fetch(url.href, {
		headers: {
			authorization: `Bearer ${await bearerFor(tracehubUrl(), token)}`,
			"user-agent": "tracehub-cli"
		},
		redirect: "manual",
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
	});
	if (!res.ok) throw await errorOf(res);
	return await res.json();
}
async function traceSessions(target, traceId, token) {
	try {
		return ((await readPage(`/t/${target.owner}/${target.repo}/${traceId}`, token)).sessions ?? []).map((s) => `${s.agent}:${s.id}`);
	} catch (err) {
		if (err instanceof TracehubError && err.status === 404) return void 0;
		throw err;
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/protocol/trailers.ts
var WEB_URL = "https://tracehub.aui.dev";
var ID = /^[0-9a-f]{16}$/;
var LINE = /^[ \t]*Assisted-by:[ \t]*(?:\S*\/)?([0-9a-f]{16})[ \t]*$/gm;
function isTraceId(s) {
	return ID.test(s);
}
function traceUrl(target, id, base = WEB_URL) {
	return `${base}/t/${target.owner.toLowerCase()}/${target.repo.toLowerCase()}/${id}`;
}
function traceIds(message) {
	return [...new Set([...message.matchAll(LINE)].map((m) => m[1]))];
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/git/git.ts
var MAX_BUFFER = 268435456;
var localEnvVars;
function git(args, opts = {}) {
	localEnvVars ??= execFileSync("git", ["rev-parse", "--local-env-vars"], {
		encoding: "utf8",
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		]
	}).trim().split("\n");
	const env = { ...opts.env ?? process.env };
	for (const name of localEnvVars) delete env[name];
	return execFileSync("git", args, {
		encoding: "utf8",
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		],
		maxBuffer: MAX_BUFFER,
		...opts,
		env
	}).toString().trimEnd();
}
function tryGit(args, opts = {}) {
	try {
		return git(args, opts);
	} catch {
		return;
	}
}
function repoRoot(cwd = process.cwd()) {
	return tryGit(["rev-parse", "--show-toplevel"], { cwd });
}
function gitDir(cwd = process.cwd()) {
	return tryGit([
		"rev-parse",
		"--path-format=absolute",
		"--git-common-dir"
	], { cwd });
}
function headTimestampMs(cwd) {
	const seconds = Number(tryGit([
		"log",
		"-1",
		"--format=%ct",
		"HEAD"
	], { cwd }));
	return Number.isFinite(seconds) && seconds > 0 ? seconds * 1e3 : void 0;
}
function originUrl(cwd) {
	return tryGit([
		"remote",
		"get-url",
		"origin"
	], { cwd }) || void 0;
}
function remoteUrls(cwd, name) {
	const urls = [];
	for (const mode of [[], ["--push"]]) {
		const found = tryGit([
			"remote",
			"get-url",
			...mode,
			"--all",
			name
		], { cwd });
		if (!found) return [];
		urls.push(...found.split("\n"));
	}
	return urls;
}
function pushedRefs(input) {
	return input.split("\n").filter(Boolean).map((line) => {
		const fields = line.trim().split(/\s+/);
		const [, local, , previous] = fields;
		if (fields.length !== 4 || !local || !previous || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(local) || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(previous)) throw new Error("invalid pre-push input; traces stay pending until the next push");
		return {
			local,
			previous
		};
	});
}
function tracesOfCommits(cwd, args) {
	const fields = git([
		"log",
		"--format=%H%x00%B%x00",
		...args
	], { cwd }).split("\0");
	const commits = /* @__PURE__ */ new Map();
	for (let i = 0; i + 1 < fields.length; i += 2) for (const id of traceIds(fields[i + 1])) if (!commits.has(id)) commits.set(id, fields[i].trim());
	return commits;
}
function pushedCommits(cwd, remote, input) {
	const commits = /* @__PURE__ */ new Map();
	const known = tryGit(["remote"], { cwd })?.split("\n").includes(remote);
	for (const { local, previous } of pushedRefs(input)) {
		if (/^0+$/.test(local)) continue;
		const args = [local];
		if (!/^0+$/.test(previous)) {
			if (!tryGit([
				"rev-parse",
				"--verify",
				`${previous}^{commit}`
			], { cwd })) throw new Error("remote base commit is not available locally; traces stay pending until the next push");
			args.push(`^${previous}`);
		}
		if (known) args.push("--not", `--remotes=${remote}`);
		const fields = git([
			"log",
			"--format=%H%x00%P%x00%B%x00",
			...args
		], { cwd }).split("\0");
		for (let i = 0; i + 2 < fields.length; i += 3) {
			const sha = fields[i].trim();
			const message = fields[i + 2];
			commits.set(sha, {
				sha,
				subject: message.trim().split("\n")[0],
				traceIds: traceIds(message),
				merge: fields[i + 1].trim().includes(" ")
			});
		}
	}
	return [...commits.values()];
}
function pushedTraces(cwd, remote, input) {
	const traces = /* @__PURE__ */ new Map();
	for (const { sha, traceIds } of pushedCommits(cwd, remote, input)) for (const id of traceIds) if (!traces.has(id)) traces.set(id, sha);
	return traces;
}
function branchPushTraces(cwd) {
	if (!tryGit([
		"rev-parse",
		"--verify",
		"HEAD"
	], { cwd })) return /* @__PURE__ */ new Map();
	const upstream = tryGit([
		"rev-parse",
		"--verify",
		"@{upstream}"
	], { cwd });
	return tracesOfCommits(cwd, ["HEAD", ...upstream ? [`^${upstream}`] : ["--not", "--remotes"]]);
}
function tracesInPushedHistory(cwd, input, wanted) {
	const locals = pushedRefs(input).map((ref) => ref.local).filter((local) => !/^0+$/.test(local));
	if (!wanted.length || !locals.length) return /* @__PURE__ */ new Map();
	const commits = tracesOfCommits(cwd, [
		"--fixed-strings",
		...wanted.map((id) => `--grep=${id}`),
		...locals
	]);
	return new Map([...commits].filter(([id]) => wanted.includes(id)));
}
function commitOfTrace(cwd, traceId) {
	return tryGit([
		"log",
		"--all",
		"--fixed-strings",
		`--grep=${traceId}`,
		"--format=%H",
		"-n",
		"1"
	], { cwd }) || void 0;
}
function addedLines(cwd, sha) {
	return parseAddedLines(tryGit([
		"-c",
		"core.quotePath=false",
		"show",
		"--first-parent",
		"--format=",
		"--no-color",
		"--no-ext-diff",
		"--unified=0",
		sha
	], { cwd }) ?? "");
}
function parseAddedLines(diff) {
	const added = /* @__PURE__ */ new Map();
	let lines;
	let previous;
	let inHunk = false;
	for (const line of diff.split("\n")) if (line.startsWith("diff --git ")) {
		inHunk = false;
		lines = void 0;
		previous = void 0;
	} else if (!inHunk && (line.startsWith("--- ") || line.startsWith("+++ "))) {
		let path = line.slice(4).replace(/\t$/, "");
		if (path.startsWith("\"")) try {
			path = JSON.parse(path);
		} catch {}
		if (line.startsWith("--- ")) previous = path.startsWith("a/") ? path.slice(2) : void 0;
		else {
			lines = void 0;
			const file = path.startsWith("b/") ? path.slice(2) : path === "/dev/null" ? previous : void 0;
			if (file) {
				lines = added.get(file) ?? [];
				added.set(file, lines);
			}
		}
	} else if (line.startsWith("@@")) inHunk = true;
	else if (inHunk && line.startsWith("+")) lines?.push(line.slice(1));
	return added;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/protocol/harness.ts
var LABELS = {
	"ci-monitor-event": "CI monitor",
	"task-notification": "Task notification",
	"system-reminder": "System reminder",
	"command-name": "Command",
	"command-message": "Command",
	"command-args": "Command",
	"local-command-stdout": "Command output",
	"local-command-stderr": "Command output",
	"local-command-caveat": "Command output",
	"bash-input": "Shell",
	"bash-stdout": "Shell output",
	"bash-stderr": "Shell output",
	"user-prompt-submit-hook": "Hook"
};
var WRAPPER = /^\s*<([a-z]+(?:-[a-z]+)+)(?:\s[^>]*)?>/;
var INTERRUPT = /^\s*\[Request interrupted by user[^\]]*\]\s*$/;
var HOOK = /^\s*(Stop|SubagentStop|PreToolUse|PostToolUse|UserPromptSubmit|SessionStart|PreCompact|Notification) hook (?:feedback|blocking error)[^:\n]*:/;
var oneLine = (text) => text.replace(/<[^>]+>/g, " ").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
var inner = (text, tag) => new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(text)?.[1];
function summaryOf(tag, text) {
	if (tag === "task-notification") return oneLine(inner(text, "summary") ?? inner(text, "status") ?? "");
	if (tag.startsWith("command-")) {
		const name = inner(text, "command-name")?.trim();
		const args = inner(text, "command-args")?.trim();
		if (name) return [name, args].filter(Boolean).join(" ");
	}
	return oneLine(inner(text, tag) ?? text);
}
function harnessEvent(text) {
	if (INTERRUPT.test(text)) return {
		label: "Interrupted",
		summary: "Request interrupted by user"
	};
	const hook = HOOK.exec(text);
	if (hook) return {
		label: "Hook",
		summary: oneLine(text.slice(hook[0].length)) || `${hook[1]} hook`
	};
	const tag = WRAPPER.exec(text)?.[1];
	const label = tag && LABELS[tag];
	if (!tag || !label || !text.includes(`</${tag}>`)) return void 0;
	return {
		label,
		summary: summaryOf(tag, text)
	};
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/transcript/transcript.ts
function sliceTranscript(t, cutoffMs) {
	const events = t.events.filter((e) => {
		const ts = Date.parse(e.ts);
		return Number.isNaN(ts) || ts <= cutoffMs;
	});
	return {
		...t,
		events
	};
}
function* parseJsonl(text) {
	for (const line of typeof text === "string" ? text.split("\n") : text) {
		if (!line.trim()) continue;
		try {
			yield JSON.parse(line);
		} catch {
			continue;
		}
	}
}
var FILE_ARG_KEYS = [
	"file_path",
	"path",
	"notebook_path",
	"filePath"
];
var FIRST_ARG_KEYS = [
	"command",
	"cmd",
	"pattern",
	"query",
	"url",
	"description",
	"prompt",
	"skill",
	...FILE_ARG_KEYS
];
function nonEmptyString(value) {
	return typeof value === "string" && value !== "";
}
function firstArg(input) {
	if (typeof input === "string") return input;
	if (Array.isArray(input)) return input.map(String).join(" ");
	if (!input || typeof input !== "object") return "";
	const args = input;
	for (const key of FIRST_ARG_KEYS) {
		const value = args[key];
		if (nonEmptyString(value)) return value;
		if (Array.isArray(value) && value.length) return value.map(String).join(" ");
	}
	return Object.values(args).find(nonEmptyString) ?? "";
}
var EDIT_TOOLS = /^(write|edit|multiedit|create_file|str_replace_editor|str_replace_based_edit_tool)$/i;
var lines = (text) => typeof text === "string" && text !== "" ? text.split("\n") : [];
function firstString(args, keys) {
	return keys.map((key) => args[key]).find(nonEmptyString);
}
var PATCH_FILE = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/;
var PATCH_MOVE = /^\*\*\* Move to: (.+)$/;
function patchEdits(patch) {
	const edits = [];
	let edit;
	for (const line of patch.split("\n")) {
		const file = PATCH_FILE.exec(line) ?? PATCH_MOVE.exec(line);
		if (file) {
			if (PATCH_MOVE.test(line) && edit) edit.path = file[1].trim();
			else edits.push(edit = {
				path: file[1].trim(),
				removed: [],
				added: []
			});
			continue;
		}
		if (!edit || line.startsWith("***") || line.startsWith("@@")) continue;
		if (line.startsWith("+")) edit.added.push(line.slice(1));
		else if (line.startsWith("-")) edit.removed.push(line.slice(1));
	}
	return edits;
}
function editsOf(name, input) {
	if (typeof input === "string") return /apply_patch|patch/i.test(name) ? patchEdits(input) : [];
	if (!input || typeof input !== "object") return [];
	const args = input;
	const patch = firstString(args, [
		"patchText",
		"patch",
		"input"
	]);
	if (patch && /^\*\*\* Begin Patch/m.test(patch)) return patchEdits(patch);
	if (!EDIT_TOOLS.test(name)) return [];
	const path = firstString(args, FILE_ARG_KEYS);
	if (!path) return [];
	const pairs = Array.isArray(args["edits"]) ? args["edits"] : [args];
	const edit = {
		path,
		removed: [],
		added: []
	};
	for (const pair of pairs) {
		if (!pair || typeof pair !== "object") continue;
		edit.removed.push(...lines(firstString(pair, [
			"old_string",
			"oldString",
			"old_str"
		])));
		edit.added.push(...lines(firstString(pair, [
			"new_string",
			"newString",
			"new_str",
			"content",
			"file_text"
		])));
	}
	return edit.added.length || edit.removed.length ? [edit] : [];
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/transcript/parseClaude.ts
var INJECTED_PREFIX = /^\s*<(command-message|command-name|command-args|local-command-stdout|local-command-stderr|local-command-caveat|system-reminder|task-notification|bash-input|bash-stdout|bash-stderr|user-prompt-submit-hook)/;
function cleanUserText(text) {
	return text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/g, "").trim();
}
function blocksOf(content) {
	return Array.isArray(content) ? content : [];
}
function blockText(content) {
	if (typeof content === "string") return content;
	return blocksOf(content).map((block) => block?.type === "text" ? String(block.text ?? "") : "").filter(Boolean).join("\n");
}
var BACKGROUNDED = /^Command [^\n]*background[^\n]* ID: \w+/;
function readUserLine(t, line) {
	if (line.isMeta || line.isCompactSummary) return;
	const ts = line.timestamp ?? "";
	const content = line.message?.content;
	for (const block of blocksOf(content)) {
		if (block.type !== "tool_result") continue;
		const callId = block.tool_use_id ?? "";
		const agentId = line.toolUseResult?.agentId;
		if (agentId && callId) t.agentLinks[agentId] = callId;
		const text = blockText(block.content);
		const background = !!line.toolUseResult?.backgroundTaskId || BACKGROUNDED.test(text);
		t.events.push({
			kind: "tool_result",
			ts,
			callId,
			text,
			...background ? { background: true } : {}
		});
	}
	const text = cleanUserText(blockText(content));
	if (!text || INJECTED_PREFIX.test(text)) return;
	t.events.push({
		kind: harnessEvent(text) ? "system" : "user",
		ts,
		text
	});
}
var SPAWN_TOOLS = ["Task", "Agent"];
function readToolCall$1(t, block, ts, turnId) {
	const name = block.name ?? "tool";
	const callId = block.id ?? "";
	if (SPAWN_TOOLS.includes(name) && callId) {
		const { prompt, description } = block.input ?? {};
		t.spawns.push({
			callId,
			prompt: prompt ?? "",
			...description ? { description } : {}
		});
	}
	const edits = editsOf(name, block.input);
	t.events.push({
		kind: "tool_call",
		ts,
		name,
		arg: firstArg(block.input),
		callId,
		turnId,
		...edits.length ? { edits } : {}
	});
}
function readAssistantLine(t, line) {
	const ts = line.timestamp ?? "";
	const message = line.message ?? {};
	const turnId = message.id ?? ts;
	if (message.model && !t.model) t.model = message.model;
	for (const block of blocksOf(message.content)) if (block.type === "text" && block.text?.trim()) t.events.push({
		kind: "assistant",
		ts,
		text: block.text,
		turnId
	});
	else if (block.type === "tool_use") {
		const message = block.name === "SubagentHandback" && block.input ? block.input.message : void 0;
		if (typeof message === "string" && message !== "") t.events.push({
			kind: "assistant",
			ts,
			text: message,
			turnId
		});
		else readToolCall$1(t, block, ts, turnId);
	}
}
function parseClaude(jsonl, id, opts = {}) {
	const transcript = {
		agent: "claude",
		id,
		cwd: "",
		cwds: [],
		model: void 0,
		events: [],
		spawns: [],
		agentLinks: {}
	};
	for (const line of parseJsonl(jsonl)) {
		if (!!line.isSidechain !== !!opts.sidechain) continue;
		if (!transcript.cwd && line.cwd) transcript.cwd = line.cwd;
		if (line.cwd && !transcript.cwds.includes(line.cwd)) transcript.cwds.push(line.cwd);
		if (!line.message) continue;
		if (line.type === "user") readUserLine(transcript, line);
		if (line.type === "assistant") readAssistantLine(transcript, line);
	}
	return transcript;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/transcript/parseCodex.ts
var INJECTED = /^\s*(?:<[a-z_]+[\s>]|# AGENTS\.md instructions for )/;
var TEXT_BLOCKS = [
	"input_text",
	"output_text",
	"text"
];
function textOf(content) {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.map((block) => TEXT_BLOCKS.includes(block.type ?? "") ? block.text ?? "" : "").filter(Boolean).join("\n");
}
function codexSessionMeta(firstLine) {
	let line;
	try {
		line = JSON.parse(firstLine);
	} catch {
		return;
	}
	if (line.type !== "session_meta") return void 0;
	const payload = line.payload ?? {};
	const id = String(payload["id"] ?? payload["session_id"] ?? "");
	if (!id) return void 0;
	const source = payload["source"];
	const spawnedBy = typeof source === "object" ? source?.subagent?.thread_spawn?.parent_thread_id : void 0;
	const parentId = stringOf(payload["parent_thread_id"]) ?? stringOf(spawnedBy);
	const nickname = stringOf(payload["agent_nickname"]);
	return {
		id,
		cwd: String(payload["cwd"] ?? ""),
		...parentId ? { parentId } : {},
		...nickname ? { nickname } : {}
	};
}
function stringOf(value) {
	return typeof value === "string" && value ? value : void 0;
}
function readMessage(r, ts, payload) {
	const text = textOf(payload["content"]).trim();
	if (!text) return;
	const { events } = r.transcript;
	if (payload["role"] === "user" && !INJECTED.test(text)) {
		events.push({
			kind: "user",
			ts,
			text,
			...r.active && r.hasPrompt ? { steering: true } : {}
		});
		if (r.active) r.hasPrompt = true;
	}
	if (payload["role"] === "assistant") {
		const turnId = String(payload["id"] ?? r.turnId);
		events.push({
			kind: "assistant",
			ts,
			text,
			turnId
		});
	}
}
function toolInput(payload) {
	if (payload["type"] !== "function_call") return payload["input"];
	const args = payload["arguments"];
	if (typeof args !== "string") return args;
	try {
		return JSON.parse(args);
	} catch {
		return args;
	}
}
function readToolCall(r, ts, payload) {
	const name = String(payload["name"] ?? "tool");
	const input = toolInput(payload);
	const edits = editsOf(name, input);
	r.transcript.events.push({
		kind: "tool_call",
		ts,
		name,
		arg: firstArg(input),
		callId: String(payload["call_id"] ?? payload["id"] ?? ""),
		turnId: r.turnId,
		...edits.length ? { edits } : {}
	});
}
function readToolResult(r, ts, payload) {
	r.transcript.events.push({
		kind: "tool_result",
		ts,
		callId: String(payload["call_id"] ?? ""),
		text: textOf(payload["output"])
	});
}
function contentLines(value) {
	if (typeof value !== "string") return [];
	const lines = value.split("\n");
	if (lines.at(-1) === "") lines.pop();
	return lines;
}
function readFileChange(r, ts, payload) {
	const item = payload["item"];
	if (!item || typeof item !== "object") return;
	const change = item;
	if (change["type"] !== "FileChange" || change["status"] !== "completed") return;
	const changes = change["changes"];
	if (!changes || typeof changes !== "object" || Array.isArray(changes)) return;
	const entries = Object.entries(changes);
	const edits = [];
	for (const [path, value] of entries) {
		if (!value || typeof value !== "object") continue;
		const file = value;
		const edit = {
			path: stringOf(file["move_path"]) ?? path,
			removed: [],
			added: []
		};
		switch (file["type"]) {
			case "add":
				edit.added = contentLines(file["content"]);
				break;
			case "delete":
				edit.removed = contentLines(file["content"]);
				break;
			case "update": {
				const diff = file["unified_diff"];
				if (typeof diff !== "string") continue;
				for (const line of diff.split("\n")) if (line.startsWith("+")) edit.added.push(line.slice(1));
				else if (line.startsWith("-")) edit.removed.push(line.slice(1));
				break;
			}
			default: continue;
		}
		edits.push(edit);
	}
	r.transcript.events.push({
		kind: "tool_call",
		ts,
		name: "apply_patch",
		arg: entries[0]?.[0] ?? "",
		callId: String(change["id"] ?? ""),
		turnId: r.turnId,
		edits
	});
}
function readResponseItem(r, ts, payload) {
	switch (payload["type"]) {
		case "message": return readMessage(r, ts, payload);
		case "function_call":
		case "custom_tool_call": return readToolCall(r, ts, payload);
		case "function_call_output":
		case "custom_tool_call_output": return readToolResult(r, ts, payload);
	}
}
function readLine$1(r, line) {
	const ts = line.timestamp ?? "";
	const payload = line.payload ?? {};
	const t = r.transcript;
	const cwd = stringOf(payload["cwd"]);
	if (cwd && !t.cwds.includes(cwd)) t.cwds.push(cwd);
	switch (line.type) {
		case "session_meta":
			t.cwd = String(payload["cwd"] ?? "");
			return;
		case "turn_context":
			r.turnId = String(payload["turn_id"] ?? r.turnId);
			if (typeof payload["model"] === "string" && !t.model) t.model = payload["model"];
			return;
		case "event_msg":
			if (payload["type"] === "item_completed") readFileChange(r, ts, payload);
			if (payload["type"] === "task_started") {
				r.turnId = String(payload["turn_id"] ?? r.turnId);
				r.active = true;
				r.hasPrompt = false;
			}
			if (payload["type"] === "task_complete" || payload["type"] === "turn_aborted") {
				r.active = false;
				r.hasPrompt = false;
			}
			return;
		case "response_item": return readResponseItem(r, ts, payload);
	}
}
function parseCodex(jsonl, id) {
	const transcript = {
		agent: "codex",
		id,
		cwd: "",
		cwds: [],
		model: void 0,
		events: [],
		spawns: [],
		agentLinks: {}
	};
	const reader = {
		transcript,
		turnId: "",
		active: false,
		hasPrompt: false
	};
	for (const line of parseJsonl(jsonl)) readLine$1(reader, line);
	return transcript;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/transcript/parseOpencode.ts
function isoTime(ms) {
	return ms === void 0 ? void 0 : new Date(ms).toISOString();
}
function readText(r, part) {
	const text = part.text?.trim();
	if (!text || part.synthetic || part.ignored) return;
	const { events } = r.transcript;
	if (r.message.role === "user") events.push({
		kind: "user",
		ts: r.ts,
		text
	});
	else {
		const turnId = r.message.id ?? "";
		events.push({
			kind: "assistant",
			ts: r.ts,
			text,
			turnId
		});
	}
}
function readTool(r, part) {
	const t = r.transcript;
	const name = part.tool ?? "tool";
	const callId = part.callID ?? "";
	const state = part.state ?? {};
	const edits = editsOf(name, state.input);
	if (name === "task" && callId) {
		const { prompt, description } = state.input ?? {};
		t.spawns.push({
			callId,
			prompt: prompt ?? "",
			...description ? { description } : {}
		});
		const started = state.metadata?.sessionId;
		if (started) t.agentLinks[started] = callId;
	}
	t.events.push({
		kind: "tool_call",
		ts: isoTime(state.time?.start) ?? r.ts,
		name,
		arg: firstArg(state.input),
		callId,
		turnId: r.message.id ?? "",
		...edits.length ? { edits } : {}
	});
	const text = state.output ?? state.error;
	if (text === void 0) return;
	t.events.push({
		kind: "tool_result",
		ts: r.ts,
		callId,
		text
	});
}
function readLine(r, line) {
	const t = r.transcript;
	if (line.cwd && !t.cwds.includes(line.cwd)) t.cwds.push(line.cwd);
	const time = typeof line.time === "object" ? line.time : line.state?.time;
	r.ts = isoTime((typeof line.time === "number" ? line.time : void 0) ?? time?.end ?? time?.start) ?? r.ts;
	switch (line.type) {
		case "session":
			t.cwd = line.cwd ?? "";
			return;
		case "message":
			r.message = line;
			if (line.modelID && !t.model) t.model = line.modelID;
			return;
		case "text": return readText(r, line);
		case "tool": return readTool(r, line);
	}
}
function parseOpencode(jsonl, id) {
	const transcript = {
		agent: "opencode",
		id,
		cwd: "",
		cwds: [],
		model: void 0,
		events: [],
		spawns: [],
		agentLinks: {}
	};
	const reader = {
		transcript,
		message: {},
		ts: ""
	};
	for (const line of parseJsonl(jsonl)) readLine(reader, line);
	return transcript;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/commitBoundary.ts
function isCommitCommand(command) {
	return /\bgit(?:\s+-[Cc]\s+(?:"[^"]*"|'[^']*'|[^\s;]+)|\s+--[a-z-]+(?:=[^\s;]+)?)*\s+commit\b/.test(command);
}
function expandAssignments(command, home = "") {
	const vars = new Map(home ? [["HOME", home]] : []);
	const fill = (text) => text.replace(/\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g, (all, braced, bare) => vars.get(braced ?? bare) ?? all);
	for (const m of command.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)=("[^"]*"|'[^']*'|[^\s;&|)]*)/g)) vars.set(m[1], fill(m[2].replace(/^["']|["']$/g, "")));
	return vars.size ? fill(command) : command;
}
var EXECUTION_TOOL = /(?:^|[._])(?:bash|shell|terminal|exec|exec_command|execute_command|run_command|run_shell_command|run_terminal_cmd)$/i;
function isCommitCall(name, command) {
	return EXECUTION_TOOL.test(name) && isCommitCommand(command);
}
function eventsOf(agent, line, sidechain) {
	switch (agent) {
		case "claude": return parseClaude(line, "", { sidechain }).events;
		case "codex": return parseCodex(line, "").events;
		case "opencode": return parseOpencode(line, "").events;
	}
}
function openCommitCalls(agent, lines, sidechain = false) {
	const pending = /* @__PURE__ */ new Map();
	const background = /* @__PURE__ */ new Set();
	for (const line of lines) {
		if (!line.includes("commit") && ![...pending.keys()].some((id) => id && line.includes(id))) continue;
		for (const id of background) if (line.includes(`<tool-use-id>${id}</tool-use-id>`)) {
			background.delete(id);
			pending.delete(id);
		}
		for (const event of eventsOf(agent, line, sidechain)) {
			if (event.kind === "tool_call" && isCommitCall(event.name, event.arg)) pending.set(event.callId, event.arg);
			if (event.kind !== "tool_result") continue;
			if (event.background && pending.has(event.callId)) background.add(event.callId);
			else pending.delete(event.callId);
		}
	}
	return [...pending].map(([callId, command]) => ({
		callId,
		command
	}));
}
function pendingCommitCall(agent, lines) {
	return openCommitCalls(agent, lines).at(-1)?.callId || void 0;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/opencode.ts
function schemaOf(tables) {
	if (tables.has("session_v2") && tables.has("session_message")) return "v2";
	if ([
		"session",
		"message",
		"part"
	].every((t) => tables.has(t))) return "v1";
}
function read(empty, run) {
	const file = opencodeDb();
	if (!existsSync(file)) return empty;
	const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
	let db;
	try {
		db = new DatabaseSync(file, { readOnly: true });
		const open = db;
		const all = (sql, ...params) => open.prepare(sql).all(...params);
		const schema = schemaOf(new Set(all("select name from sqlite_master where type = 'table'").map((row) => String(row["name"]))));
		return schema ? run(all, schema) : empty;
	} catch {
		return empty;
	} finally {
		db?.close();
	}
}
function listOpencodeSessions(sinceMs) {
	return read([], (all, schema) => all(schema === "v2" ? `select s.id, s.directory, max(m.time_updated) as written
           from session_message m join session_v2 s on s.id = m.session_id
           where m.time_updated > ? and s.parent_id is null
           group by s.id` : `select s.id, s.directory, max(p.time_updated) as written
           from part p join session s on s.id = p.session_id
           where p.time_updated > ? and s.parent_id is null
           group by s.id`, sinceMs)).map((row) => ({
		id: String(row["id"]),
		cwd: String(row["directory"]),
		mtimeMs: Number(row["written"])
	}));
}
function hasOpencodeSession(id) {
	return read(false, (all, schema) => all(`select id from ${schema === "v2" ? "session_v2" : "session"} where id = ?`, id).length > 0);
}
function opencodePendingCommitCall(id) {
	const calls = read([], (all, schema) => schema === "v2" ? all(`select json_extract(c.value, '$.id') as call,
             json_extract(c.value, '$.state.input.command') as command
           from session_message m, json_each(json_extract(m.data, '$.content')) c
           where m.session_id = ?
           and json_extract(c.value, '$.type') = 'tool'
           and json_extract(c.value, '$.state.status') in ('pending', 'running')
           order by m.seq desc, c.key desc`, id) : all(`select json_extract(data, '$.callID') as call,
             json_extract(data, '$.state.input.command') as command
           from part where session_id = ?
           and json_extract(data, '$.type') = 'tool'
           and json_extract(data, '$.state.status') in ('pending', 'running')
           order by id desc`, id));
	for (const row of calls) {
		const command = row["command"];
		if (typeof command === "string" && isCommitCommand(command)) return typeof row["call"] === "string" ? row["call"] : void 0;
	}
}
function parse(data) {
	return JSON.parse(String(data));
}
function isOpen(part) {
	if (part["type"] === "tool") {
		const state = part["state"];
		return state?.status === "pending" || state?.status === "running";
	}
	const time = part["time"];
	return time?.start !== void 0 && time.end === void 0;
}
var MESSAGE_KEYS = [
	"role",
	"agent",
	"model",
	"modelID",
	"providerID"
];
function messageLine(row) {
	const data = parse(row["data"]);
	const kept = MESSAGE_KEYS.filter((key) => key in data);
	return {
		type: "message",
		id: row["id"],
		time: row["time_created"],
		...Object.fromEntries(kept.map((key) => [key, data[key]]))
	};
}
function sessionLine(session) {
	return {
		type: "session",
		id: session["id"],
		cwd: session["directory"],
		time: session["time_created"],
		...session["parent_id"] ? { parent: session["parent_id"] } : {}
	};
}
function v2MessageLine(row, data) {
	const model = data["model"];
	return {
		type: "message",
		id: row["id"],
		time: row["time_created"],
		role: row["type"],
		...typeof data["agent"] === "string" ? { agent: data["agent"] } : {},
		...model?.id ? { modelID: model.id } : {},
		...model?.providerID ? { providerID: model.providerID } : {}
	};
}
function v2PartLine(part, time) {
	if (part.type === "text") return {
		type: "text",
		text: part.text,
		time: {
			start: time?.created,
			end: time?.streamed ?? time?.completed
		}
	};
	if (part.type !== "tool") return { type: part.type };
	const state = part.state ?? {};
	const output = (state.content ?? []).filter((c) => c.type === "text" && typeof c.text === "string").map((c) => c.text).join("\n");
	const error = typeof state.error === "string" ? state.error : state.error?.message;
	return {
		type: "tool",
		tool: part.name,
		callID: part.id,
		state: {
			status: state.status,
			input: state.input,
			...error !== void 0 ? { error } : output ? { output } : {},
			...state.metadata?.sessionId ? { metadata: { sessionId: state.metadata.sessionId } } : {},
			time: {
				start: part.time?.created,
				end: part.time?.completed
			}
		}
	};
}
function v2Lines(all, id) {
	const [session] = all("select id, parent_id, directory, time_created from session_v2 where id = ?", id);
	if (!session) return [];
	const messages = all(`select id, type, time_created, data from session_message
     where session_id = ? and type in ('user', 'assistant') order by seq`, id);
	const lastMessage = messages.at(-1)?.["id"];
	const lines = [sessionLine(session)];
	read: for (const message of messages) {
		const data = parse(message["data"]);
		lines.push(v2MessageLine(message, data));
		const parts = message["type"] === "user" ? [{
			type: "text",
			text: String(data["text"] ?? "")
		}] : data["content"] ?? [];
		for (const [index, part] of parts.entries()) {
			const line = v2PartLine(part, message["type"] === "user" ? void 0 : data["time"]);
			if (message["id"] === lastMessage && isOpen(line)) break read;
			lines.push({
				...line,
				id: `${message["id"]}:${index}`,
				message: message["id"]
			});
		}
	}
	return lines;
}
function v1Lines(all, id) {
	const [session] = all("select id, parent_id, directory, time_created from session where id = ?", id);
	if (!session) return [];
	const messages = all("select id, time_created, data from message where session_id = ? order by id", id);
	const parts = all("select id, message_id, data from part where session_id = ? order by id", id);
	const lastMessage = messages.at(-1)?.["id"];
	const lines = [sessionLine(session)];
	read: for (const message of messages) {
		lines.push(messageLine(message));
		for (const row of parts) {
			if (row["message_id"] !== message["id"]) continue;
			const part = parse(row["data"]);
			if (message["id"] === lastMessage && isOpen(part)) break read;
			lines.push({
				...part,
				id: row["id"],
				message: message["id"]
			});
		}
	}
	return lines;
}
function opencodeLines(id) {
	return read([], (all, schema) => schema === "v2" ? v2Lines(all, id) : v1Lines(all, id)).map((line) => JSON.stringify(line));
}
function listOpencodeSubagents(id) {
	const { tasks, children } = read({
		tasks: [],
		children: []
	}, (all, schema) => ({
		tasks: schema === "v2" ? all(`select c.value as data
               from session_message m, json_each(json_extract(m.data, '$.content')) c
               where m.session_id = ? and json_extract(c.value, '$.name') = 'task'`, id).map((row) => {
			const part = parse(row["data"]);
			return {
				...part,
				callID: part.id
			};
		}) : all(`select data from part
               where session_id = ? and json_extract(data, '$.tool') = 'task'`, id).map((row) => parse(row["data"])),
		children: all(`select id from ${schema === "v2" ? "session_v2" : "session"}
         where parent_id = ? order by id`, id)
	}));
	return children.map((row) => {
		const child = String(row["id"]);
		const task = tasks.find((t) => t.state?.metadata?.sessionId === child);
		return {
			id: child,
			kind: task?.state?.input?.subagent_type ?? "subagent",
			file: opencodeDb(),
			...task?.callID ? { toolUseId: task.callID } : {}
		};
	});
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/lines.ts
var CHUNK_BYTES = 1 << 20;
var NEWLINE = 10;
function* eachLine(file) {
	const fd = openSync(file, "r");
	try {
		const chunk = Buffer.alloc(CHUNK_BYTES);
		let carry = [];
		for (;;) {
			const read = readSync(fd, chunk, 0, chunk.length, null);
			if (read === 0) return;
			const bytes = chunk.subarray(0, read);
			let start = 0;
			for (let end = bytes.indexOf(NEWLINE); end !== -1; end = bytes.indexOf(NEWLINE, start)) {
				const part = bytes.subarray(start, end);
				yield carry.length ? Buffer.concat([...carry, part]).toString("utf8") : part.toString("utf8");
				carry = [];
				start = end + 1;
			}
			if (start < bytes.length) carry.push(Buffer.from(bytes.subarray(start)));
		}
	} finally {
		closeSync(fd);
	}
}
function readLines(file) {
	return [...eachLine(file)];
}
function countLines(file) {
	const fd = openSync(file, "r");
	try {
		const chunk = Buffer.alloc(CHUNK_BYTES);
		let count = 0;
		for (;;) {
			const read = readSync(fd, chunk, 0, chunk.length, null);
			if (read === 0) return count;
			const bytes = chunk.subarray(0, read);
			for (let at = bytes.indexOf(NEWLINE); at !== -1;) {
				count++;
				at = bytes.indexOf(NEWLINE, at + 1);
			}
		}
	} finally {
		closeSync(fd);
	}
}
function fileMentions(file, needles) {
	const patterns = [...new Set(needles.filter(Boolean))];
	if (!patterns.length) return false;
	const search = new RegExp(patterns.map((n) => Buffer.from(n, "utf8").toString("latin1").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
	const overlap = Math.max(...patterns.map((p) => Buffer.byteLength(p))) - 1;
	const fd = openSync(file, "r");
	try {
		const chunk = Buffer.alloc(CHUNK_BYTES + overlap);
		let kept = 0;
		for (;;) {
			const read = readSync(fd, chunk, kept, CHUNK_BYTES, null);
			if (read === 0) return false;
			const bytes = chunk.subarray(0, kept + read);
			if (search.test(bytes.toString("latin1"))) return true;
			kept = Math.min(overlap, bytes.length);
			bytes.copy(chunk, 0, bytes.length - kept);
		}
	} finally {
		closeSync(fd);
	}
}
function sessionLines(ref, file) {
	if (ref.agent === "opencode") return opencodeLines(ref.id);
	return readLines(file);
}
function sessionLineStream(ref, file) {
	if (ref.agent === "opencode") return opencodeLines(ref.id);
	return eachLine(file);
}
function sessionLineCount(ref, file) {
	if (ref.agent === "opencode") return opencodeLines(ref.id).length;
	return countLines(file);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/discover.ts
var DAY_MS$1 = 864e5;
var CLAUDE_FILE = new RegExp(`([0-9a-f-]{36})\\.jsonl$`, "i");
function claudeIdFromFile(file) {
	return CLAUDE_FILE.exec(file)?.[1];
}
function isUnderRoot(cwd, root) {
	const base = root.replace(/\/+$/, "");
	return cwd === base || cwd.startsWith(`${base}/`);
}
function real(path) {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}
function editsCheckout(path, root) {
	return [[path, root], [real(path), real(root)]].some(([file, dir]) => isUnderRoot(file, dir) && !/(?:^|\/)\.git(?:\/|$)/.test(file.slice(dir.replace(/\/+$/, "").length)));
}
function ranInside(cwd, root) {
	return isUnderRoot(cwd, root) || isUnderRoot(real(cwd), real(root));
}
function selectActiveSessions(input) {
	const { repoRoot, sinceMs } = input;
	const active = [];
	for (const { file, mtimeMs, cwd } of input.claudeFiles) {
		const id = claudeIdFromFile(file);
		if (id && mtimeMs > sinceMs && (!cwd || ranInside(cwd, repoRoot))) active.push({
			agent: "claude",
			id,
			file,
			mtimeMs
		});
	}
	for (const sub of input.claudeSubagents) if (sub.mtimeMs > sinceMs && (sub.committing || sub.wrote)) {
		const { id, file, mtimeMs, committing } = sub;
		active.push({
			agent: "claude",
			id,
			file,
			mtimeMs,
			committing
		});
	}
	for (const { file, mtimeMs, id, cwd } of input.codexFiles) if (mtimeMs > sinceMs && ranInside(cwd, repoRoot)) active.push({
		agent: "codex",
		id,
		file,
		mtimeMs
	});
	for (const { id, cwd, mtimeMs } of input.opencodeSessions) if (mtimeMs > sinceMs && ranInside(cwd, repoRoot)) active.push({
		agent: "opencode",
		id,
		file: opencodeDb(),
		mtimeMs
	});
	return active.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
function claudeCwd(file) {
	let head = "";
	try {
		const fd = openSync(file, "r");
		try {
			const chunk = Buffer.alloc(262144);
			head = chunk.subarray(0, readSync(fd, chunk, 0, chunk.length, 0)).toString("utf8");
		} finally {
			closeSync(fd);
		}
	} catch {
		return "";
	}
	for (const line of head.split("\n")) {
		if (!line.includes("\"cwd\"")) continue;
		try {
			const cwd = JSON.parse(line).cwd;
			if (typeof cwd === "string" && cwd) return cwd;
		} catch {
			continue;
		}
	}
	return "";
}
function listClaudeFiles(repoRoot) {
	const dir = join(claudeProjectsDir(), encodeClaudeCwd(repoRoot));
	return listDir(dir).filter((name) => name.endsWith(".jsonl")).map((name) => fileEntry(join(dir, name))).filter((entry) => entry !== void 0).map((entry) => ({
		...entry,
		cwd: claudeCwd(entry.file)
	}));
}
var CLAUDE_SUBAGENT_PREFIX = "agent-";
function isClaudeSubagent(ref) {
	return ref.agent === "claude" && ref.id.startsWith("agent-");
}
function* walkClaudeSubagentFiles(sinceMs) {
	for (const entry of walkClaudeTranscripts(claudeProjectsDir())) if (entry.parent && entry.mtimeMs > sinceMs) yield {
		...entry,
		parent: entry.parent
	};
}
function spellings(root) {
	const roots = [root, real(root)];
	const forms = new Set(roots);
	const h = home();
	for (const form of roots) if (form.startsWith(`${h}/`)) forms.add(`~${form.slice(h.length)}`);
	return [...forms];
}
function mentions(text, root) {
	return spellings(root).some((form) => {
		for (let at = text.indexOf(form); at !== -1; at = text.indexOf(form, at + 1)) {
			const next = text[at + form.length];
			if (next === void 0 || /[\s/"';&|)]/.test(next)) return true;
		}
		return false;
	});
}
var CHANGES_DIR = /(?:^|[\s;&|(])(?:cd|pushd)\s|\s-C\s/;
function commitsIn(calls, cwd, root) {
	const inside = !!cwd && ranInside(cwd, root);
	return calls.some(({ command }) => {
		const filled = expandAssignments(command, home());
		return mentions(filled, root) || inside && !CHANGES_DIR.test(filled);
	});
}
function subagentWork(lines, root, sinceMs) {
	const t = parseClaude(lines, "", { sidechain: true });
	const inside = !!t.cwd && ranInside(t.cwd, root);
	return {
		committing: commitsIn(openCommitCalls("claude", lines, true), t.cwd, root),
		wrote: inside || t.events.some((e) => e.kind === "tool_call" && !(Date.parse(e.ts) <= sinceMs) && (e.edits ?? []).some((edit) => isAbsolute(edit.path) && editsCheckout(edit.path, root)))
	};
}
var SUBAGENT_WINDOW_MS = DAY_MS$1;
function discoverClaudeSubagents(repoRoot, sinceMs) {
	const from = Math.max(sinceMs, Date.now() - SUBAGENT_WINDOW_MS);
	const parents = /* @__PURE__ */ new Map();
	const found = [];
	for (const entry of walkClaudeSubagentFiles(from)) {
		if (!parents.has(entry.parent)) {
			const cwd = claudeCwd(entry.parent);
			parents.set(entry.parent, !!cwd && ranInside(cwd, repoRoot));
		}
		if (parents.get(entry.parent)) continue;
		let lines;
		try {
			lines = readLines(entry.file);
		} catch {
			continue;
		}
		if (!lines.some((line) => mentions(line, repoRoot))) continue;
		const work = subagentWork(lines, repoRoot, sinceMs);
		found.push({
			file: entry.file,
			mtimeMs: entry.mtimeMs,
			id: entry.id,
			...work
		});
	}
	return found;
}
function dayKey(ms) {
	return new Date(ms).toISOString().slice(0, 10).replaceAll("-", "/");
}
function* walkCodexFiles(sinceMs, base = codexSessionsDir()) {
	const firstDay = dayKey(Math.max(0, sinceMs - DAY_MS$1));
	for (const year of listDir(base)) for (const month of listDir(join(base, year))) for (const day of listDir(join(base, year, month))) {
		if (`${year}/${month}/${day}` < firstDay) continue;
		const dir = join(base, year, month, day);
		for (const name of listDir(dir)) {
			if (!/^rollout-.*\.jsonl$/.test(name)) continue;
			const entry = fileEntry(join(dir, name));
			if (entry && entry.mtimeMs > sinceMs) yield entry;
		}
	}
}
function listCodexFiles(sinceMs) {
	const files = [];
	for (const entry of walkCodexFiles(sinceMs)) {
		const meta = codexSessionMeta(firstLineOf(entry.file));
		if (meta) files.push({
			...entry,
			id: meta.id,
			cwd: meta.cwd
		});
	}
	return files;
}
function discoverActiveSessions(repoRoot, sinceMs) {
	return selectActiveSessions({
		repoRoot,
		sinceMs,
		claudeFiles: listClaudeFiles(repoRoot),
		claudeSubagents: discoverClaudeSubagents(repoRoot, sinceMs),
		codexFiles: listCodexFiles(sinceMs),
		opencodeSessions: listOpencodeSessions(sinceMs)
	});
}
function findClaudeFile(id) {
	if (id.startsWith("agent-")) {
		for (const entry of walkClaudeSubagentFiles(-1e400)) if (entry.id === id) return entry.file;
		return;
	}
	const base = claudeProjectsDir();
	return listDir(base).map((project) => join(base, project, `${id}.jsonl`)).find((file) => existsSync(file));
}
function findCodexFile(id) {
	for (const { file } of walkCodexFiles(0)) if (file.endsWith(`-${id}.jsonl`)) return file;
}
function findSessionFile(ref) {
	switch (ref.agent) {
		case "claude": return findClaudeFile(ref.id);
		case "codex": return findCodexFile(ref.id);
		case "opencode": return hasOpencodeSession(ref.id) ? opencodeDb() : void 0;
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/protocol/sessionRef.ts
var AGENTS = [
	"claude",
	"codex",
	"opencode"
];
var AGENT = AGENTS.join("|");
var REF = new RegExp(`^(${AGENT}):([A-Za-z0-9._-]+)$`);
new RegExp(`^(${AGENT})-([A-Za-z0-9._-]+)\\.jsonl$`);
function parseSessionRef(input) {
	const m = REF.exec(input.trim());
	return m ? {
		agent: m[1],
		id: m[2]
	} : void 0;
}
function formatSessionRef(ref) {
	return `${ref.agent}:${ref.id}`;
}
function sessionName(ref) {
	return `${ref.agent}-${ref.id}.jsonl`;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/git/markers.ts
function keyOf(marker) {
	return `${marker.traceId} ${marker.session}`;
}
function parseMarker(line) {
	let m;
	try {
		m = JSON.parse(line);
	} catch {
		return;
	}
	const { traceId, session, line: at, ts } = m;
	if (typeof traceId !== "string" || typeof session !== "string") return;
	if (typeof at !== "number" || typeof ts !== "string") return void 0;
	return {
		traceId,
		session,
		line: at,
		ts,
		...typeof m.file === "string" && isAbsolute(m.file) ? { file: m.file } : {},
		...m.committer === true ? { committer: true } : {},
		...m.parent === true ? { parent: true } : {},
		...typeof m.commit === "string" && /^[0-9a-f]{40}$/.test(m.commit) ? { commit: m.commit } : {},
		uploaded: m.uploaded === true,
		...!m.uploaded && m.omitted === true ? { omitted: true } : {},
		...!m.uploaded && m.retracted === true ? { retracted: true } : {}
	};
}
function parseMarkers(text) {
	const byKey = /* @__PURE__ */ new Map();
	for (const line of text.split("\n")) {
		const marker = line.trim() ? parseMarker(line) : void 0;
		if (marker) byKey.set(keyOf(marker), marker);
	}
	return [...byKey.values()];
}
function serializeMarkers(markers) {
	return markers.map((m) => `${JSON.stringify(m)}\n`).join("");
}
function markersFile(stateDir) {
	return join(stateDir, "markers.jsonl");
}
function readMarkers(stateDir) {
	const file = markersFile(stateDir);
	return existsSync(file) ? parseMarkers(readFileSync(file, "utf8")) : [];
}
function pendingMarkers(markers) {
	return markers.filter((m) => !m.uploaded && !m.omitted && !m.retracted);
}
function markSettled(markers, done, state = "uploaded") {
	const byKey = new Map(done.map((m) => [keyOf(m), m]));
	return markers.map((m) => {
		const uploaded = byKey.get(keyOf(m));
		if (!uploaded) return m;
		const settled = {
			...m,
			...uploaded.commit ? { commit: uploaded.commit } : {},
			uploaded: state === "uploaded"
		};
		delete settled.omitted;
		delete settled.retracted;
		if (state !== "uploaded") settled[state] = true;
		return settled;
	});
}
function saveSettled(stateDir, done, state) {
	if (!done.length) return;
	const markers = markSettled(readMarkers(stateDir), done, state);
	replaceFile(markersFile(stateDir), serializeMarkers(markers));
}
function readRetry(stateDir) {
	const file = join(stateDir, "retry");
	return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
}
function updateRetry(stateDir, add, drop = []) {
	const before = readRetry(stateDir);
	const after = [.../* @__PURE__ */ new Set([...before, ...add])].filter((id) => !drop.includes(id));
	if (after.join() !== before.join()) replaceFile(join(stateDir, "retry"), after.map((s) => `${s}\n`).join(""));
}
function replaceFile(file, text) {
	const temp = `${file}.${process.pid}.tmp`;
	try {
		writeFileSync(temp, text);
		renameSync(temp, file);
	} catch (err) {
		rmSync(temp, { force: true });
		throw err;
	}
}
function recordMarkers(stateDir, traceId, sessions, now = /* @__PURE__ */ new Date()) {
	const missing = [];
	mkdirSync(stateDir, { recursive: true });
	for (const session of sessions) {
		const ref = {
			agent: session.agent,
			id: session.id
		};
		const file = session.file ?? findSessionFile(ref);
		if (!file) {
			missing.push(ref);
			continue;
		}
		const marker = {
			traceId,
			session: formatSessionRef(ref),
			line: sessionLineCount(ref, file),
			ts: now.toISOString(),
			file,
			...session.committer ? { committer: true } : {},
			...session.parent ? { parent: true } : {},
			uploaded: false
		};
		appendFileSync(markersFile(stateDir), `${JSON.stringify(marker)}\n`);
	}
	return missing;
}
function appendMarkers(stateDir, markers) {
	if (!markers.length) return;
	mkdirSync(stateDir, { recursive: true });
	appendFileSync(markersFile(stateDir), serializeMarkers(markers));
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/subagents.ts
var DEFAULT_KIND = "subagent";
function stringField(object, key) {
	const value = object[key];
	return typeof value === "string" && value ? value : void 0;
}
function claudeSubagentLabel(file) {
	const meta = readJsonObject(file.replace(/\.jsonl$/, ".meta.json"));
	return stringField(meta, "description") ?? stringField(meta, "agentType");
}
function listClaudeSubagents(sessionFile) {
	const subagents = [];
	for (const entry of walkClaudeTranscripts("", sessionFile)) {
		const id = entry.id.slice(6);
		const meta = readJsonObject(entry.file.replace(/\.jsonl$/, ".meta.json"));
		const toolUseId = stringField(meta, "toolUseId");
		subagents.push({
			id,
			kind: stringField(meta, "agentType") ?? DEFAULT_KIND,
			file: entry.file,
			...toolUseId ? { toolUseId } : {}
		});
	}
	return subagents;
}
function listCodexSubthreads(parentId, files) {
	const subthreads = [];
	for (const { file, firstLine } of files) {
		const meta = codexSessionMeta(firstLine);
		if (meta?.parentId !== parentId) continue;
		subthreads.push({
			id: meta.id,
			kind: meta.nickname ?? DEFAULT_KIND,
			file
		});
	}
	return subthreads.sort((a, b) => a.file.localeCompare(b.file));
}
function listSubagents(ref, sessionFile) {
	if (ref.agent === "claude") return listClaudeSubagents(sessionFile);
	if (ref.agent === "opencode") return listOpencodeSubagents(ref.id);
	const files = [...walkCodexFiles(0, dirname(dirname(dirname(dirname(sessionFile)))))].map(({ file }) => ({
		file,
		firstLine: firstLineOf(file)
	}));
	return listCodexSubthreads(ref.id, files);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/scrub/relevance.ts
var DEFAULT_BRANCHES = /* @__PURE__ */ new Set([
	"main",
	"master",
	"HEAD",
	"develop",
	"dev"
]);
var MIN_SIGNAL = 4;
function relevanceOf(input) {
	const signals = /* @__PURE__ */ new Set();
	const add = (s) => {
		if (s && s.length >= MIN_SIGNAL) signals.add(s.toLowerCase());
	};
	if (input.owner && input.repo) add(`${input.owner}/${input.repo}`);
	add(input.repo);
	const home = input.home?.replace(/\/+$/, "");
	for (const checkout of input.checkouts) {
		const dir = checkout.replace(/\/+$/, "");
		add(dir);
		if (home && dir.startsWith(`${home}/`)) add(`~${dir.slice(home.length)}`);
	}
	for (const branch of input.branches) {
		const name = branch.replace(/^(?:refs\/heads\/|origin\/)/, "");
		if (!DEFAULT_BRANCHES.has(name)) add(name);
	}
	if (input.commit) add(input.commit.slice(0, 7));
	add(input.traceId);
	for (const path of input.paths) {
		add(path);
		const name = path.split("/").at(-1) ?? "";
		if (name !== path && !GENERIC_NAMES.test(name)) add(name);
	}
	return { signals: [...signals] };
}
var GENERIC_NAMES = /^(?:index|main|mod|lib|readme|changelog|license|package|package-lock|pnpm-lock|tsconfig|setup|config|types|utils?|test|tests|app|cli|server|client)\.[a-z]+$/i;
function relevant(text, relevance) {
	const lower = text.toLowerCase();
	return relevance.signals.some((s) => lower.includes(s));
}
function paragraphs(text) {
	const out = [];
	let current = [];
	let fenced = false;
	const flush = () => {
		if (current.some((l) => l.trim())) out.push(current.join("\n"));
		current = [];
	};
	for (const line of text.split("\n")) {
		if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
		if (!fenced && !line.trim()) flush();
		else current.push(line);
	}
	flush();
	return out;
}
var OMITTED = "[omitted]";
function scrubMessage(text, relevance) {
	const parts = paragraphs(text);
	if (!parts.some((p) => relevant(p, relevance))) return {
		text: void 0,
		dropped: 0
	};
	const kept = [];
	let dropped = 0;
	for (const part of parts) if (relevant(part, relevance)) kept.push(part);
	else {
		dropped++;
		if (kept.at(-1) !== "[omitted]") kept.push(OMITTED);
	}
	return {
		text: kept.join("\n\n"),
		dropped
	};
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/protocol/trace.ts
function lineHash(line) {
	const text = line.trim();
	if (!text) return void 0;
	let hash = 14695981039346656037n;
	const bytes = new TextEncoder().encode(text);
	for (const byte of bytes) {
		hash ^= BigInt(byte);
		hash = hash * 1099511628211n & 18446744073709551615n;
	}
	return hash.toString(16).padStart(16, "0");
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/redact/redact.ts
function placeholder(type) {
	return `[secret:${type.replaceAll("_", "-")}]`;
}
var PLACEHOLDER = /^\[(?:redacted|secret:[a-z0-9-]+|email:@[A-Za-z0-9.-]+|phone|card|address)\]$/;
function isPlaceholder(text) {
	return PLACEHOLDER.test(text);
}
var ENTROPY_THRESHOLD = 3.8;
var ENTROPY_MIN_LENGTH = 32;
var HEX_KEYWORD_WINDOW = 40;
var HEX_KEYWORD = /(token|secret|key|password|bearer|auth|api)/i;
function escapeRegExp(s) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function whole(type, re, as = placeholder(type)) {
	return {
		type,
		run: (text, _opts, hit) => text.replace(re, () => {
			hit();
			return as;
		})
	};
}
function keepPrefix(type, re, as = placeholder(type)) {
	return {
		type,
		run: (text, _opts, hit) => text.replace(re, (m, prefix) => {
			if (isPlaceholder(m.slice(prefix.length))) return m;
			hit();
			return `${prefix}${as}`;
		})
	};
}
function shannonEntropy(s) {
	const counts = /* @__PURE__ */ new Map();
	for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
	let h = 0;
	for (const n of counts.values()) {
		const p = n / s.length;
		h -= p * Math.log2(p);
	}
	return h;
}
var HEX = /^[0-9a-f]+$/i;
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var HOSTNAME = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
function looksLikeSecretToken(token) {
	if (token.length < ENTROPY_MIN_LENGTH) return false;
	const digits = (token.match(/\d/g) ?? []).length;
	const classes = [
		/[a-z]/,
		/[A-Z]/,
		/\d/
	].filter((re) => re.test(token));
	if (digits < 2 || classes.length < 2) return false;
	if (HEX.test(token) || UUID.test(token) || HOSTNAME.test(token)) return false;
	const isPath = /^[~.]?\//.test(token);
	const isPathLike = token.includes("/") && !/[+=]/.test(token);
	if (isPath || isPathLike) return false;
	return shannonEntropy(token) > ENTROPY_THRESHOLD;
}
var ENV_SECRET_NAME = /(?:SECRET|PASS(?:WORD|WD)?|PWD|PRIVATE|CREDENTIALS?|SALT|SIGNING|DSN|COOKIE|API_?KEY|ACCESS_?KEY|AUTH_?TOKEN)/;
function looksRandom(value) {
	if (value.length < 16 || /^(?:https?:)?\/\/|^[~.]?\//.test(value)) return false;
	const digits = (value.match(/\d/g) ?? []).length;
	const classes = [
		/[a-z]/,
		/[A-Z]/,
		/\d/
	].filter((re) => re.test(value));
	if (digits < 2 || classes.length < 2) return false;
	if (HEX.test(value) || UUID.test(value) || HOSTNAME.test(value)) return false;
	return shannonEntropy(value) > 3.5;
}
function isCardNumber(text) {
	if (new Set(text.replace(/\d/g, "")).size > 1) return false;
	const digits = text.replace(/\D/g, "");
	if (digits.length < 13 || digits.length > 19) return false;
	if (!/^(?:4|5[1-5]|2[2-7]|3[47]|3[0689]|6(?:011|5|4[4-9]|22)|35)/.test(digits)) return false;
	let sum = 0;
	for (let i = 0; i < digits.length; i++) {
		let d = Number(digits[digits.length - 1 - i]);
		if (i % 2) {
			d *= 2;
			if (d > 9) d -= 9;
		}
		sum += d;
	}
	return sum % 10 === 0;
}
var PHONE = /(?<![\w+./-])(?:\+\d{1,3}(?:[ .-]?\(\d{1,4}\))?(?:[ .-]\d{1,5}){2,5}|\+\d{10,15}|\([2-9]\d{2}\) ?\d{3}[-.]\d{4}|[2-9]\d{2}-\d{3}-\d{4}|[2-9]\d{2}\.\d{3}\.\d{4})(?![\w./-]*\d)(?![\w-])/g;
var EMAIL = /(?<![\w.%+-])([A-Za-z0-9][A-Za-z0-9._%+-]*)@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})(?![\w-])/g;
var NO_PERSON = /^(?:git|no-?reply|donotreply|do-not-reply)$/i;
var DETECTORS = [
	{
		type: "deny_list",
		run: (text, opts, hit) => {
			let out = text;
			for (const literal of opts.deny ?? []) {
				if (!literal) continue;
				out = out.replace(new RegExp(escapeRegExp(literal), "g"), () => {
					hit();
					return placeholder("deny_list");
				});
			}
			return out;
		}
	},
	keepPrefix("url_credentials", /(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`]*:)(?!\d{1,5}[/?#])[^\s"'`]+(?=@)/gi),
	whole("pem_block", /-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g),
	whole("pem_block", /-----BEGIN [A-Z ]+-----[\s\S]*$/gm),
	whole("anthropic_key", /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g),
	whole("openai_key", /\bsk-[A-Za-z0-9_-]{8,}\b/g),
	whole("stripe_key", /\b[sr]k_(?:live|test)_[A-Za-z0-9]{8,}\b/g),
	whole("webhook_secret", /\bwhsec_[A-Za-z0-9]{8,}\b/g),
	whole("github_token", /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g),
	whole("github_token", /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g),
	whole("gitlab_token", /\bglpat-[A-Za-z0-9_-]{16,}\b/g),
	whole("aws_key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g),
	whole("slack_token", /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/g),
	whole("google_api_key", /\bAIza[0-9A-Za-z_-]{30,}\b/g),
	whole("neon_key", /\bnpg_[A-Za-z0-9]{8,}\b/g),
	whole("pat_token", /\bpat_[A-Za-z0-9_-]{16,}\b/g),
	whole("square_token", /\bsq0[a-z]{3}-[A-Za-z0-9_-]{16,}\b/g),
	whole("dotted_token", /\btoken\.[A-Za-z0-9_-]{20,}\b/g),
	whole("npm_token", /\bnpm_[A-Za-z0-9]{36}\b/g),
	whole("huggingface_token", /\bhf_[A-Za-z0-9]{30,}\b/g),
	whole("pypi_token", /\bpypi-[A-Za-z0-9_-]{50,}/g),
	whole("sendgrid_key", /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g),
	whole("linear_key", /\blin_(?:api|oauth)_[A-Za-z0-9]{20,}\b/g),
	whole("shopify_token", /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g),
	whole("doppler_token", /\bdp\.(?:st|ct|sa|scim|audit|pt)\.[A-Za-z0-9_-]{20,}/g),
	whole("sentry_token", /\bsntr[ysu]_[A-Za-z0-9_=+/.-]{20,}/g),
	whole("age_secret_key", /\bAGE-SECRET-KEY-1[0-9A-Z]{58}\b/g),
	whole("telegram_bot_token", /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g),
	whole("slack_webhook", /\bhttps:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9/_-]+/g),
	whole("discord_webhook", /\bhttps:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g),
	whole("jwt", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]*)?/g),
	keepPrefix("authorization_header", /(\bauthorization\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?\S+/gi),
	keepPrefix("bearer_token", /(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/g),
	keepPrefix("basic_auth", /(\bBasic\s+)[A-Za-z0-9+/]{8,}={0,2}/g),
	keepPrefix("cookie", /(\b(?:set-)?cookie["']?\s*:\s*["']?)(?=[^\s=;"'`]+=)[^\r\n"'`]+/gi),
	keepPrefix("cookie", /(--cookie[\s=]+["']?)[^\s"'`]+=[^\r\n"'`]*/g),
	keepPrefix("keyed_assignment", /((?<!\[)\b(?:(?:[A-Za-z0-9]+[_-])+(?:key|token|secret|password|passwd|pwd)|password|passwd|pwd|secret|token|credentials?)\s*[=:]\s*["']?)(?:(?<=")(?:\\.|[^"\\\r\n])+|(?<=')(?:\\.|[^'\\\r\n])+|[^\s"'&,;]+)/gi),
	keepPrefix("keyed_assignment", /((?<!\[)\b(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD)\s*[=:]\s*["']?)(?:(?<=")(?:\\.|[^"\\\r\n])+|(?<=')(?:\\.|[^'\\\r\n])+|[^\s"'&,;]+)/g),
	keepPrefix("json_secret_assignment", /(\b(?:[a-z0-9_-]*(?:password|passwd|secret|token|api_key|apikey|private_key|credentials?))["']\s*:\s*["'])(?:(?<=")(?:\\.|[^"\\\r\n])+|(?<=')(?:\\.|[^'\\\r\n])+)/gi),
	{
		type: "env_assignment",
		run: (text, _opts, hit) => text.replace(/^(\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*["']?)([^\s"'`#]+)/gm, (m, prefix, name, value) => {
			if (isPlaceholder(value)) return m;
			if (!ENV_SECRET_NAME.test(name) && !looksRandom(value)) return m;
			hit();
			return `${prefix}${placeholder("env_assignment")}`;
		})
	},
	whole("long_hex", /\b[0-9a-fA-F]{64,}\b/g),
	{
		type: "keyed_hex",
		run: (text, _opts, hit) => text.replace(/\b[0-9a-fA-F]{32,63}\b/g, (m, offset) => {
			const start = Math.max(0, offset - HEX_KEYWORD_WINDOW);
			if (!HEX_KEYWORD.test(text.slice(start, offset))) return m;
			hit();
			return placeholder("keyed_hex");
		})
	},
	{
		type: "card_number",
		run: (text, _opts, hit) => text.replace(/(?<![\w.-])\d(?:[ -]?\d){12,18}(?![\w-])/g, (m) => {
			if (!isCardNumber(m)) return m;
			hit();
			return "[card]";
		})
	},
	{
		type: "phone_number",
		run: (text, _opts, hit) => text.replace(PHONE, (m) => {
			const digits = m.replace(/\D/g, "").length;
			if (digits < 10 || digits > 15) return m;
			hit();
			return "[phone]";
		})
	},
	{
		type: "email",
		run: (text, _opts, hit) => text.replace(EMAIL, (m, local, domain, at) => {
			if (NO_PERSON.test(local) || /users\.noreply\.github\.com$/i.test(domain) || domain.split(".").some((label) => !/[A-Za-z]/.test(label))) return m;
			if (text.slice(Math.max(0, at - 3), at) === "://") return m;
			hit();
			return `[email:@${domain}]`;
		})
	},
	whole("street_address", /\b\d{1,6}[A-Za-z]?(?:-\d{1,4})?\s+(?:[NSEW]\.?\s+)?(?:[A-Z][A-Za-z'-]*\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Place|Pl|Terrace|Way|Parkway|Pkwy|Highway|Hwy|Square|Sq|Circle|Cir|Crescent|Close|Mews|Strasse|Straße)\b\.?(?:,?\s+(?:Apt|Apartment|Suite|Ste|Unit|Floor|Fl|#)\.?\s*[A-Za-z0-9-]+)?/g, "[address]"),
	{
		type: "local_path",
		run: (text, opts, hit) => {
			let out = text;
			const roots = (opts.roots ?? []).map((root) => root.replace(/\/+$/, "")).filter(Boolean).flatMap((root) => [root, `/private${root}`]).sort((a, b) => b.length - a.length);
			if (roots.length) out = out.replace(new RegExp(`(?<![\\w./~-])(?:${roots.map(escapeRegExp).join("|")})(?=/|[\\s"'\x60<>]|$)`, "g"), () => {
				hit();
				return ".";
			});
			if (opts.homePaths) out = out.replace(/(?:\/private)?\/(?:tmp\/claude-\d+\/[A-Za-z0-9-]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|var\/folders\/[^/\s"'`<>]+\/[^/\s"'`<>]+\/T)(?=\/|[\s"'`<>]|$)/gi, () => {
				hit();
				return "<tmp>";
			});
			const encodedHome = opts.homeDir?.replace(/\/+$/, "").replace(/[^A-Za-z0-9-]/g, "-");
			if (encodedHome) out = out.replace(new RegExp(`(?<=^|[\\s"'\x60/=(:])${escapeRegExp(encodedHome)}(?![A-Za-z0-9])`, "g"), () => {
				hit();
				return "~";
			});
			if (opts.homePaths) out = out.replace(/(?<=^|[\s"'`/=(:])-(?:Users|home)-[A-Za-z0-9]+(?=-)/g, () => {
				hit();
				return "-~";
			});
			return out;
		}
	},
	{
		type: "home_path",
		run: (text, opts, hit) => opts.homePaths ? text.replace(/(?:\/private)?\/(?:Users|home)\/[^/\s"'`<>]+(?=\/|[\s"'`<>]|$)|[A-Za-z]:\\Users\\[^\\\s"'`<>]+(?=\\|[\s"'`<>]|$)/g, () => {
			hit();
			return "~";
		}) : text
	},
	{
		type: "high_entropy",
		run: (text, _opts, hit) => text.replace(/[A-Za-z0-9_\-+/=.]{32,}/g, (m) => {
			if (!looksLikeSecretToken(m)) return m;
			hit();
			return placeholder("high_entropy");
		})
	}
];
function addFinding(counts, type, count = 1) {
	counts.set(type, (counts.get(type) ?? 0) + count);
}
function addFindings(counts, findings) {
	for (const f of findings) addFinding(counts, f.type, f.count);
}
function findingsOf(counts) {
	return [...counts].map(([type, count]) => ({
		type,
		count
	}));
}
function formatFindings(findings) {
	const total = findings.reduce((n, f) => n + f.count, 0);
	const byType = findings.map((f) => `${f.type} ×${f.count}`).join(", ");
	return `${total} finding${total === 1 ? "" : "s"} (${byType})`;
}
function redactText(text, opts = {}) {
	const counts = /* @__PURE__ */ new Map();
	let out = text;
	for (const detector of DETECTORS) out = detector.run(out, opts, () => addFinding(counts, detector.type));
	if (opts.homeDir) out = rewriteHome(out, opts.homeDir);
	return {
		text: out,
		findings: findingsOf(counts)
	};
}
function redactDeep(value, opts, counts) {
	if (typeof value === "string") {
		const redacted = redactText(value, opts);
		addFindings(counts, redacted.findings);
		return redacted.text;
	}
	if (Array.isArray(value)) return value.map((v) => redactDeep(v, opts, counts));
	if (value && typeof value === "object") {
		const entries = Object.entries(value).map(([k, v]) => [k, /^(?:(?:.*[_-])?(?:password|passwd|secret|token|api_key|private_key|credentials?)|accessToken|refreshToken)$/i.test(k) && typeof v === "string" && !isPlaceholder(v) ? placeholder("secret_property") : redactDeep(v, opts, counts)]);
		return Object.fromEntries(entries);
	}
	return value;
}
function redactValue(value, opts = {}) {
	const counts = /* @__PURE__ */ new Map();
	return {
		value: redactDeep(value, opts, counts),
		findings: findingsOf(counts)
	};
}
function rewriteHome(text, homeDir) {
	const trimmed = homeDir.replace(/\/+$/, "");
	if (!trimmed) return text;
	const home = new RegExp(`(?:/private)?${escapeRegExp(trimmed)}(?=/|\\b)`, "g");
	return text.replace(home, "~");
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/transcript/title.ts
function text$1(value) {
	return typeof value === "string" && value.trim() ? value.trim() : void 0;
}
function sessionTitle(lines) {
	let made;
	let given;
	for (const line of lines) {
		if (!line.includes("-title\"")) continue;
		let parsed;
		try {
			parsed = JSON.parse(line);
		} catch {
			continue;
		}
		if (parsed.type === "ai-title") made = text$1(parsed.aiTitle) ?? made;
		if (parsed.type === "custom-title") given = text$1(parsed.customTitle) ?? given;
	}
	return given ?? made;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/trace/build.ts
function parseSessionLines(agent, id, lines, sidechain = false) {
	switch (agent) {
		case "claude": return parseClaude(lines, id, { sidechain });
		case "codex": return parseCodex(lines, id);
		case "opencode": return parseOpencode(lines, id);
	}
}
function namedSessions(transcript) {
	const refs = /* @__PURE__ */ new Map();
	const pattern = new RegExp(`^(${AGENTS.join("|")})-session: ([A-Za-z0-9_-]+)\\s*$`, "gm");
	for (const event of transcript.events) {
		if (event.kind !== "tool_result" && event.kind !== "assistant") continue;
		for (const match of event.text.matchAll(pattern)) {
			const ref = {
				agent: match[1],
				id: match[2]
			};
			if (ref.agent === transcript.agent && ref.id === transcript.id) continue;
			refs.set(formatSessionRef(ref), ref);
		}
	}
	return [...refs.values()];
}
function realOrSelf(path) {
	try {
		return realpathSync(path);
	} catch {
		try {
			return join(realpathSync(dirname(path)), basename(path));
		} catch {
			return path;
		}
	}
}
function repoPath(path, cwd, roots) {
	const abs = isAbsolute(path) ? path : resolve(cwd, path);
	for (const root of roots) for (const candidate of [abs, realOrSelf(abs)]) {
		const rel = relative(root, candidate);
		if (rel && !rel.startsWith("..") && !isAbsolute(rel)) return rel.split(sep).join("/");
	}
}
function addChange(turn, path, added, removed) {
	const change = turn.changes.find((c) => c.path === path);
	if (change) {
		change.added += added;
		change.removed += removed;
	} else turn.changes.push({
		path,
		added,
		removed
	});
}
function turnsOf(events, cwd, prefix, ctx, children) {
	const turns = [];
	const callTurn = /* @__PURE__ */ new Map();
	const eventTurn = /* @__PURE__ */ new Map();
	for (const event of events) {
		const opens = event.kind === "user" && !event.steering || event.kind === "system";
		if (event.kind !== "tool_result" && (opens || !turns.length)) turns.push({
			at: event.ts,
			messages: [],
			changes: [],
			runs: []
		});
		const turn = turns.at(-1);
		if (!turn) continue;
		const time = Date.parse(event.ts);
		if (!Number.isNaN(time)) ctx.activity.set(turn, Math.max(ctx.activity.get(turn) ?? -1e400, time));
		if (event.kind === "tool_result") continue;
		const index = turns.length - 1;
		eventTurn.set(event, index);
		if (event.kind === "user" || event.kind === "system") turn.messages.push({
			role: event.kind,
			at: event.ts,
			text: event.text
		});
		else if (event.kind === "assistant") turn.messages.push({
			role: "agent",
			at: event.ts,
			text: event.text
		});
		else {
			if (event.callId) callTurn.set(event.callId, index);
			for (const edit of event.edits ?? []) {
				const file = ctx.file(edit.path, cwd);
				if (!file) continue;
				const { path, home } = file;
				const change = {
					turn,
					added: edit.added.length,
					removed: edit.removed.length
				};
				if (home) addChange(turn, path, change.added, change.removed);
				const hashes = new Set(edit.added.map(lineHash).filter((h) => h !== void 0));
				const ts = Date.parse(event.ts);
				ctx.written.push({
					turn: `${prefix}${index}`,
					ts,
					path,
					hashes,
					...!home ? { change } : {}
				});
			}
		}
	}
	for (const child of children) {
		let index = child.event && child.event.kind !== "tool_result" ? eventTurn.get(child.event) : child.callId === void 0 ? void 0 : callTurn.get(child.callId);
		if (index === void 0) {
			index = turns.length - 1;
			while (index > 0 && Date.parse(turns[index].at) > child.startMs) index--;
		}
		const turn = turns[index];
		if (!turn) continue;
		const runPrefix = `${prefix}${index}.${turn.runs.length}.`;
		const childCwd = child.transcript.cwd || cwd;
		const runTurns = turnsOf(child.transcript.events, childCwd, runPrefix, ctx, child.children);
		const first = runTurns[0];
		if (child.prompt && !first?.messages.some((m) => m.role === "user")) {
			const at = first?.at ?? turn.at;
			if (first) first.messages.unshift({
				role: "user",
				at,
				text: child.prompt
			});
			else runTurns.push({
				at,
				messages: [{
					role: "user",
					at,
					text: child.prompt
				}],
				changes: [],
				runs: []
			});
		}
		const run = {
			label: child.label,
			turns: runTurns,
			...child.agent ? { agent: child.agent } : {}
		};
		turn.runs.push(run);
	}
	return turns;
}
function sourcemapOf(written, added) {
	const byPath = /* @__PURE__ */ new Map();
	const ordered = written.map((w, order) => ({
		w,
		order
	})).sort((a, b) => (a.w.ts || 0) - (b.w.ts || 0) || a.order - b.order).map(({ w }) => w);
	for (const w of ordered) byPath.set(w.path, [...byPath.get(w.path) ?? [], w]);
	const map = {};
	const attributed = /* @__PURE__ */ new Set();
	for (const [path, lines] of added) {
		const edits = byPath.get(path);
		if (!edits) continue;
		for (const line of lines) {
			const hash = lineHash(line);
			if (!hash) continue;
			const last = [...edits].reverse().find((w) => w.hashes.has(hash));
			if (last) {
				(map[path] ??= {})[hash] = last.turn;
				attributed.add(last);
			}
		}
	}
	for (const { path, change } of attributed) if (change) addChange(change.turn, path, change.added, change.removed);
	return map;
}
function scopedMessages(turn, sinceMs) {
	const last = turn.messages.findLast((m) => m.role === "agent");
	return turn.messages.filter((m, i) => i === 0 && (m.role === "user" || m.role === "system") || m.role === "user" && Date.parse(m.at) >= sinceMs || m === last);
}
function retainMessage(turns, kept, index, message) {
	const source = turns[index];
	const turn = kept[index] ??= {
		at: source.at,
		messages: [],
		changes: [],
		runs: []
	};
	turn.messages = source.messages.filter((m) => m === message || turn.messages.includes(m));
}
function evidenceTurns(turns, prefix, ctx) {
	return turns.map((turn, i) => {
		const path = `${prefix}${i}`;
		const own = ctx.hits.has(path) || turn.changes.some((c) => ctx.changedPaths.has(c.path)) && (ctx.activity.get(turn) ?? -1e400) >= ctx.sinceMs;
		const runs = turn.runs.flatMap((run, j) => {
			const kept = scopeRun(run, `${path}.${j}.`, ctx);
			return kept ? [kept] : [];
		});
		if (!own && !runs.length) return void 0;
		const kept = {
			at: turn.at,
			messages: scopedMessages(turn, ctx.sinceMs),
			changes: own ? turn.changes : [],
			runs
		};
		ctx.paths.set(kept, path);
		return kept;
	});
}
function scopeRun(run, prefix, ctx) {
	const kept = evidenceTurns(run.turns, prefix, ctx);
	if (!kept.some(Boolean)) return void 0;
	const briefIndex = run.turns.findIndex((t) => t.messages.some((m) => m.role === "user"));
	if (briefIndex >= 0) retainMessage(run.turns, kept, briefIndex, run.turns[briefIndex].messages.find((m) => m.role === "user"));
	const finalIndex = run.turns.findLastIndex((t) => t.messages.some((m) => m.role === "agent"));
	if (finalIndex >= 0) retainMessage(run.turns, kept, finalIndex, run.turns[finalIndex].messages.findLast((m) => m.role === "agent"));
	return {
		...run,
		turns: kept.filter((t) => t !== void 0)
	};
}
function keepPrecedingReplies(turns, kept) {
	kept.forEach((turn, i) => {
		if (!i || turn?.messages[0]?.role !== "user") return;
		const reply = turns[i - 1].messages.findLast((m) => m.role === "agent");
		if (reply) retainMessage(turns, kept, i - 1, reply);
	});
}
function remapSourcemap(sourcemap, turns, originals) {
	const paths = /* @__PURE__ */ new Map();
	function visit(turns, prefix) {
		turns.forEach((turn, i) => {
			const path = `${prefix}${i}`;
			const original = originals.get(turn);
			if (original !== void 0) paths.set(original, path);
			turn.runs.forEach((run, j) => visit(run.turns, `${path}.${j}.`));
		});
	}
	visit(turns, "");
	return Object.fromEntries(Object.entries(sourcemap).map(([path, lines]) => [path, Object.fromEntries(Object.entries(lines).map(([hash, turn]) => [hash, paths.get(turn)]))]));
}
function scopeToCommit(turns, sourcemap, sinceMs, activity, changedPaths, fallback) {
	const ctx = {
		hits: new Set(Object.values(sourcemap).flatMap((lines) => Object.values(lines))),
		sinceMs,
		activity,
		changedPaths,
		paths: /* @__PURE__ */ new Map()
	};
	const kept = evidenceTurns(turns, "", ctx);
	const last = turns.at(-1);
	if (!kept.some(Boolean) && fallback && last) kept[turns.length - 1] = {
		at: last.at,
		messages: scopedMessages(last, 1e400),
		changes: [],
		runs: []
	};
	keepPrecedingReplies(turns, kept);
	const scoped = kept.filter((t) => t !== void 0);
	return {
		turns: scoped,
		sourcemap: remapSourcemap(sourcemap, scoped, ctx.paths)
	};
}
function countTurns(turns) {
	return turns.reduce((n, t) => n + 1 + t.runs.reduce((m, r) => m + countTurns(r.turns), 0), 0);
}
function scrubOwnMessages(turns, sourcemap, relevance) {
	let messages = 0;
	let paragraphs = 0;
	const scrubbed = turns.map((turn) => {
		const results = turn.messages.map((m) => scrubMessage(m.text, relevance));
		if (results.every((r) => r.text === void 0)) {
			messages += turn.messages.length;
			return {
				...turn,
				messages: []
			};
		}
		return {
			...turn,
			messages: turn.messages.map((message, i) => {
				const { text, dropped } = results[i];
				paragraphs += dropped;
				return text === void 0 ? message : {
					...message,
					text
				};
			})
		};
	});
	const index = /* @__PURE__ */ new Map();
	return {
		turns: scrubbed.filter((turn, i) => {
			if (!turn.messages.length && !turn.runs.length && !turn.changes.length) return false;
			index.set(String(i), String(index.size));
			return true;
		}),
		sourcemap: Object.fromEntries(Object.entries(sourcemap).map(([path, lines]) => [path, Object.fromEntries(Object.entries(lines).map(([hash, turn]) => {
			const [head, ...rest] = turn.split(".");
			return [hash, [index.get(head) ?? head, ...rest].join(".")];
		}))])),
		messages,
		paragraphs
	};
}
function buildTrace(input, opts = {}) {
	const { agent, id, lines, cut, committedAt } = input;
	const cutoffMs = Date.parse(committedAt);
	const sidechain = input.subagent !== void 0;
	const session = parseSessionLines(agent, id, lines.slice(0, cut), sidechain);
	const children = input.subagents.map((subagent) => {
		const transcript = sliceTranscript(parseSessionLines(agent, subagent.id, subagent.lines, true), cutoffMs);
		const callId = subagent.toolUseId ?? session.agentLinks[subagent.id];
		const spawn = session.spawns.find((s) => s.callId === callId);
		const start = Date.parse(transcript.events[0]?.ts ?? "");
		return {
			transcript,
			label: spawn?.description || subagent.kind,
			prompt: spawn?.prompt ?? "",
			callId,
			startMs: Number.isNaN(start) ? 1e400 : start,
			children: []
		};
	});
	const transcripts = [session, ...children.map((child) => child.transcript)];
	const owners = [...children.map((child) => ({
		transcript: child.transcript,
		children: child.children
	})), {
		transcript: session,
		children
	}].map((owner) => ({
		...owner,
		named: namedSessions(owner.transcript)
	}));
	for (const delegated of input.delegated ?? []) {
		const matches = owners.flatMap((owner) => {
			if (!owner.named.some((r) => r.agent === delegated.agent && r.id === delegated.id)) return [];
			const pattern = new RegExp(`^${delegated.agent}-session: ${delegated.id}\\s*$`, "m");
			const event = owner.transcript.events.find((e) => (e.kind === "tool_result" || e.kind === "assistant") && pattern.test(e.text));
			return event ? [{
				...owner,
				event
			}] : [];
		});
		const owner = matches.filter((m) => m.transcript !== session).sort((a, b) => Date.parse(a.event.ts) - Date.parse(b.event.ts))[0] ?? matches.find((m) => m.transcript === session);
		if (!owner || owner.children.some((c) => c.agent === delegated.agent && c.transcript.id === delegated.id)) continue;
		const transcript = sliceTranscript(parseSessionLines(delegated.agent, delegated.id, delegated.lines, false), cutoffMs);
		if (!transcript.events.length) continue;
		transcripts.push(transcript);
		owner.children.push({
			transcript,
			label: delegated.agent,
			agent: delegated.agent,
			prompt: "",
			callId: owner.event.kind === "tool_result" ? owner.event.callId : void 0,
			startMs: Date.parse(owner.event.ts),
			event: owner.event,
			children: []
		});
	}
	const common = gitDir(input.root);
	const worktrees = /* @__PURE__ */ new Map();
	const worktreeOf = (dir) => {
		if (!worktrees.has(dir)) {
			const root = repoRoot(dir);
			worktrees.set(dir, root && gitDir(root) === common ? root : void 0);
		}
		return worktrees.get(dir);
	};
	const ownCheckout = (cwd) => !!cwd && (ranInside(cwd, input.root) || worktreeOf(cwd) !== void 0);
	const recordedCwds = new Set(transcripts.flatMap((t) => t.cwds).filter((cwd) => cwd && ranInside(cwd, input.root)).map((cwd) => resolve(cwd)));
	const nearest = (dir) => {
		let missing = "";
		for (let at = dir;; at = dirname(at)) try {
			realpathSync(at);
			if (missing && ranInside(missing, input.root) && [...recordedCwds].some((cwd) => ranInside(cwd, missing))) return missing;
			return worktreeOf(at);
		} catch {
			missing = at;
			if (dirname(at) === at) return void 0;
		}
	};
	const commitRoot = realOrSelf(input.root);
	const roots = /* @__PURE__ */ new Set([
		input.root,
		commitRoot,
		...opts.roots ?? []
	]);
	const ctx = {
		file: (path, cwd) => {
			const abs = isAbsolute(path) ? path : resolve(cwd, path);
			const checkout = nearest(dirname(abs));
			if (checkout) roots.add(checkout);
			const relative = repoPath(abs, cwd, [
				checkout,
				input.root,
				commitRoot
			].filter((r) => !!r));
			return relative ? {
				path: relative,
				home: !checkout || realOrSelf(checkout) === commitRoot
			} : void 0;
		},
		written: [],
		activity: /* @__PURE__ */ new Map()
	};
	const cwd = session.cwd || input.root;
	let turns = turnsOf(session.events, cwd, "", ctx, children.filter((c) => c.transcript.events.length));
	const outside = !sidechain && !input.committer && !ownCheckout(cwd);
	if (outside) ctx.written = ctx.written.filter((w) => w.turn.includes("."));
	const sourcemap = sourcemapOf(ctx.written, input.added);
	const relevance = outside ? input.parent : void 0;
	if (outside && !relevance) turns = turns.map((turn) => ({
		...turn,
		messages: [],
		changes: []
	}));
	const title = sidechain ? input.subagent?.label : agent === "claude" && !outside ? sessionTitle(lines.slice(0, cut)) : void 0;
	const since = Date.parse(input.since ?? "");
	const scoped = scopeToCommit(turns, sourcemap, Number.isNaN(since) ? -1e400 : since, ctx.activity, new Set(input.added.keys()), !outside);
	if (outside && !scoped.turns.length) return void 0;
	const own = relevance ? scrubOwnMessages(scoped.turns, scoped.sourcemap, relevance) : {
		...scoped,
		messages: 0,
		paragraphs: 0
	};
	const upload = {
		agent,
		...title ? { title } : {},
		...session.model ? { model: session.model } : {},
		committedAt,
		turns: own.turns,
		sourcemap: own.sourcemap
	};
	for (const root of worktrees.values()) if (root) roots.add(root);
	const redacted = redactValue(upload, {
		...opts,
		roots: [...roots]
	});
	const kept = countTurns(own.turns);
	return {
		upload: redacted.value,
		findings: redacted.findings,
		report: {
			findings: redacted.findings,
			turns: {
				kept,
				dropped: countTurns(turns) - kept
			},
			messages: own.messages,
			paragraphs: own.paragraphs,
			...relevance ? { parent: true } : {}
		}
	};
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/errors.ts
function firstLine(err) {
	return err.message.split("\n")[0];
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/upload.ts
function subagentsOf(ref, file, paths) {
	if (isClaudeSubagent(ref)) return [];
	const json = (p) => JSON.stringify(p).slice(1, -1);
	const ascii = (p) => p.replace(/[^ -~\t\n\r]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
	const needles = [...paths.flatMap((p) => {
		const forms = [p, p.replaceAll("/", "\\")].map(json);
		return [
			p,
			...forms,
			...forms.map(ascii)
		];
	}), "-session: "];
	return listSubagents(ref, file).filter((subagent) => ref.agent === "opencode" || fileMentions(subagent.file, needles)).map((subagent) => ({
		id: subagent.id,
		kind: subagent.kind,
		toolUseId: subagent.toolUseId,
		lines: sessionLines({
			agent: ref.agent,
			id: subagent.id
		}, subagent.file)
	}));
}
function sessionFileOf(marker, ref) {
	return marker.file && existsSync(marker.file) ? marker.file : findSessionFile(ref);
}
function previousCommit(all, marker) {
	const earlier = all.filter((m) => m.session === marker.session).map((m) => Date.parse(m.ts)).filter((ms) => ms < Date.parse(marker.ts));
	return earlier.length ? new Date(Math.max(...earlier)).toISOString() : void 0;
}
function repositoryRelevance(cwd, root, sha, traceId, paths, home) {
	const repo = repositoryOfRemotes(remoteUrls(cwd, "origin"));
	const worktrees = (tryGit([
		"worktree",
		"list",
		"--porcelain"
	], { cwd }) ?? "").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
	const branches = sha ? (tryGit([
		"for-each-ref",
		"--contains",
		sha,
		"--format=%(refname:short)",
		"refs/heads",
		"refs/remotes"
	], { cwd }) ?? "").split("\n").filter(Boolean) : [];
	return relevanceOf({
		owner: repo?.owner,
		repo: repo?.repo,
		checkouts: [root, ...worktrees],
		home,
		branches,
		commit: sha,
		traceId,
		paths
	});
}
function buildMarkerTrace(marker, all, cwd, root, opts = {}) {
	const ref = parseSessionRef(marker.session);
	const file = ref ? sessionFileOf(marker, ref) : void 0;
	if (!ref || !file) return void 0;
	const sha = marker.commit ?? commitOfTrace(cwd, marker.traceId);
	const resolved = sha ? {
		...marker,
		commit: sha
	} : marker;
	const added = sha ? addedLines(cwd, sha) : /* @__PURE__ */ new Map();
	const lines = sessionLines(ref, file);
	const subagents = subagentsOf(ref, file, [...added.keys()]);
	const transcripts = [parseSessionLines(ref.agent, ref.id, lines, isClaudeSubagent(ref)), ...subagents.map((s) => parseSessionLines(ref.agent, s.id, s.lines, true))];
	const named = new Map(transcripts.flatMap((t) => namedSessions(t)).map((r) => [formatSessionRef(r), r]));
	const delegated = [];
	for (const session of named.values()) {
		const file = findSessionFile(session);
		if (file) delegated.push({
			...session,
			lines: sessionLines(session, file)
		});
	}
	return {
		ref,
		resolved,
		built: buildTrace({
			agent: ref.agent,
			id: ref.id,
			lines,
			cut: marker.line,
			committedAt: marker.ts,
			since: previousCommit(all, marker),
			subagents,
			delegated,
			root,
			added,
			...marker.parent ? { parent: repositoryRelevance(cwd, root, sha, marker.traceId, [...added.keys()], opts.homeDir) } : {},
			...isClaudeSubagent(ref) ? { subagent: { label: claudeSubagentLabel(file) } } : {},
			...marker.committer ? { committer: true } : {}
		}, opts)
	};
}
async function uploadMarkers(client, target, stateDir, cwd, root, markers, opts = {}) {
	const pending = pendingMarkers(markers);
	const all = readMarkers(stateDir);
	const result = {
		uploaded: [],
		skipped: [],
		masked: [],
		missing: [],
		outside: [],
		retracted: [],
		failed: void 0
	};
	const missing = /* @__PURE__ */ new Set();
	for (const marker of pending) try {
		const prepared = buildMarkerTrace(marker, all, cwd, root, opts);
		if (!prepared) {
			const ref = parseSessionRef(marker.session);
			if (ref && !missing.has(marker.session)) result.missing.push(ref);
			missing.add(marker.session);
			continue;
		}
		const { ref, resolved, built } = prepared;
		if (!built) {
			saveSettled(stateDir, [resolved], "omitted");
			result.outside.push(marker);
			continue;
		}
		const findings = built.findings;
		const stored = await client.putTrace(target, marker.traceId, sessionName(ref), built.upload, resolved.commit);
		result.uploaded.push(marker);
		saveSettled(stateDir, [resolved], "uploaded");
		if (findings.length || stored.withheld) result.masked.push({
			session: formatSessionRef(ref),
			findings,
			withheld: stored.withheld
		});
	} catch (err) {
		if (err instanceof TracehubError && err.status === 409 && typeof err.body["error"] === "string") {
			saveSettled(stateDir, [marker], "retracted");
			result.retracted.push(marker);
			continue;
		}
		result.failed = {
			what: `trace ${marker.traceId} ${marker.session}`,
			error: firstLine(err)
		};
		break;
	}
	result.skipped = pending.filter((marker) => !result.uploaded.includes(marker) && !result.outside.includes(marker) && !result.retracted.includes(marker));
	return result;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/scrub/report.ts
var PATHS = /* @__PURE__ */ new Set(["local_path", "home_path"]);
function formatReport(report) {
	const masked = report.findings.filter((f) => !PATHS.has(f.type));
	const paths = report.findings.filter((f) => PATHS.has(f.type)).reduce((n, f) => n + f.count, 0);
	const parts = [masked.length ? formatFindings(masked) : "no secrets or personal data found"];
	if (paths) parts.push(`${paths} local path(s) rewritten`);
	const { kept, dropped } = report.turns;
	parts.push(`kept ${kept} of ${kept + dropped} turn(s)`);
	if (report.parent) parts.push(`dropped ${report.messages} message(s) and ${report.paragraphs} paragraph(s) of the parent session not about the repository`);
	return `scrubbed: ${parts.join("; ")}`;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/git/trailers.ts
var TRAILER_KEY = "Assisted-by";
function newTraceId() {
	return Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
}
function interpretTrailersArgs(target, id, messageFile, base = WEB_URL) {
	return [
		"interpret-trailers",
		"--in-place",
		"--trailer",
		`${TRAILER_KEY}: ${traceUrl(target, id, base)}`,
		messageFile
	];
}
function shouldSkipCommit(source, env) {
	if (hooksDisabled(env)) return true;
	return source === "merge" || source === "squash";
}
function hooksDisabled(env = process.env) {
	return env[ENV_DISABLE] === "0";
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/backfill.ts
function checkoutsNamed(command, home = "") {
	const dirs = [];
	for (const m of expandAssignments(command, home).matchAll(/(?:^|[\s;&|(])(?:cd|pushd|-C)\s+("[^"]+"|'[^']+'|[^\s;&|)]+)/g)) {
		let dir = m[1].replace(/^["']|["']$/g, "");
		if (home && (dir === "~" || dir.startsWith("~/"))) dir = home + dir.slice(1);
		if (isAbsolute(dir)) dirs.push(dir.replace(/\/+$/, ""));
	}
	return dirs;
}
var LOOKBACK_MS = 6048e5;
var SLACK_MS = 6e4;
var HIGH = 7;
var MEDIUM = 4;
var OutOfBudget = class extends Error {};
function candidateOf(ref, file, lines, opts = {}) {
	const sidechain = opts.sidechain ?? false;
	const events = [];
	const branches = /* @__PURE__ */ new Set();
	let cwd = "";
	lines.forEach((line, index) => {
		if (opts.deadline && index % 256 === 0 && Date.now() > opts.deadline) throw new OutOfBudget();
		if (!line.trim()) return;
		const parsed = parseSessionLines(ref.agent, ref.id, [line], sidechain);
		if (!cwd && parsed.cwd) cwd = parsed.cwd;
		for (const event of parsed.events) events.push({
			event,
			line: index
		});
		const branch = /"gitBranch":"([^"]+)"/.exec(line)?.[1];
		if (branch) branches.add(branch);
	});
	return {
		ref,
		file,
		lines,
		sidechain,
		parent: opts.parent,
		cwd,
		branches: [...branches],
		events
	};
}
function commitTimeMs(commit) {
	return commit.committerMs - commit.authorMs > 36e5 ? commit.authorMs : commit.committerMs;
}
var COMMIT_OUTPUT = /\[[^\]\n]*?\s([0-9a-f]{7,40})\]/g;
function commitOutputNames(text, sha) {
	for (const m of text.matchAll(COMMIT_OUTPUT)) if (sha.startsWith(m[1])) return m[1];
}
function telling(line) {
	const t = line.trim();
	return t.length >= 10 && /[A-Za-z]/.test(t);
}
function editedPath(path, cwd, files) {
	const full = isAbsolute(path) ? path : resolve(cwd || "/", path);
	return files.find((f) => full === f || full.endsWith(`/${f}`));
}
var TRUNK = /* @__PURE__ */ new Set([
	"main",
	"master",
	"HEAD",
	"develop"
]);
function confidenceOf(score, tied) {
	if (tied && score >= HIGH) return "high";
	if (score >= MEDIUM) return "medium";
	return "low";
}
function scoreMatch(commit, candidate, repo) {
	const atMs = commitTimeMs(commit);
	const ts = (e) => Date.parse(e.ts);
	const before = candidate.events.filter(({ event }) => {
		const t = ts(event);
		return t <= atMs + SLACK_MS && t >= commit.authorMs - LOOKBACK_MS;
	});
	if (!before.length) return void 0;
	const evidence = [];
	let score = 0;
	let tied = false;
	const short = commit.sha.slice(0, 7);
	const results = /* @__PURE__ */ new Map();
	for (const { event, line } of candidate.events) if (event.kind === "tool_result" && !event.background) results.set(event.callId, {
		at: ts(event),
		text: event.text,
		line
	});
	const commitCalls = candidate.events.flatMap(({ event }) => {
		if (event.kind !== "tool_call" || !isCommitCall(event.name, event.arg)) return [];
		const result = results.get(event.callId);
		return [commit.authorMs, commit.committerMs].some((t) => ts(event) <= t + SLACK_MS && (result?.at ?? 1e400) >= t) ? [{
			arg: event.arg,
			result
		}] : [];
	});
	let cut;
	for (const { result } of commitCalls) if (result && commitOutputNames(result.text, commit.sha)) {
		cut = result.line + 1;
		break;
	}
	if (cut !== void 0) {
		score += 6;
		tied = true;
		evidence.push(`git commit output names ${short}`);
	}
	const subject = commit.subject.trim();
	const carries = (arg) => subject.length >= 10 && arg.includes(subject.slice(0, 60));
	const committed = commitCalls.some(({ arg }) => carries(arg));
	if (committed) {
		score += 3;
		evidence.push("a git commit call carries its subject");
	}
	const inCheckout = (arg) => checkoutsNamed(arg, repo.home).some((dir) => repo.contains(dir));
	const committedHere = commitCalls.some(({ arg }) => inCheckout(arg));
	const ranHere = !!candidate.cwd && repo.contains(candidate.cwd);
	const ran = cut !== void 0 || commitCalls.some(({ arg }) => carries(arg) && (inCheckout(arg) || ranHere));
	const edits = before.flatMap(({ event }) => event.kind === "tool_call" ? event.edits ?? [] : []);
	const inRepo = committedHere || ranHere || edits.some((e) => isAbsolute(e.path) && repo.contains(e.path));
	if (inRepo) {
		score += 2;
		tied = true;
		evidence.push("ran in a checkout of the repository");
	}
	if (repo.slug) {
		const slug = repo.slug.toLowerCase().replace(/[.]/g, "\\.");
		const pullUrl = repo.pull ? new RegExp(`github\\.com/${slug}/pull/${repo.pull}(?![0-9])`, "i") : void 0;
		const repoUrl = new RegExp(`github\\.com[/:]${slug}(?:\\.git)?(?![\\w.-])`, "i");
		const texts = candidate.events.map(({ event }) => event.kind === "tool_call" ? event.arg : event.text);
		if (pullUrl && texts.some((t) => pullUrl.test(t))) {
			score += 3;
			tied = true;
			evidence.push(`names pull request #${repo.pull}`);
		} else if (!inRepo && texts.some((t) => repoUrl.test(t))) {
			score += 1;
			tied = true;
			evidence.push(`names ${repo.slug} on GitHub`);
		}
	}
	if (repo.branch && !TRUNK.has(repo.branch) && candidate.branches.includes(repo.branch)) {
		score += 2;
		evidence.push(`on branch ${repo.branch}`);
	}
	const touched = /* @__PURE__ */ new Set();
	const written = /* @__PURE__ */ new Set();
	for (const edit of edits) {
		const path = editedPath(edit.path, candidate.cwd, commit.files);
		if (!path) continue;
		touched.add(path);
		for (const line of edit.added) written.add(line.trim());
	}
	if (touched.size) {
		score += Math.min(3, touched.size);
		evidence.push(`edited ${touched.size}/${commit.files.length} of its files`);
	}
	const wanted = new Set([...commit.added.values()].flat().filter(telling).map((l) => l.trim()));
	let share = 0;
	if (wanted.size && written.size) {
		const hit = [...wanted].filter((l) => written.has(l)).length;
		share = hit / wanted.size;
		if (hit) {
			score += share >= .5 ? 3 : share >= .2 ? 2 : 1;
			evidence.push(`wrote ${Math.round(share * 100)}% of its added lines`);
		}
	}
	const edited = edits.some((edit) => {
		const full = resolve(candidate.cwd || "/", edit.path);
		return !!editedPath(full, "", commit.files) && repo.contains(full) && (!wanted.size || edit.added.some((l) => wanted.has(l.trim())));
	});
	if (!tied && touched.size && (share >= .5 || committed && share > 0)) tied = true;
	if (cut === void 0) cut = before.at(-1).line + 1;
	return {
		session: formatSessionRef(candidate.ref),
		score,
		confidence: confidenceOf(score, tied),
		tied,
		evidence,
		edited,
		ran,
		cut
	};
}
function chosen(match, named = false) {
	if (!match.tied) return false;
	if (named) return match.confidence !== "low";
	return match.confidence === "high" && (match.edited || match.ran);
}
function soleCommitter(matches) {
	const ran = new Set(matches.filter(({ match }) => match.ran).map(({ match }) => match.session));
	return ran.size === 1 ? [...ran][0] : void 0;
}
function rankMatches(commit, candidates, repo, deadline) {
	const scored = candidates.map((candidate) => {
		if (deadline && Date.now() > deadline) throw new OutOfBudget();
		return {
			candidate,
			match: scoreMatch(commit, candidate, repo)
		};
	}).filter((s) => s.match !== void 0 && s.match.score > 0).sort((a, b) => b.match.score - a.match.score);
	const parents = new Set(scored.filter((s) => chosen(s.match)).map((s) => s.match.session));
	return scored.filter((s) => !s.candidate.parent || !parents.has(s.candidate.parent));
}
function additions(commit, candidates, repo, linked, deadline) {
	return rankMatches(commit, candidates, repo, deadline).filter(({ candidate, match }) => chosen(match) && match.edited && (!!candidate.parent || !!candidate.cwd && repo.contains(candidate.cwd)) && !linked.has(match.session) && !(candidate.parent && linked.has(candidate.parent)));
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/io.ts
function fail(msg) {
	process.stderr.write(`tracehub: ${msg}\n`);
	process.exit(1);
}
function warn(msg) {
	process.stderr.write(`tracehub: ${msg}\n`);
}
function out(msg) {
	process.stdout.write(`${msg}\n`);
}
function requireTerminal(command, interactive) {
	if (!(interactive ?? (process.stdin.isTTY && process.stdout.isTTY))) throw new Error(`${command} asks questions, so it needs an interactive terminal; run "tracehub ${command}" in one.`);
}
var Reported = class extends Error {};
function usageError(command, args) {
	const extra = [...args.positional.slice(1), ...Object.keys(args.flags).map((flag) => `--${flag}`)];
	return /* @__PURE__ */ new Error(`${command} takes no arguments (got ${extra.join(" ")}); see "tracehub ${command} --help".`);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/auth.ts
var REFRESH_BEFORE_EXPIRY_MS = 3e5;
var AuthError = class extends Error {};
function authFile() {
	return join(configDir(), "auth.json");
}
function readAuth() {
	const { login, accessToken, refreshToken, expiresAt } = readJsonObject(authFile());
	if (typeof login !== "string" || typeof accessToken !== "string") return;
	if (typeof expiresAt !== "number") return void 0;
	return {
		login,
		accessToken,
		refreshToken: typeof refreshToken === "string" ? refreshToken : null,
		expiresAt
	};
}
function writeAuth(auth) {
	const file = authFile();
	mkdirSync(configDir(), {
		recursive: true,
		mode: 448
	});
	writeFileSync(file, `${JSON.stringify(auth, null, 2)}\n`, { mode: 384 });
	chmodSync(file, 384);
	return file;
}
function clearAuth() {
	const file = authFile();
	const existed = existsSync(file);
	rmSync(file, { force: true });
	return existed;
}
function isExpired(auth, now = Date.now()) {
	return auth.expiresAt <= now && !auth.refreshToken;
}
function refreshFailure(err) {
	if (err instanceof GitHubRefusal) return new AuthError(`your tracehub sign-in expired (GitHub answered ${err.code}); run "tracehub setup" to sign in again`);
	return new AuthError(`could not refresh the tracehub sign-in: ${err.message}`);
}
async function freshAuth(auth, env = process.env, fetchFn) {
	const { refreshToken } = auth;
	if (!refreshToken || auth.expiresAt - Date.now() > REFRESH_BEFORE_EXPIRY_MS) return auth;
	let tokens;
	try {
		tokens = await refreshTokens(githubClient(env, fetchFn), refreshToken);
	} catch (err) {
		if (err instanceof GitHubRefusal) clearAuth();
		throw refreshFailure(err);
	}
	const next = {
		login: auth.login,
		...tokens
	};
	writeAuth(next);
	return next;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/redact/deny.ts
var DENY_MIN_LENGTH = 6;
function denyFile() {
	return join(configDir(), "deny.txt");
}
function parseDenyList(text) {
	return [...new Set(text.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.length >= DENY_MIN_LENGTH))];
}
function readDenyList(file = denyFile()) {
	try {
		return existsSync(file) ? parseDenyList(readFileSync(file, "utf8")) : [];
	} catch {
		return [];
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/remote.ts
var UPLOAD_BUDGET_MS = 15e3;
var BACKGROUND_BUDGET_MS = 6e5;
function pushBudgetMs() {
	const test = Number(process.env[ENV_TEST_PUSH_BUDGET]);
	return process.env["TRACEHUB_TEST"] !== void 0 && test > 0 ? test : UPLOAD_BUDGET_MS;
}
function usableAuth() {
	const auth = readAuth();
	return auth && !isExpired(auth) ? auth : void 0;
}
function clientFor(auth, budgetMs) {
	const opts = budgetMs === void 0 ? {} : { deadline: Date.now() + budgetMs };
	return new TracehubClient(tracehubUrl(), auth.accessToken, opts);
}
function redactOptions() {
	return {
		homeDir: home(),
		homePaths: true,
		deny: readDenyList()
	};
}
function reportMasked(masked) {
	for (const m of masked) {
		if (m.findings.length) warn(`${m.session}: masked ${formatFindings(m.findings)} before upload`);
		if (m.withheld) warn(`${m.session}: tracehub withheld ${m.withheld} message(s) that look sensitive`);
	}
}
function commitCount(markers) {
	return new Set(markers.map((m) => m.traceId)).size;
}
function describeUpload(result) {
	const sessions = new Set(result.uploaded.map((m) => m.session)).size;
	const commits = commitCount(result.uploaded);
	const pending = result.skipped.length ? `, ${result.skipped.length} left pending` : "";
	return `uploaded the traces of ${commits} commit(s) from ${sessions} session(s) to ${tracehubUrl()}${pending}`;
}
function traceUrls(target, markers) {
	const repo = `${webUrl()}/t/${target.owner}/${target.repo}`;
	return [...new Set(markers.map((m) => `${repo}/${m.traceId}`))];
}
function ranOutOfTime(result) {
	return !!result.failed && /budget exhausted|timeout|timed out/i.test(result.failed.error);
}
var LOW_DISK_BYTES = 0x6400000;
function lowDisk(dir) {
	let free;
	const test = Number(process.env[ENV_TEST_FREE_BYTES]);
	if (process.env["TRACEHUB_TEST"] !== void 0 && test >= 0 && process.env["TRACEHUB_TEST_FREE_BYTES"]) free = test;
	else try {
		const stat = statfsSync(dir);
		free = stat.bavail * stat.bsize;
	} catch {
		return;
	}
	return free < LOW_DISK_BYTES ? `low disk space (${Math.floor(free / 1048576)} MB free)` : void 0;
}
function describeFailure(error) {
	if (/ENOSPC/.test(error)) return `low disk space: the disk is full (${error}); free some space`;
	if (/^413\b|Payload Too Large/i.test(error)) return `the trace is too large for TraceHub (${error})`;
	if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|socket hang up/i.test(error)) return `network error, TraceHub could not be reached (${error})`;
	return error;
}
function reportUpload(result, target, emit, background) {
	if (result.failed) {
		warn(`WARNING: trace upload incomplete; ${result.failed.what}: ${describeFailure(result.failed.error)}`);
		warn(background ? `Your Git push can continue. The upload goes on in the background (log: ${background}).` : "Your Git push can continue. Pending traces are retried on your next push.");
	}
	reportMasked(result.masked);
	for (const ref of result.missing) warn(`session ${formatSessionRef(ref)} not found on this machine; its markers stay pending`);
	for (const session of new Set(result.outside.map((m) => m.session))) warn(`session ${session} ran outside the repository and none of its subagents changed it; nothing uploaded`);
	for (const session of new Set(result.retracted.map((m) => m.session))) warn(`session ${session} was retracted; nothing uploaded`);
	emit(describeUpload(result));
	for (const url of traceUrls(target, result.uploaded)) emit(url);
}
async function signedInClient() {
	const stored = usableAuth();
	if (!stored) throw new Error("not signed in; run \"tracehub setup\"");
	const auth = await freshAuth(stored);
	return {
		client: clientFor(auth),
		auth
	};
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/consent.ts
function normalizeRemote(url) {
	let s = url.trim();
	const scp = /^[^@/]+@([^:]+):(.+)$/.exec(s);
	if (scp) s = `${scp[1]}/${scp[2]}`;
	else s = s.replace(/^[a-z+]+:\/\//i, "").replace(/^[^@]+@/, "");
	s = s.replace(/:\d+\//, "/");
	s = s.replace(/\/+$/, "").replace(/\.git$/, "");
	return s.toLowerCase();
}
function readConsent(file) {
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8"));
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
	} catch {}
	return {};
}
function writeConsent(file, store) {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`);
}
function getConsent(store, remote) {
	const key = consentScope(remote);
	if (!key || key.endsWith("/*")) return void 0;
	const owner = key.split("/")[1];
	for (const scope of [key, `github.com/${owner}/*`]) {
		const value = store[scope]?.upload;
		if (typeof value === "boolean") return value;
	}
}
function consentScope(remote) {
	if (!/^(?:github\.com\/|git@github\.com:|https:\/\/(?:[^/@]+@)?github\.com(?::443)?\/|ssh:\/\/git@github\.com\/)/i.test(remote.trim())) return void 0;
	const key = normalizeRemote(remote);
	return /^github\.com\/[a-z0-9-]+\/(?:\*|[a-z0-9_.-]+)$/.test(key) && ![".", ".."].includes(key.split("/")[2] ?? "") ? key : void 0;
}
function scopeKey(scope) {
	const value = scope.trim();
	if (!value || /[:*]/.test(value) || value.startsWith("github.com/")) return void 0;
	return consentScope(`github.com/${value.includes("/") ? value : `${value}/*`}`);
}
function consentRules(store) {
	return Object.entries(store).filter(([key, entry]) => consentScope(key) === key && typeof entry?.upload === "boolean").map(([key, entry]) => {
		const organization = key.endsWith("/*");
		return {
			key,
			scope: key.slice(11, organization ? -2 : void 0),
			kind: organization ? "organization" : "repository",
			upload: entry.upload
		};
	}).sort((a, b) => a.scope.localeCompare(b.scope));
}
function ignoredRules(store) {
	const kept = new Set(consentRules(store).map((rule) => rule.key));
	return Object.keys(store).filter((key) => !kept.has(key));
}
function setConsent(store, remote, upload, now = /* @__PURE__ */ new Date()) {
	const scope = consentScope(remote);
	if (!scope) throw new Error("Consent requires a GitHub organization or repository.");
	return {
		...store,
		[scope]: {
			upload,
			ts: now.toISOString()
		}
	};
}
function removeConsent(store, keys) {
	return Object.fromEntries(Object.entries(store).filter(([key]) => !keys.includes(key)));
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/agentShell.ts
function unescapePs(text) {
	return text.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
}
var ANCESTORS = 8;
function committingShell(pid = process.ppid) {
	let inGit = false;
	for (let depth = 0; depth < ANCESTORS && pid > 1; depth++) {
		const ps = spawnSync("ps", [
			"-ww",
			"-o",
			"ppid=",
			"-o",
			"command=",
			"-p",
			String(pid)
		], {
			encoding: "utf8",
			timeout: 2e3
		});
		const m = /^\s*(\d+)\s+([\s\S]*?)\s*$/.exec(ps.stdout ?? "");
		if (ps.status !== 0 || !m) return void 0;
		const command = unescapePs(m[2]);
		const git = basename(command.split(/\s/, 1)[0]) === "git";
		if (inGit && !git) return isCommitCommand(command) ? command : void 0;
		inGit ||= git;
		pid = Number(m[1]);
	}
}
function shellRuns(shell, command) {
	const plain = (text) => text.replace(/[^A-Za-z0-9]/g, "");
	const call = plain(command);
	return !!call && plain(shell).includes(call);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/repo.ts
function stateDir(cwd) {
	const git = gitDir(cwd);
	if (!git) fail("not a git repository");
	const dir = join(git, GIT_STATE_DIR);
	mkdirSync(dir, { recursive: true });
	return dir;
}
function forcedSessions() {
	return (process.env["TRACEHUB_ID"] ?? "").split(",").map((s) => parseSessionRef(s)).filter((ref) => ref !== void 0);
}
var openCalls = /* @__PURE__ */ new Map();
function openCallsOf(ref, file, sidechain = false) {
	const size = statSync(file).size;
	const key = `${sidechain ? "sub" : "own"}:${file}`;
	const known = openCalls.get(key);
	if (known?.size === size) return known.calls;
	const calls = openCommitCalls(ref.agent, sessionLineStream(ref, file), sidechain);
	openCalls.set(key, {
		size,
		calls
	});
	return calls;
}
function committingSubagents(ref, file, root) {
	return listClaudeSubagents(file).flatMap((sub) => {
		const calls = openCallsOf({
			agent: "claude",
			id: sub.id
		}, sub.file, true);
		if (!calls.length) return [];
		return [{
			attach: shareParent() ? [{
				...ref,
				file,
				parent: true
			}] : [{
				agent: "claude",
				id: `${CLAUDE_SUBAGENT_PREFIX}${sub.id}`,
				file: sub.file
			}],
			calls,
			here: commitsIn(calls, claudeCwd(sub.file), root)
		}];
	});
}
function sessionCwd(ref, file) {
	return ref.agent === "claude" ? claudeCwd(file) : codexSessionMeta(firstLineOf(file))?.cwd ?? "";
}
function lookAt(ref, file, root) {
	try {
		if (openCallsOf(ref, file).at(-1)?.callId) return {
			sure: [{
				...ref,
				file,
				committer: true
			}],
			others: []
		};
		const cwd = sessionCwd(ref, file);
		if (cwd && ranInside(cwd, root)) return {
			sure: [{
				...ref,
				file
			}],
			others: []
		};
		if (ref.agent !== "claude") return {
			sure: [],
			others: []
		};
		const subagents = committingSubagents(ref, file, root);
		return {
			sure: subagents.filter((s) => s.here).flatMap((s) => s.attach),
			others: subagents.filter((s) => !s.here)
		};
	} catch {
		return {
			sure: [],
			others: []
		};
	}
}
var CALL_WAIT_MS = 2e4;
var CALL_POLL_MS = 200;
function callWaitMs() {
	const test = Number(process.env[ENV_TEST_CALL_WAIT]);
	return process.env["TRACEHUB_TEST"] !== void 0 && test > 0 ? test : CALL_WAIT_MS;
}
function sleep(ms) {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function environmentSessions(root) {
	const named = [parseSessionRef(`claude:${process.env["CLAUDE_CODE_SESSION_ID"] ?? ""}`), parseSessionRef(`codex:${process.env["CODEX_THREAD_ID"] ?? ""}`)].filter((ref) => ref !== void 0).flatMap((ref) => {
		const file = findSessionFile(ref);
		return file ? [{
			ref,
			file
		}] : [];
	});
	const look = () => named.map(({ ref, file }) => lookAt(ref, file, root));
	let looks = look();
	const sure = () => looks.flatMap((l) => l.sure);
	const others = () => looks.flatMap((l) => l.others);
	if (sure().length) return sure();
	const shell = named.some(({ ref }) => ref.agent === "claude") ? committingShell() : void 0;
	if (shell) {
		const wait = callWaitMs();
		const deadline = Date.now() + wait;
		for (;;) {
			const runs = others().filter((s) => s.calls.some((c) => shellRuns(shell, c.command)));
			if (sure().length || runs.length) return [...sure(), ...runs.flatMap((s) => s.attach)];
			if (Date.now() >= deadline) break;
			sleep(CALL_POLL_MS);
			looks = look();
		}
		warn(`no agent session had this commit's \`git commit\` call after ${wait / 1e3} s`);
		return [];
	}
	return others().length === 1 ? others()[0].attach : [];
}
function shareParent() {
	return process.env[ENV_SHARE_PARENT] === "1";
}
function withParents(sessions) {
	return sessions.map((session) => {
		if (!session.file || !isClaudeSubagent(session)) return session;
		const dir = dirname(dirname(session.file));
		const parentFile = `${dir}.jsonl`;
		if (!existsSync(parentFile)) return session;
		return {
			agent: "claude",
			id: basename(dir),
			file: parentFile,
			parent: true
		};
	});
}
function unique(sessions) {
	return [...new Map(sessions.map((s) => [formatSessionRef(s), s])).values()];
}
function resolveSessions(cwd, root) {
	const forced = forcedSessions();
	if (forced.length) return { sessions: shareParent() ? forced.map((s) => ({
		...s,
		parent: true
	})) : forced };
	const named = environmentSessions(root);
	if (named.length) return { sessions: unique(named) };
	const found = discoverActiveSessions(root, headTimestampMs(cwd) ?? Date.now() - 864e5);
	const committing = found.filter((ref) => ref.committing ?? (ref.agent === "opencode" ? opencodePendingCommitCall(ref.id) : pendingCommitCall(ref.agent, sessionLineStream(ref, ref.file))));
	const attached = (committing.length ? committing : found).map((f) => ({
		agent: f.agent,
		id: f.id,
		file: f.file
	}));
	return { sessions: unique(shareParent() ? withParents(attached) : attached) };
}
function consentFor(cwd) {
	const remote = originUrl(cwd);
	if (!remote) return void 0;
	return getConsent(readConsent(consentFile()), remote);
}
function uploadTargetFor(cwd) {
	return targetOfUploadRemotes(remoteUrls(cwd, "origin"));
}
function pushTargetFor(cwd, push) {
	const target = uploadTargetFor(cwd);
	if (!target) return void 0;
	const pushed = [push.url];
	if (push.remote && push.remote !== push.url) pushed.push(...remoteUrls(cwd, push.remote));
	const destination = repositoryOfRemotes(pushed);
	if (!destination) return void 0;
	return sameTarget(destination, target) ? { target } : {
		target,
		fork: destination
	};
}
function requireConsent(cwd, target) {
	if (consentFor(cwd) !== true) throw new Error(`no permission rule allows uploads for ${target.owner}/${target.repo}; run "tracehub setup"`);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/backfill.ts
var HOUR_MS = 36e5;
function commitFacts(cwd, sha) {
	const shown = tryGit([
		"-c",
		"core.quotePath=false",
		"show",
		"--first-parent",
		"--no-color",
		"--no-ext-diff",
		"--unified=0",
		"--format=%H%x00%P%x00%s%x00%at%x00%ct%x00",
		sha
	], { cwd });
	if (!shown) return void 0;
	const [full, parents, subject, at, ct, diff] = shown.split("\0");
	if ((parents ?? "").trim().split(/\s+/).length > 1) return void 0;
	const added = parseAddedLines(diff ?? "");
	return {
		sha: full,
		subject: subject ?? "",
		authorMs: Number(at) * 1e3,
		committerMs: Number(ct) * 1e3,
		files: [...added.keys()],
		added
	};
}
function repoOf(cwd, target, branch, pull) {
	const checkouts = (tryGit([
		"worktree",
		"list",
		"--porcelain"
	], { cwd }) ?? "").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
	const roots = /* @__PURE__ */ new Map();
	const paths = /* @__PURE__ */ new Map();
	const nearestDir = (path) => {
		for (let at = path;; at = dirname(at)) {
			if (existsSync(at) && statSync(at).isDirectory()) return at;
			if (dirname(at) === at) return void 0;
		}
	};
	const inOtherClone = (path) => {
		const dir = nearestDir(path);
		const root = dir && repoRoot(dir);
		if (!root) return false;
		if (!roots.has(root)) {
			const other = targetOfUploadRemotes(remoteUrls(root, "origin"));
			roots.set(root, !!other && sameTarget(other, target));
		}
		return roots.get(root);
	};
	return {
		branch,
		home: home(),
		slug: `${target.owner}/${target.repo}`,
		pull,
		checkouts,
		contains(path) {
			if (!paths.has(path)) paths.set(path, checkouts.some((c) => ranInside(path, c)) || inOtherClone(path));
			return paths.get(path);
		}
	};
}
var PUSH_MAX_FILE_BYTES = 67108864;
function candidates$1(sinceMs, hints, scope) {
	const found = [];
	const deadline = scope?.deadline;
	const inScope = (cwd, sub) => !scope || sub || scope.checkouts.some((c) => ranInside(cwd, c));
	const wanted = (lines, sub) => {
		if (scope && Date.now() > scope.deadline) throw new OutOfBudget();
		const has = (s) => lines.some((line) => line.includes(s));
		if (scope && sub && !scope.checkouts.some(has)) return false;
		return hints.some(has);
	};
	const read = (file) => {
		try {
			if (scope && statSync(file).size > PUSH_MAX_FILE_BYTES) return [];
			return readLines(file);
		} catch {
			return [];
		}
	};
	for (const entry of walkClaudeTranscripts(claudeProjectsDir())) {
		const id = entry.parent ? entry.id : claudeIdFromFile(entry.file);
		if (!id || entry.mtimeMs < sinceMs) continue;
		if (scope && !entry.parent && !inScope(claudeCwd(entry.file), false)) continue;
		const lines = read(entry.file);
		if (!wanted(lines, !!entry.parent)) continue;
		found.push(candidateOf({
			agent: "claude",
			id
		}, entry.file, lines, {
			deadline,
			...entry.parent && {
				sidechain: true,
				parent: `claude:${basename(entry.parent, ".jsonl")}`
			}
		}));
	}
	for (const { file } of walkCodexFiles(sinceMs)) {
		const meta = codexSessionMeta(firstLineOf(file));
		if (!meta || !inScope(meta.cwd, !!meta.parentId)) continue;
		const lines = read(file);
		if (!wanted(lines, !!meta.parentId)) continue;
		found.push(candidateOf({
			agent: "codex",
			id: meta.id
		}, file, lines, {
			deadline,
			...meta.parentId ? { parent: `codex:${meta.parentId}` } : {}
		}));
	}
	for (const { id, cwd } of listOpencodeSessions(sinceMs)) {
		if (!inScope(cwd, false)) continue;
		const lines = opencodeLines(id);
		if (!wanted(lines, false)) continue;
		found.push(candidateOf({
			agent: "opencode",
			id
		}, opencodeDb(), lines, { deadline }));
	}
	return found;
}
function editSessionMarkers(cwd, target, traces, deadline, known = readMarkers(stateDir(cwd))) {
	const commits = [];
	for (const [traceId, sha] of traces) {
		if (Date.now() > deadline) return void 0;
		if (!known.some((m) => m.traceId === traceId)) continue;
		const facts = commitFacts(cwd, sha);
		if (facts?.files.length) commits.push({
			traceId,
			facts
		});
	}
	if (!commits.length) return [];
	const repo = repoOf(cwd, target, tryGit([
		"symbolic-ref",
		"--quiet",
		"--short",
		"HEAD"
	], { cwd }));
	try {
		const pool = candidates$1(Math.min(...commits.map((c) => commitTimeMs(c.facts))) - HOUR_MS, commits.flatMap((c) => [c.facts.sha.slice(0, 7), ...c.facts.files]), {
			deadline,
			checkouts: repo.checkouts
		});
		return commits.flatMap(({ traceId, facts }) => {
			const linked = new Set(known.filter((m) => m.traceId === traceId).map((m) => m.session));
			return additions(facts, pool, repo, linked, deadline).map(({ match }) => ({
				traceId,
				session: match.session,
				line: match.cut,
				ts: new Date(commitTimeMs(facts)).toISOString(),
				commit: facts.sha,
				uploaded: false
			}));
		});
	} catch (err) {
		if (err instanceof OutOfBudget) return void 0;
		throw err;
	}
}
var day = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
async function backfill(args, cwd) {
	const pr = prOf(args);
	const shas = args.positional.slice(1);
	if (!pr && !shas.length && repoRoot(cwd)) for (const id of readRetry(stateDir(cwd))) {
		const sha = commitOfTrace(cwd, id);
		if (sha) shas.push(sha);
	}
	if (!pr && !shas.length) throw new Error("name a pull request with --pr <n>, or commits; see \"tracehub backfill --help\"");
	const root = repoRoot(cwd);
	if (!root) throw new Error("not a git repository; run it in a clone of the repository");
	const target = uploadTargetFor(cwd);
	if (!target) throw new Error(UPLOAD_POLICY_ERROR);
	const named = flagValue(args, "repo");
	if (named && named.toLowerCase() !== `${target.owner}/${target.repo}`) throw new Error(`this clone's origin is ${target.owner}/${target.repo}, not ${named}; run it in a clone of ${named}`);
	const dryRun = !!args.flags["dry-run"];
	const add = !!args.flags["add"];
	const only = (flagValue(args, "session") ?? "").split(",").filter(Boolean).map((s) => {
		const ref = parseSessionRef(s);
		if (!ref) throw new Error(`--session: "${s}" is not <claude|codex|opencode>:<id>`);
		return formatSessionRef(ref);
	});
	if (!dryRun) requireConsent(cwd, target);
	const { client, auth } = await signedInClient();
	let branch;
	let listed;
	if (pr) {
		const pull = await pullCommits(target, pr, auth.accessToken);
		if (pull.author.toLowerCase() !== auth.login.toLowerCase()) throw new Error(`${target.owner}/${target.repo}#${pr} was opened by ${pull.author}, not ${auth.login}; backfill only uploads to your own pull requests`);
		branch = pull.head;
		listed = pull.commits;
		if (listed.some(({ sha }) => !tryGit([
			"cat-file",
			"-e",
			`${sha}^{commit}`
		], { cwd }))) tryGit([
			"fetch",
			"--quiet",
			"origin",
			`pull/${pr}/head`
		], { cwd });
	} else listed = shas.map((sha) => ({
		sha,
		message: tryGit([
			"log",
			"-1",
			"--format=%B",
			sha
		], { cwd }) ?? ""
	}));
	const dir = stateDir(cwd);
	const local = readMarkers(dir);
	const commits = [];
	const traceOf = /* @__PURE__ */ new Map();
	const linkedOf = /* @__PURE__ */ new Map();
	for (const { sha, message } of listed) {
		const named = traceIds(message);
		let uploaded;
		const linked = /* @__PURE__ */ new Set();
		for (const id of named) try {
			const sessions = await traceSessions(target, id, auth.accessToken);
			if (!sessions) continue;
			uploaded ??= id;
			for (const s of sessions) linked.add(s);
		} catch (err) {
			warn(`trace ${id}: ${err.message}; counted as uploaded`);
			uploaded ??= id;
		}
		if (uploaded && !add) {
			out(`${sha.slice(0, 7)} already has trace ${named.join(", ")}; skipped`);
			updateRetry(dir, [], named);
			continue;
		}
		const facts = commitFacts(cwd, sha);
		if (!facts) {
			warn(`commit ${sha.slice(0, 7)} is a merge or not in this clone; skipped`);
			continue;
		}
		commits.push(facts);
		if (uploaded) {
			traceOf.set(facts.sha, uploaded);
			for (const m of local) if (m.traceId === uploaded) linked.add(m.session);
			linkedOf.set(facts.sha, linked);
		} else if (named[0]) traceOf.set(facts.sha, named[0]);
	}
	if (!commits.length) {
		out("nothing to backfill");
		return;
	}
	const since = Math.min(...commits.map(commitTimeMs)) - HOUR_MS;
	const hints = [...commits.map((c) => c.sha.slice(0, 7)), ...commits.flatMap((c) => c.files)];
	const repo = repoOf(cwd, target, branch, pr);
	let pool = candidates$1(since, hints);
	if (only.length) pool = pool.filter((c) => only.includes(formatSessionRef(c.ref)));
	const earlier = new Map(local.filter((m) => m.commit).map((m) => [m.commit, m.traceId]));
	const markers = [];
	for (const commit of commits) {
		out(`${commit.sha.slice(0, 7)} ${commit.subject} (${day(commitTimeMs(commit))} UTC)`);
		const recorded = pendingMarkers(local).filter((m) => m.traceId === traceOf.get(commit.sha));
		if (recorded.length) {
			for (const m of recorded) out(`  upload recorded ${m.session}`);
			markers.push(...recorded.map((m) => ({
				...m,
				commit: commit.sha
			})));
			continue;
		}
		const all = rankMatches(commit, pool, repo);
		const sole = soleCommitter(all);
		const likely = all.filter((r) => r.match.confidence !== "low");
		const ranked = (likely.length ? likely : all.slice(0, 1)).slice(0, 5);
		if (!ranked.length) out("  no session found");
		const traceId = traceOf.get(commit.sha) ?? earlier.get(commit.sha) ?? newTraceId();
		const linked = linkedOf.get(commit.sha);
		const added = linked && new Set(additions(commit, pool, repo, linked).map((r) => r.match.session));
		for (const { match } of ranked) {
			const take = added ? added.has(match.session) : chosen(match, only.includes(match.session) || match.session === sole);
			out(`  ${linked?.has(match.session) ? "linked" : !take ? "skip  " : added ? "add   " : "upload"} ${match.confidence.padEnd(6)} ${String(match.score).padStart(2)}  ${match.session}${match.tied ? "" : " (not tied to this repository)"}`);
			out(`         ${(match.session === sole ? [...match.evidence, "the only session that ran its git commit"] : match.evidence).join("; ") || "no evidence"}`);
			if (take) markers.push({
				traceId,
				session: match.session,
				line: match.cut,
				ts: new Date(commitTimeMs(commit)).toISOString(),
				commit: commit.sha,
				...shareParent() ? { parent: true } : {},
				uploaded: false
			});
		}
	}
	out(`${new Set(markers.map((m) => m.commit)).size} of ${commits.length} commit(s) have a session to upload`);
	if (dryRun || !markers.length) {
		if (dryRun) {
			const opts = redactOptions();
			for (const marker of markers) {
				const built = buildMarkerTrace(marker, local, cwd, root, opts)?.built;
				out(`${marker.commit?.slice(0, 7) ?? marker.traceId} ${marker.session}: ${built ? formatReport(built.report) : "nothing to upload"}`);
			}
			out("dry run: nothing uploaded");
		}
		return;
	}
	appendMarkers(dir, markers);
	const result = await uploadMarkers(client, target, dir, cwd, root, markers, redactOptions());
	reportUpload(result, target, out);
	const linked = /* @__PURE__ */ new Map();
	for (const m of result.uploaded) linked.set(m.commit, m.traceId);
	updateRetry(dir, [], [...linked.values()]);
	for (const [sha, traceId] of linked) {
		await client.linkCommit(target, sha, traceId);
		out(`linked trace ${traceId} to ${sha.slice(0, 7)}`);
	}
	if (pr && linked.size) {
		await client.checkPull(target, pr);
		out(`asked TraceHub to check ${target.owner}/${target.repo}#${pr} again`);
		out(`${webUrl()}/pr/${target.owner}/${target.repo}/${pr}`);
	}
	if (result.failed) throw new Error(`upload incomplete: ${result.failed.error}`);
}
async function cmdBackfill(args, cwd) {
	await backfill(args, cwd);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/client/registry.ts
var TIMEOUT_MS = 1e4;
function registryFile() {
	return join(configDir(), "consent-sync.json");
}
var MACHINE = /^[a-z0-9]{8,64}$/;
function readRegistryState() {
	if (!existsSync(registryFile())) return void 0;
	const { machine, pending, at, error } = readJsonObject(registryFile());
	if (typeof machine !== "string" || !MACHINE.test(machine)) return void 0;
	return {
		machine,
		pending: pending !== false,
		...typeof at === "string" ? { at } : {},
		...typeof error === "string" ? { error } : {}
	};
}
function writeState(state) {
	const next = {
		machine: readRegistryState()?.machine ?? Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join(""),
		...state
	};
	mkdirSync(dirname(registryFile()), { recursive: true });
	writeFileSync(registryFile(), `${JSON.stringify(next, null, 2)}\n`);
	return next;
}
function markPending(error) {
	writeState({
		pending: true,
		at: (/* @__PURE__ */ new Date()).toISOString(),
		...error ? { error } : {}
	});
}
function machineId() {
	return readRegistryState()?.machine ?? writeState({ pending: true }).machine;
}
function clearRegistryState() {
	rmSync(registryFile(), { force: true });
}
function registrationPending(store) {
	const state = readRegistryState();
	return state ? state.pending : consentRules(store).length > 0;
}
function registryRules(store) {
	return consentRules(store).map((rule) => ({
		scope: rule.scope,
		upload: rule.upload,
		at: store[rule.key]?.ts ?? (/* @__PURE__ */ new Date()).toISOString()
	}));
}
async function send(baseUrl, token, rules, options) {
	const fetchFn = options.fetchFn ?? fetch;
	const timeout = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS);
	const res = await fetchFn(`${baseUrl}/consent`, {
		method: "PUT",
		headers: {
			"user-agent": "tracehub-cli",
			authorization: `Bearer ${token}`,
			"content-type": "application/json"
		},
		body: JSON.stringify({
			machine: machineId(),
			rules
		}),
		signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout
	});
	if (!res.ok) throw await errorOf(res);
}
async function registerConsent(baseUrl, token, store, options = {}) {
	try {
		await send(baseUrl, token, registryRules(store), options);
	} catch (err) {
		markPending(reason(err));
		throw err;
	}
	writeState({
		pending: false,
		at: (/* @__PURE__ */ new Date()).toISOString()
	});
}
async function revokeRegistration(baseUrl, token, options = {}) {
	await send(baseUrl, token, [], options);
}
function reason(err) {
	if (err instanceof TracehubError) return err.message;
	const error = err;
	if (error?.name === "TimeoutError") return "TraceHub did not answer in time";
	return error?.cause?.code ?? error?.cause?.message ?? error?.message ?? String(err);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/bundle.ts
function bundle() {
	return {
		"version": "0.7.7",
		"url": "https://appos.assistant-ui.workers.dev/apps/tracehub/tracehub.mjs"
	};
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/git/hooks.ts
var START = "# tracehub:start";
var END = "# tracehub:end";
var NPM_REGISTRY = "https://registry.npmjs.org";
var VERSION = /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i;
function hookVersion() {
	const built = bundle();
	if (built) return built.version;
	let directory = dirname(fileURLToPath(import.meta.url));
	while (dirname(directory) !== directory) {
		const file = join(directory, "package.json");
		if (existsSync(file)) {
			const pkg = JSON.parse(readFileSync(file, "utf8"));
			if (pkg.name === "tracehub" && pkg.version) return pkg.version;
		}
		directory = dirname(directory);
	}
	throw new Error("Cannot determine the tracehub hook version.");
}
function hookRunner() {
	const cli = realpathSync(fileURLToPath(bundle() ? import.meta.url : new URL("../cli.js", import.meta.url)));
	if (cli.split(sep).includes("_npx")) return null;
	return {
		node: process.execPath,
		cli
	};
}
var sameRunner = (a, b) => a === b || !!a && !!b && a.node === b.node && a.cli === b.cli;
var quote$1 = (value) => `'${value.replaceAll("'", "'\\''")}'`;
var warning = (text) => `printf '%s\\n' ${quote$1(`tracehub: ${text}`)} >&2`;
function onFailure(hook, blocking, text) {
	if (!blocking || hook !== "pre-push") return warning(text);
	return `{ tracehub_status=$?; if [ "$tracehub_status" -eq 75 ]; then rm -f "$tracehub_input"; exit 1; fi; ${warning(text)}; }`;
}
function invocation(hook, version, runner, stdin, blocking) {
	const repair = "run \"tracehub setup\" to repair the hooks";
	if (!runner) return `tracehub_repo=$(pwd) && (cd "\${HOME:-/}" && TRACEHUB_REPO="$tracehub_repo" exec npx --yes --prefer-offline --registry=${NPM_REGISTRY} tracehub@${version} hook ${hook} "$@") ${stdin} || ${onFailure(hook, blocking, `the ${hook} hook could not run tracehub@${version}; ${repair}`)}`;
	return [
		`tracehub_node=${quote$1(runner.node)}`,
		`[ -x "$tracehub_node" ] || tracehub_node=node`,
		`if [ -f ${quote$1(runner.cli)} ]; then`,
		`  "$tracehub_node" ${quote$1(runner.cli)} hook ${hook} "$@" ${stdin} || ${onFailure(hook, blocking, `the ${hook} hook failed; ${repair}`)}`,
		`else`,
		`  ${warning(`${runner.cli} is missing; ${repair}`)}`,
		`fi`
	].join("\n");
}
function hookBlock(hook, version = hookVersion(), runner = hookRunner()) {
	if (!VERSION.test(version)) throw new Error("Invalid tracehub hook version.");
	return wrap$1(hook, (stdin) => invocation(hook, version, runner, stdin, true));
}
function nonBlockingHookBlock(hook, version, runner) {
	if (!VERSION.test(version)) throw new Error("Invalid tracehub hook version.");
	return wrap$1(hook, (stdin) => invocation(hook, version, runner, stdin, false));
}
function repoNpxHookBlock(hook, version) {
	return wrap$1(hook, (stdin) => `npx --yes --prefer-offline tracehub@${version} hook ${hook} "$@" ${stdin} || ${warning(`the ${hook} hook could not run tracehub@${version}; run "tracehub setup" to repair the hooks`)}`);
}
function wrap$1(hook, invoke) {
	return `${START}\n${hook === "pre-push" ? `if tracehub_input=$(mktemp); then\n  if cat > "$tracehub_input"; then\n${indent(invoke("< \"$tracehub_input\""), 4)}\n  else\n    printf '%s\\n' 'tracehub: unable to preserve push input; trace upload skipped' >&2\n  fi\n  exec < "$tracehub_input"\n  rm -f "$tracehub_input"\nelse\n  printf '%s\\n' 'tracehub: unable to preserve push input; trace upload skipped' >&2\nfi` : invoke("</dev/null")}\n${END}\n`;
}
var indent = (text, n) => text.split("\n").map((line) => " ".repeat(n) + line).join("\n");
function legacyHookBlock(hook, version) {
	const command = `npx --yes tracehub@${version} hook ${hook} "$@"`;
	return `${START}\n${hook === "pre-push" ? `if tracehub_input=$(mktemp); then\n  if cat > "$tracehub_input"; then\n    ${command} < "$tracehub_input" || true\n  else\n    printf '%s\\n' 'tracehub: unable to preserve push input; trace upload skipped' >&2\n  fi\n  exec < "$tracehub_input"\n  rm -f "$tracehub_input"\nelse\n  printf '%s\\n' 'tracehub: unable to preserve push input; trace upload skipped' >&2\nfi` : `${command} </dev/null || true`}\n${END}\n`;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/git/global-hooks.ts
var HOOKS$1 = [
	"applypatch-msg",
	"pre-applypatch",
	"post-applypatch",
	"pre-commit",
	"pre-merge-commit",
	"prepare-commit-msg",
	"commit-msg",
	"post-commit",
	"pre-rebase",
	"post-checkout",
	"post-merge",
	"pre-push",
	"pre-receive",
	"update",
	"proc-receive",
	"post-receive",
	"post-update",
	"reference-transaction",
	"push-to-checkout",
	"pre-auto-gc",
	"post-rewrite",
	"sendemail-validate",
	"fsmonitor-watchman",
	"p4-changelist",
	"p4-prepare-changelist",
	"p4-post-changelist",
	"p4-pre-submit",
	"post-index-change"
];
var MANIFEST = "tracehub.json";
var CONFIG_HOOKS = ["prepare-commit-msg", "pre-push"];
var isConfigHook = (hook) => CONFIG_HOOKS.includes(hook);
var configHookName = (hook) => `tracehub-${hook}`;
var configHookFile = (directory, hook) => join(directory, configHookName(hook));
var quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
var configHookCommand = (directory, hook) => {
	const file = quote(configHookFile(directory, hook));
	return `[ ! -x ${file} ] || exec ${file}`;
};
var canonical = (path) => existsSync(path) ? realpathSync(path) : join(canonical(dirname(path)), basename(path));
function checkIncludes(cwd, env) {
	const result = spawnSync("git", [
		"config",
		"--show-scope",
		"--get-regexp",
		"^include(if\\..*)?\\.path$"
	], {
		cwd,
		env,
		encoding: "utf8"
	});
	if (result.status !== 0 && result.status !== 1) throw new Error("Cannot inspect Git configuration includes.");
	if (result.stdout.split("\n").some((line) => /^(?:global|system)\t/.test(line))) throw new Error("Global or system Git configuration includes (include.path or includeIf) can change core.hooksPath, so tracehub cannot install global hooks safely; remove the includes or set up the hooks by hand.");
}
function globalPath(cwd, env, expand = false) {
	const result = spawnSync("git", [
		"config",
		"--global",
		...expand ? ["--path"] : [],
		"--get-all",
		"core.hooksPath"
	], {
		cwd,
		env,
		encoding: "utf8"
	});
	if (result.status === 1) return null;
	if (result.status !== 0) throw new Error(result.stderr.trim() || "Cannot read global Git hooks configuration.");
	const paths = result.stdout.replace(/\n$/, "").split("\n");
	if (paths.length !== 1) throw new Error("Multiple global core.hooksPath values require manual setup.");
	return paths[0];
}
function blocks(hook, manifest) {
	if (hook !== "prepare-commit-msg" && hook !== "pre-push") return [""];
	const version = manifest.cliVersion;
	if (manifest.runner === void 0) return [legacyHookBlock(hook, version)];
	if (manifest.runner === null) return [
		hookBlock(hook, version, null),
		nonBlockingHookBlock(hook, version, null),
		repoNpxHookBlock(hook, version)
	];
	return [hookBlock(hook, version, manifest.runner), nonBlockingHookBlock(hook, version, manifest.runner)];
}
function lookups(hook, manifest) {
	const recursive = `[ "$tracehub_hooks/${hook}" -ef "$0" ]`;
	if (manifest.delegate !== null) return [`tracehub_hooks=${quote(manifest.delegate)}\nif ${recursive}; then`];
	return [`tracehub_hooks=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) && tracehub_hooks="$tracehub_hooks/hooks"\nif [ -z "$tracehub_hooks" ]; then\n  :\nelif ${recursive}; then`, `tracehub_hooks="$(git rev-parse --path-format=absolute --git-common-dir)/hooks"\nif ${recursive}; then`];
}
var deferToConfigHook = (hook, block) => `if git hook list ${hook} 2>/dev/null | grep -qx '${configHookName(hook)}'; then\n  :\nelse\n${block}fi\n`;
function source(hook, manifest, block = blocks(hook, manifest)[0], lookup = lookups(hook, manifest)[0], deferring = true) {
	const fallback = hook === "push-to-checkout" ? "cd \"$GIT_WORK_TREE\" || exit 1\ngit update-index -q --ignore-submodules --refresh || exit 1\ngit diff-files --quiet --ignore-submodules -- || exit 1\ngit diff --cached --quiet --ignore-submodules -- || exit 1\nexec git read-tree -u -m \"$1\"\n" : hook === "fsmonitor-watchman" || hook === "proc-receive" ? "exit 1\n" : "";
	return `#!/bin/sh\n# tracehub global dispatcher\n${deferring && block && isConfigHook(hook) ? deferToConfigHook(hook, block) : block}${lookup}\n  printf '%s\\n' 'tracehub: recursive hook delegation skipped; review core.hooksPath' >&2\nelif [ -x "$tracehub_hooks/${hook}" ]; then\n  exec "$tracehub_hooks/${hook}" "$@"\nfi\n${fallback}`;
}
function configHookSource(hook, manifest) {
	return `#!/bin/sh\n# tracehub config hook\n${hookBlock(hook, manifest.cliVersion, manifest.runner ?? null)}`;
}
function configHookSet(directory, cwd, env) {
	const get = (key) => spawnSync("git", [
		"config",
		"--global",
		"--get-all",
		key
	], {
		cwd,
		env,
		encoding: "utf8"
	}).stdout;
	return CONFIG_HOOKS.every((hook) => get(`hook.${configHookName(hook)}.event`) === `${hook}\n` && get(`hook.${configHookName(hook)}.command`) === `${configHookCommand(directory, hook)}\n`);
}
function setConfigHooks(directory, cwd, env) {
	for (const hook of CONFIG_HOOKS) for (const [key, value] of [["event", hook], ["command", configHookCommand(directory, hook)]]) execFileSync("git", [
		"config",
		"--global",
		"--replace-all",
		`hook.${configHookName(hook)}.${key}`,
		value
	], {
		cwd,
		env,
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		]
	});
}
function writeConfigHooks(directory, manifest) {
	for (const hook of CONFIG_HOOKS) {
		const path = configHookFile(directory, hook);
		writeFileSync(path, configHookSource(hook, manifest), { mode: 493 });
		chmodSync(path, 493);
	}
}
function configHooksSupported(cwd, env = process.env) {
	const version = /git version (\d+)\.(\d+)/.exec(spawnSync("git", ["--version"], {
		cwd,
		env,
		encoding: "utf8"
	}).stdout ?? "");
	if (!version) return false;
	const [major, minor] = [Number(version[1]), Number(version[2])];
	return major > 2 || major === 2 && minor >= 54;
}
function inheritedSystemPath(cwd, env) {
	const result = spawnSync("git", [
		"config",
		"--show-scope",
		"--path",
		"--get-all",
		"core.hooksPath"
	], {
		cwd,
		env,
		encoding: "utf8"
	});
	if (result.status === 1) return null;
	if (result.status !== 0) throw new Error("Cannot read inherited Git hooks configuration.");
	return result.stdout.replace(/\n$/, "").split("\n").filter((line) => line.startsWith("system	")).at(-1)?.slice(7) ?? null;
}
function readManifest(directory) {
	if (existsSync(directory) && (!lstatSync(directory).isDirectory() || lstatSync(directory).isSymbolicLink())) throw new Error("Global hook directory must be a regular directory, not a symlink.");
	const path = join(directory, MANIFEST);
	if (!existsSync(path)) return void 0;
	if (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) throw new Error("Global hook manifest must be a regular file.");
	const value = JSON.parse(readFileSync(path, "utf8"));
	if (value.version !== 1 || typeof value.cliVersion !== "string" || !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(value.cliVersion) || !(value.previous === null || typeof value.previous === "string") || !(value.delegate === null || typeof value.delegate === "string") || !(value.runner === void 0 || value.runner === null || typeof value.runner?.node === "string" && typeof value.runner.cli === "string")) throw new Error("Invalid tracehub global hook manifest.");
	return value;
}
var executableFile = (path) => existsSync(path) && lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink() && (lstatSync(path).mode & 511) === 493;
function verifyFiles(directory, manifest) {
	for (const hook of HOOKS$1) {
		const path = join(directory, hook);
		if (!executableFile(path) || !blocks(hook, manifest).some((block) => lookups(hook, manifest).some((lookup) => [true, false].some((deferring) => readFileSync(path, "utf8") === source(hook, manifest, block, lookup, deferring))))) throw new Error(`Global dispatcher changed; preserve it and repair manually: ${path}`);
	}
	for (const hook of CONFIG_HOOKS) {
		const path = configHookFile(directory, hook);
		if (existsSync(path) && (!executableFile(path) || manifest.runner === void 0 || readFileSync(path, "utf8") !== configHookSource(hook, manifest))) throw new Error(`Global dispatcher changed; preserve it and repair manually: ${path}`);
	}
}
function globalHooksVersion(directory) {
	return readManifest(directory)?.cliVersion;
}
function hasGlobalHooks(directory, cwd) {
	const manifest = readManifest(directory);
	if (!manifest || globalPath(cwd, process.env) !== directory) return void 0;
	verifyFiles(directory, manifest);
	return manifest;
}
function planGlobalHooks(directory, cwd, env = process.env) {
	directory = resolve(directory);
	checkIncludes(cwd, env);
	const previous = globalPath(cwd, env);
	const manifest = readManifest(directory);
	if (manifest) {
		if (previous !== directory) throw new Error("Global hook configuration changed; remove or review the previous tracehub setup first.");
		verifyFiles(directory, manifest);
		return {
			directory,
			manifest,
			existing: true
		};
	}
	if (previous === directory) throw new Error("Global tracehub hooks have no recovery manifest; repair manually.");
	if (existsSync(directory) && (!lstatSync(directory).isDirectory() || lstatSync(directory).isSymbolicLink() || readdirSync(directory).length)) throw new Error(`Global hook directory must be empty and not a symlink: ${directory}`);
	const next = {
		version: 1,
		previous,
		delegate: globalPath(cwd, env, true) ?? inheritedSystemPath(cwd, env),
		cliVersion: hookVersion()
	};
	if (next.delegate !== null && canonical(resolve(cwd, next.delegate)) === canonical(directory)) throw new Error("Previous Git hook directory resolves to the tracehub dispatcher; choose a different directory.");
	if (globalPath(cwd, env) !== previous) throw new Error("Global Git hooks configuration changed during setup.");
	return {
		directory,
		manifest: next,
		existing: false
	};
}
function installGlobalHooks(directory, cwd, env = process.env, runner = hookRunner()) {
	const plan = planGlobalHooks(directory, cwd, env);
	directory = plan.directory;
	const next = {
		...plan.manifest,
		runner
	};
	if (plan.existing) {
		const current = plan.manifest;
		next.cliVersion = hookVersion();
		if (current.runner !== void 0 && sameRunner(current.runner, runner) && HOOKS$1.every((hook) => readFileSync(join(directory, hook), "utf8") === source(hook, next)) && CONFIG_HOOKS.every((hook) => existsSync(configHookFile(directory, hook)) && readFileSync(configHookFile(directory, hook), "utf8") === configHookSource(hook, next)) && configHookSet(directory, cwd, env)) return "unchanged";
		for (const hook of HOOKS$1) writeFileSync(join(directory, hook), source(hook, next));
		writeConfigHooks(directory, next);
		writeFileSync(join(directory, MANIFEST), JSON.stringify(next));
		setConfigHooks(directory, cwd, env);
		return "updated";
	}
	mkdirSync(directory, { recursive: true });
	for (const hook of HOOKS$1) {
		const path = join(directory, hook);
		writeFileSync(path, source(hook, next), {
			flag: "wx",
			mode: 493
		});
		chmodSync(path, 493);
	}
	writeFileSync(join(directory, MANIFEST), JSON.stringify(next), {
		flag: "wx",
		mode: 384
	});
	if (globalPath(cwd, env) !== next.previous) throw new Error("Global Git hooks configuration changed during setup; no Git configuration was changed.");
	execFileSync("git", [
		"config",
		"--global",
		"core.hooksPath",
		directory
	], {
		cwd,
		env,
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		]
	});
	writeConfigHooks(directory, next);
	setConfigHooks(directory, cwd, env);
	return "installed";
}
function removeGlobalHooks(directory, cwd, env = process.env) {
	directory = resolve(directory);
	const manifest = readManifest(directory);
	if (!manifest) throw new Error("No tracehub global hook installation found.");
	if (globalPath(cwd, env) !== directory) throw new Error("Global hook configuration changed; it will not be overwritten.");
	verifyFiles(directory, manifest);
	execFileSync("git", [
		"config",
		"--global",
		...manifest.previous === null ? ["--unset-all", "core.hooksPath"] : ["core.hooksPath", manifest.previous]
	], {
		cwd,
		env,
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		]
	});
	for (const hook of CONFIG_HOOKS) {
		spawnSync("git", [
			"config",
			"--global",
			"--remove-section",
			`hook.${configHookName(hook)}`
		], {
			cwd,
			env,
			stdio: "ignore"
		});
		if (existsSync(configHookFile(directory, hook))) unlinkSync(configHookFile(directory, hook));
	}
	for (const hook of HOOKS$1) unlinkSync(join(directory, hook));
	unlinkSync(join(directory, MANIFEST));
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/usage.ts
var COMMANDS = [
	{
		name: "setup",
		usage: "setup [--host <url>]",
		summary: "sign in, choose where sessions upload, and install Git hooks and an agent skill",
		about: "Each step is saved as you go, so stopping with Ctrl-C keeps the steps already done. --host names where sessions upload instead of asking: a TraceHub file's address in appOS, as the TraceHub app's page shows it. Needs an interactive terminal.",
		steps: [
			["Account", "keep the GitHub account you're signed in with, or sign in with another one in the browser"],
			["Permission rules", "allow or revoke uploads for a GitHub organization (owner) or repository (owner/repo); only allowed repositories get traces. The rules are registered with TraceHub for its roster; offline, on the next push or setup"],
			["Git hooks", "install, keep or remove the global Git hooks that attach sessions on commit and upload them on push"],
			["Agent skill", "optionally install, keep or remove the tracehub skill for Claude Code and Codex; it teaches agents when and how to use the CLI and updates with tracehub"]
		],
		examples: ["tracehub setup", "tracehub setup --host https://app-os.assistant-ui.workers.dev/you/TraceHub"]
	},
	{
		name: "uninstall",
		usage: "uninstall",
		summary: "remove the Git hooks, agent skills, permission rules and sign-in",
		about: "Lists what it removes and asks first. Restores the global Git hooks setting from before setup, then asks whether to delete the deny list and this repository's local trace state too. Needs an interactive terminal.",
		examples: ["tracehub uninstall"]
	},
	{
		name: "upgrade",
		usage: "upgrade [--auto=on|off]",
		summary: "update tracehub or change automatic updates",
		about: "Installs the latest stable release and moves the global Git hooks to the managed copy without prompting. Automatic updates check once a day for releases public for at least a day. A deprecated current version moves to the highest stable, nondeprecated release, even when lower; automatic recovery keeps the age requirement. --auto=off or --auto=on only changes that preference. A tracehub downloaded from the TraceHub app downloads itself again from there instead, and has no automatic updates.",
		examples: [
			"tracehub upgrade",
			"tracehub upgrade --auto=off",
			"tracehub upgrade --auto=on"
		]
	},
	{
		name: "providers",
		usage: "providers add|list|remove",
		summary: "register the local commands that print context conversations",
		about: "add <name> [--timeout <ms>] -- <command…> registers a provider: a command, run without a shell, with every {id} replaced by a conversation's id, that prints its messages as a JSON list of {id?, author, text, at, source: {kind, url?, label?}}. Context reaches TraceHub only through \"tracehub context add\"; the provider runs for that command, only for allowed repositories. list prints them; remove <name> removes one. Kept in ~/.config/tracehub/providers.json.",
		examples: [
			"tracehub providers add nomos -- nomos thread export {id} --format tracehub",
			"tracehub providers list",
			"tracehub providers remove nomos"
		]
	},
	{
		name: "context",
		usage: "context add|remove --pr <n> (<provider>:<id>… | --from <file>)",
		summary: "attach or detach the context of a pull request",
		about: "Fetches each conversation from its provider, or reads messages in a provider's format from --from <file> or \"-\" (stdin), redacts them like a trace, and attaches them to the pull request of this clone's repository; running it again replaces messages by id. --dry-run prints what would be attached and sends nothing. Needs a sign-in and a permission rule, as traces do. remove --pr <number> <provider>:<id>… detaches conversations, whoever attached them (a pasted one is manual:<id>, as the pull request's .json shows), and renders the page again; it needs a sign-in with push access to the repository, as add does, but no permission rule.",
		examples: [
			"tracehub context add --pr 12 nomos:t_16da1c327635",
			"tracehub context add --pr 12 --from messages.json",
			"tracehub context remove --pr 12 manual:5f2de08703b94d2b"
		]
	},
	{
		name: "backfill",
		usage: "backfill [--pr <n> | <commit>…] [--add] [--dry-run]",
		summary: "find and upload the agent sessions behind commits made before tracing",
		about: "For each commit of your pull request (or each commit named) that has no trace on TraceHub, merges aside, scores the Claude Code, Codex and OpenCode sessions on this machine by what they left: git commit output naming the commit, a git commit call with its subject, a cwd or edit in a checkout of the repository, the pull request's URL, its branch, edits of the commit's files and of the lines it adds, all before the commit's time. It prints the evidence per commit and uploads, through the normal upload path (redacted, cut at the commit), each session of high confidence that is tied to this repository, links its trace to the commit and asks TraceHub to check the pull request again. Without --pr or commits, it retries the commits whose upload a hook could not finish, from their recorded markers. --session <agent:id>[,…] only considers those sessions and also uploads them at medium confidence. --add also adds, to commits TraceHub already has a trace of, the sessions of high confidence that edited their files in a checkout of the repository (as the pre-push hook does). --dry-run prints the matches and each upload's scrub report, and uploads nothing. Run it in a clone of the repository, on the machine where the agent ran. It needs a sign-in, a permission rule for the repository and, with --pr, a pull request you opened. --repo <owner/repo> confirms the clone.",
		examples: [
			"tracehub backfill --pr 386 --dry-run",
			"tracehub backfill --pr 386",
			"tracehub backfill --pr 386 --add --dry-run",
			"tracehub backfill --pr 386 --session claude:agent-a27592ec8a99c1afd",
			"tracehub backfill 1a2b3c4d"
		]
	},
	{
		name: "preview",
		usage: "preview",
		summary: "print pending traces before they upload",
		about: "Discovers every session the next push of the current branch would upload, including edit-linked sessions and pending traces in its history, with the same redaction and commit boundaries as the hook, and a scrub report per session: findings by type and the turns kept. Uses the upstream, or all remote refs when there is none. Reads only local files, needs no sign-in and writes no markers or state.",
		examples: ["tracehub preview"]
	},
	{
		name: "retract",
		usage: "retract <commit>…",
		summary: "withdraw your uploaded sessions behind commits",
		about: "Retracts only the sessions you uploaded of every trace linked to each commit: those its Assisted-by trailers in this clone name and those its TraceHub page lists, as tracehub show does, backfilled links included. Needs the uploader’s sign-in, no permission rule or interactive terminal. Prints a count per commit and exits 1 if a commit has no linked trace, none holds a session of yours, TraceHub won't show you its page, or a request fails.",
		examples: ["tracehub retract HEAD", "tracehub retract 1a2b3c4d 5e6f7a8b"]
	},
	{
		name: "show",
		usage: "show (<commit> | <path>:<line> | --pr <n> | <url>) [--json]",
		summary: "print the conversations behind a commit, a pull request or a trace",
		about: "A commit reads the conversations behind that revision in this clone; --pr <n> reads those behind a pull request of this clone's repository. <path>:<line> finds the prompt that wrote a committed line in this clone, or shows the commit's conversations when the line is unattributed. A TraceHub page URL reads a trace, commit or pull request, even outside a clone. Needs a sign-in and shows only what the web page would show you. --json prints the page's document as served, with the commit, historical path, line and matches for a line lookup.",
		examples: [
			"tracehub show HEAD",
			"tracehub show src/cli/commands/show.ts:42",
			"tracehub show --pr 52",
			"tracehub show https://tracehub.aui.dev/t/assistant-ui/tracehub/0123456789abcdef",
			"tracehub show HEAD --json"
		]
	}
];
var ENV = [
	{
		name: ENV_SESSION_ID,
		value: "<claude|codex|opencode>:<id>",
		description: "attach this session to the commit"
	},
	{
		name: ENV_CLAUDE_CONFIG_DIR,
		value: "<dir>",
		description: "read Claude Code's sessions from <dir>/projects, not ~/.claude"
	},
	{
		name: ENV_CODEX_HOME,
		value: "<dir>",
		description: "read Codex's sessions from <dir>/sessions, not ~/.codex"
	},
	{
		name: ENV_DISABLE,
		value: "0",
		description: "skip the hooks for one command"
	},
	{
		name: ENV_TRACEHUB,
		value: "<url>",
		description: "use another Tracehub server"
	},
	{
		name: "TRACEHUB_GITHUB_CLIENT_ID",
		value: "<id>",
		description: "use another GitHub App client ID for sign-in"
	}
];
var WIDTH = 80;
/** `text` wrapped to WIDTH, every line after the first indented by `indent` spaces. */
function wrap(text, indent) {
	const lines = [];
	let line = "";
	for (const word of text.split(" ")) if (line && indent + line.length + 1 + word.length > WIDTH) {
		lines.push(line);
		line = word;
	} else line = line ? `${line} ${word}` : word;
	lines.push(line);
	return lines.map((l, i) => i ? " ".repeat(indent) + l : l);
}
/** Rows of a left column and a wrapped right one. */
function table(entries) {
	const column = Math.max(...entries.map(([left]) => left.length)) + 4;
	return entries.flatMap(([left, right]) => {
		const lines = wrap(right, column);
		lines[0] = `  ${left}`.padEnd(column) + lines[0];
		return lines;
	});
}
var capital = (text) => text[0].toUpperCase() + text.slice(1);
/** Bold headings where `styled` and the terminal allow it. */
function heading(text, styled) {
	return styled ? styleText("bold", text) : text;
}
/** `tracehub --help`. Plain text unless `styled`, which the CLI asks for. */
function usage(styled = false) {
	return [
		"tracehub: attach coding-agent sessions to your commits and pull requests",
		"",
		heading("Usage", styled),
		"  tracehub <command>",
		"",
		heading("Commands", styled),
		...table(COMMANDS.map((c) => [c.usage, capital(c.summary)])),
		"",
		heading("Environment", styled),
		...table(ENV.map((e) => [`${e.name}=${e.value}`, capital(e.description)])),
		"",
		"Run \"tracehub <command> --help\" for more.",
		""
	].join("\n");
}
/** `tracehub <command> --help`. */
function commandUsage(name) {
	const command = COMMANDS.find((c) => c.name === name);
	return [
		`Usage: tracehub ${command.usage}`,
		"",
		...wrap(`${capital(command.summary)}.`, 0),
		...command.steps ? ["", ...table(command.steps.map(([step, text], i) => [`${i + 1}. ${step}`, capital(text)]))] : [],
		...command.about ? ["", ...wrap(command.about, 0)] : [],
		...command.examples ? [
			"",
			"Example",
			...command.examples.map((e) => `  ${e}`)
		] : []
	].join("\n");
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/local/agentSkill.ts
var MARKER = "---\n# Written by tracehub. Managed by tracehub setup and upgrades.\n";
function agentSkill() {
	return [
		`${MARKER}name: tracehub`,
		"description: Use the tracehub CLI when asking why a line or commit was written, following an Assisted-by trailer or tracehub.aui.dev link, fixing a failing TraceHub traces check or a push stopped for missing traces, uploading traces for older commits, attaching pull request context, seeing what a push will upload, or withdrawing an uploaded trace.",
		"---",
		"",
		"# Tracehub",
		"",
		"Run commands as `npx --yes tracehub <command>` when tracehub is not on PATH.",
		"",
		"- To learn why a line or commit was written, or follow an Assisted-by trailer or tracehub.aui.dev link, use `tracehub show <path>:<line>`, `tracehub show <commit>` or `tracehub show <url>`.",
		"- For a failing TraceHub traces check, a push stopped for missing traces, or older commits, run `tracehub backfill --pr <n>` or `tracehub backfill <commit>` in the repository clone on the machine where the agent ran. Add `--session <agent>:<id>` when the person knows the session. For an already uploaded empty trace, use `--add` to find other recorded sessions with messages.",
		"- To attach pull request context, use `tracehub context add --pr <n> <provider>:<id>`; register its export command with `tracehub providers add`. Provider context can pass the traces check; pasted context from `--from` cannot pass it alone.",
		"- To see what a push will upload, use `tracehub preview`.",
		"- To withdraw an uploaded trace, use `tracehub retract <commit>`.",
		"",
		"`tracehub setup` and `tracehub uninstall` need the person at an interactive terminal. An agent must not run them. If sign-in or permission rules are missing, ask the person to run setup.",
		"",
		...COMMANDS.flatMap((entry) => {
			const command = entry;
			const examples = (command.examples ?? []).filter((example) => example !== `tracehub ${command.usage}`);
			return [
				`## ${command.name}`,
				"",
				"```sh",
				`tracehub ${command.usage}`,
				"```",
				"",
				command.summary,
				"",
				...command.about ? [command.about, ""] : [],
				...command.steps ? [...command.steps.map(([name, about]) => `- ${name}: ${about}`), ""] : [],
				...examples.length ? [
					"```sh",
					...examples,
					"```",
					""
				] : []
			];
		}),
		"## Environment",
		"",
		...ENV.map((env) => `- \`${env.name}=${env.value}\`: ${env.description}`),
		""
	].join("\n");
}
function skillState(file) {
	const stat = lstatSync(file, { throwIfNoEntry: false });
	if (!stat) return "available";
	return stat.isFile() && readFileSync(file, "utf8").startsWith(MARKER) ? "installed" : "foreign";
}
function agentSkills() {
	return [{
		agent: "Claude Code",
		directory: dirname(claudeProjectsDir())
	}, {
		agent: "Codex",
		directory: dirname(codexSessionsDir())
	}].filter(({ directory }) => statSync(directory, { throwIfNoEntry: false })?.isDirectory()).map(({ agent, directory }) => {
		const file = join(directory, "skills", "tracehub", "SKILL.md");
		return {
			agent,
			file,
			state: skillState(file)
		};
	});
}
function writeAgentSkill(file) {
	if (skillState(file) === "foreign") throw new Error(`Refusing to overwrite a skill not written by tracehub: ${file}`);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, agentSkill());
}
function removeAgentSkill(file) {
	const state = skillState(file);
	if (state === "foreign") throw new Error(`Refusing to remove a skill not written by tracehub: ${file}`);
	if (state === "available") return;
	rmSync(file);
	try {
		rmdirSync(dirname(file));
	} catch {}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/update/registry.ts
var DAY_MS = 864e5;
var STABLE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function npmRegistry() {
	return process.env["TRACEHUB_TEST"] !== void 0 && process.env["TRACEHUB_TEST_NPM_REGISTRY"] || "https://registry.npmjs.org";
}
function compareVersions(a, b) {
	const left = a.split("-")[0].split(".").map(BigInt);
	const right = b.split("-")[0].split(".").map(BigInt);
	for (let i = 0; i < 3; i++) {
		if (left[i] > right[i]) return 1;
		if (left[i] < right[i]) return -1;
	}
	return Number(!a.includes("-")) - Number(!b.includes("-"));
}
function chooseVersion(packument, running, before) {
	return Object.entries(packument.versions).filter(([version, metadata]) => STABLE_VERSION.test(version) && metadata.deprecated === void 0 && (packument.versions[running]?.deprecated !== void 0 || compareVersions(version, running) > 0) && (before === void 0 || Date.parse(packument.time?.[version] ?? "") <= before)).map(([version]) => version).sort(compareVersions).at(-1);
}
async function latestVersion(running, before) {
	const response = await fetch(`${npmRegistry()}/tracehub`, {
		headers: { Accept: "application/json" },
		signal: AbortSignal.timeout(3e4)
	});
	if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}.`);
	const packument = await response.json();
	return {
		version: chooseVersion(packument, running, before),
		deprecated: packument.versions[running]?.deprecated !== void 0
	};
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/update/state.ts
function readUpdateState() {
	const value = readJsonObject(join(configDir(), "update.json"));
	const notice = value["notice"];
	return {
		...value["auto"] === false ? { auto: false } : {},
		...typeof value["checkedAt"] === "number" ? { checkedAt: value["checkedAt"] } : {},
		...notice && typeof notice.from === "string" && typeof notice.to === "string" ? { notice: {
			from: notice.from,
			to: notice.to,
			...notice.deprecated === true ? { deprecated: true } : {}
		} } : {}
	};
}
function writeUpdateState(state) {
	mkdirSync(configDir(), { recursive: true });
	const temporary = join(configDir(), `update.${randomUUID()}.json`);
	try {
		writeFileSync(temporary, JSON.stringify(state), { mode: 384 });
		renameSync(temporary, join(configDir(), "update.json"));
	} finally {
		rmSync(temporary, { force: true });
	}
}
async function withUpdateLock(run) {
	mkdirSync(configDir(), { recursive: true });
	const lock = join(configDir(), "update.lock");
	try {
		if (Date.now() - statSync(lock).mtimeMs > 6e5) rmSync(lock);
	} catch {}
	try {
		closeSync(openSync(lock, "wx", 384));
	} catch (err) {
		if (err.code === "EEXIST") throw new Error("Another tracehub update is in progress; try again shortly.");
		throw err;
	}
	try {
		return await run();
	} finally {
		rmSync(lock, { force: true });
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/update/managed.ts
var execute$1 = promisify(execFile);
var packageCli = (directory) => join(directory, "node_modules", "tracehub", "dist", "cli.js");
function managedRunner() {
	return {
		node: process.execPath,
		cli: packageCli(join(configDir(), "current"))
	};
}
function isManaged(cli = process.argv[1]) {
	try {
		const path = relative(realpathSync(join(configDir(), "versions")), realpathSync(cli));
		return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
	} catch {
		return false;
	}
}
function currentVersion() {
	try {
		const pkg = JSON.parse(readFileSync(join(configDir(), "current", "node_modules", "tracehub", "package.json"), "utf8"));
		return STABLE_VERSION.test(pkg.version) ? pkg.version : void 0;
	} catch {
		return;
	}
}
async function installVersion(version, before) {
	if (!STABLE_VERSION.test(version)) throw new Error("Invalid tracehub version.");
	const versions = join(configDir(), "versions");
	const destination = join(versions, version);
	if (existsSync(destination)) return;
	mkdirSync(versions, { recursive: true });
	const temporary = mkdtempSync(join(versions, ".install-"));
	try {
		const args = [
			"install",
			"--prefix",
			temporary,
			`tracehub@${version}`,
			"--no-save",
			"--no-package-lock",
			"--ignore-scripts",
			"--no-audit",
			"--no-fund",
			`--registry=${npmRegistry()}`,
			...before === void 0 ? [] : [`--before=${new Date(before).toISOString()}`]
		];
		const windows = process.platform === "win32";
		await execute$1(windows ? "npm.cmd" : "npm", windows ? args.map((arg) => `"${arg}"`) : args, {
			cwd: home(),
			timeout: 3e5,
			shell: windows
		});
		if (JSON.parse(readFileSync(join(temporary, "node_modules", "tracehub", "package.json"), "utf8")).version !== version) throw new Error(`Installed tracehub did not report version ${version}.`);
		await execute$1(process.execPath, [packageCli(temporary), "--help"], {
			cwd: home(),
			timeout: 3e4
		});
		renameSync(temporary, destination);
	} finally {
		rmSync(temporary, {
			recursive: true,
			force: true
		});
	}
}
async function switchVersion(version, cwd) {
	const current = join(configDir(), "current");
	const versions = realpathSync(join(configDir(), "versions"));
	const destination = join(versions, version);
	const previous = existsSync(current) ? realpathSync(current) : void 0;
	if (previous === realpathSync(destination)) return;
	const temporary = join(configDir(), `current.${randomUUID()}`);
	try {
		symlinkSync(destination, temporary, process.platform === "win32" ? "junction" : "dir");
		renameSync(temporary, current);
	} finally {
		rmSync(temporary, { force: true });
	}
	try {
		await execute$1(process.execPath, [
			managedRunner().cli,
			"hook",
			"refresh"
		], {
			cwd,
			timeout: 3e4
		});
	} catch {}
	for (const name of readdirSync(versions)) {
		const directory = join(versions, name);
		if (STABLE_VERSION.test(name) && name !== version && directory !== previous) rmSync(directory, {
			recursive: true,
			force: true
		});
	}
}
async function setupRunner(cwd) {
	const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
	if (!bundle() && cli.split(sep).includes("node_modules")) try {
		return await withUpdateLock(async () => {
			const version = hookVersion();
			const current = currentVersion();
			if (!current || compareVersions(version, current) > 0) {
				await installVersion(version);
				await switchVersion(version, cwd);
			}
			return managedRunner();
		});
	} catch {}
	return hookRunner();
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/update/background.ts
function showUpdateNotice(cwd) {
	try {
		if (hooksDisabled() || consentFor(cwd) !== true) return;
		const state = readUpdateState();
		if (!state.notice) return;
		const { from, to, deprecated } = state.notice;
		delete state.notice;
		writeUpdateState(state);
		warn(deprecated ? `Moved tracehub ${from} → ${to} (${from} is deprecated)` : `updated to ${to} (from ${from})`);
	} catch {}
}
function checkForUpdate(cwd) {
	try {
		if (hooksDisabled() || !isManaged()) return;
		const state = readUpdateState();
		const now = Date.now();
		if (state.auto === false || state.checkedAt !== void 0 && now - state.checkedAt < 864e5) return;
		writeUpdateState({
			...state,
			checkedAt: now
		});
		const child = spawn(process.execPath, [
			process.argv[1],
			"hook",
			"update"
		], {
			cwd,
			detached: true,
			stdio: "ignore"
		});
		child.on("error", () => {});
		child.unref();
	} catch {}
}
async function updateInBackground(cwd) {
	try {
		if (!isManaged() || readUpdateState().auto === false) return;
		await withUpdateLock(async () => {
			const running = hookVersion();
			const current = currentVersion();
			const from = current && compareVersions(current, running) > 0 ? current : running;
			const before = Date.now() - DAY_MS;
			const { version: to, deprecated } = await latestVersion(from, before);
			if (!to) return;
			await installVersion(to, before);
			await switchVersion(to, cwd);
			writeUpdateState({
				...readUpdateState(),
				notice: {
					from,
					to,
					...deprecated ? { deprecated: true } : {}
				}
			});
		});
	} catch {}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/push.ts
var LINK_BUDGET_MS = 1e3;
function linkEditSessions(cwd, target, traces, known) {
	if (!traces.size) return [];
	try {
		const added = editSessionMarkers(cwd, target, traces, Date.now() + LINK_BUDGET_MS, known);
		if (!added) {
			warn(`stopped looking for other sessions that edited the pushed commits after ${LINK_BUDGET_MS / 1e3} s; "tracehub backfill --add <commit>" looks longer`);
			return [];
		}
		if (added.length) warn(`linked ${new Set(added.map((m) => m.session)).size} more session(s) that edited ${commitCount(added)} pushed commit(s)`);
		return added;
	} catch (err) {
		warn(`other sessions that edited the pushed commits not linked: ${firstLine(err)}`);
		return [];
	}
}
function pushMarkers(cwd, input, commits, all) {
	const earlier = tracesInPushedHistory(cwd, input, [...new Set(pendingMarkers(all).map((m) => m.traceId))].filter((id) => !commits.has(id)));
	return all.flatMap((marker) => {
		const commit = commits.get(marker.traceId) ?? earlier.get(marker.traceId);
		return commit ? [{
			...marker,
			commit
		}] : [];
	});
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/hook.ts
function hookPrepareCommitMsg(args, cwd) {
	const [messageFile, source] = [args.positional[2], args.positional[3]];
	if (!messageFile || shouldSkipCommit(source, process.env)) return;
	const root = repoRoot(cwd);
	if (!root) return;
	const target = uploadTargetFor(cwd);
	if (!target) {
		if (process.env["TRACEHUB_ID"]?.trim()) warn(`${ENV_SESSION_ID} is set, but origin is not one GitHub repository owned by ${UPLOAD_OWNER}; no trace attached to this commit`);
		return;
	}
	const consent = consentFor(cwd);
	if (consent === false) return;
	const { sessions } = resolveSessions(cwd, root);
	if (!sessions.length) return;
	if (consent === void 0) {
		warn(`${sessions.length} agent session(s) could have been attached to this commit; run "tracehub setup" to allow uploads for this repository or its organization`);
		return;
	}
	const kept = traceIds(readFileSync(messageFile, "utf8")).at(-1);
	const id = kept ?? newTraceId();
	const low = lowDisk(root);
	if (low) warn(`WARNING: ${low}; this commit's agent sessions may not be recorded. Free some space, then run "tracehub backfill HEAD" if the push says the commit has no trace`);
	let missing;
	try {
		missing = recordMarkers(stateDir(cwd), id, sessions);
	} catch (err) {
		warn(`WARNING: this commit's agent sessions were not recorded: ${describeFailure(firstLine(err))}. The commit goes on without a trace; then run "tracehub backfill HEAD"`);
		return;
	}
	for (const ref of missing) warn(`session ${formatSessionRef(ref)} not found on this machine; no marker recorded`);
	if (kept) return;
	if (missing.length < sessions.length) git(interpretTrailersArgs(target, id, messageFile, webUrl()), { cwd });
	else warn("no trace attached to this commit");
}
async function retryFailed(cwd) {
	if (hooksDisabled() || !repoRoot(cwd) || consentFor(cwd) !== true) return;
	const dir = stateDir(cwd);
	const ids = readRetry(dir);
	const url = originUrl(cwd);
	if (!ids.length || !url || !usableAuth()) return;
	const shas = short(ids.flatMap((id) => commitOfTrace(cwd, id) ?? []));
	const log = join(dir, UPLOAD_LOG);
	try {
		if (Date.now() - statSync(log).mtimeMs < 6e4) return;
	} catch {}
	const error = await startBackground(cwd, dir, [
		"hook",
		"upload",
		url,
		...ids
	]);
	warn(error ? `WARNING: could not retry the upload of ${shas}: ${error}; run "tracehub backfill ${shas}"` : `retrying the upload of ${shas} in the background (log: ${log})`);
}
var short = (shas) => shas.map((s) => s.slice(0, 7)).join(" ");
var ENV_ALLOW_MISSING = "TRACEHUB_ALLOW_MISSING";
function gateOff() {
	const ci = process.env["CI"];
	return process.env[ENV_ALLOW_MISSING] === "1" || !!(ci && ci !== "0" && ci !== "false");
}
async function hookPrePush(args, cwd) {
	try {
		return await checkPush(args, cwd);
	} catch (err) {
		const reason = describeFailure(firstLine(err));
		let covered = false;
		try {
			covered = !hooksDisabled() && consentFor(cwd) === true;
		} catch {}
		if (!covered || gateOff()) {
			warn(`WARNING: traces were not uploaded: ${reason}`);
			return 0;
		}
		const low = lowDisk(cwd);
		warn(`ERROR: push stopped. tracehub could not upload this push's traces: ${reason}${low && !reason.startsWith("low disk") ? ` (${low})` : ""}`);
		warn(`Fix the cause and push again. To override, set ${ENV_ALLOW_MISSING}=1 (${ENV_ALLOW_MISSING}=1 git push); CI skips this check.`);
		return 75;
	}
}
async function checkPush(args, cwd) {
	const outcome = await uploadPushed(args, cwd);
	if (!outcome || gateOff()) return 0;
	const markers = readMarkers(stateDir(cwd));
	const missing = outcome.commits.filter((commit) => {
		if (commit.merge) return false;
		const own = markers.filter((m) => commit.traceIds.includes(m.traceId) || m.commit === commit.sha);
		if (!own.length) return !commit.traceIds.length;
		return !own.some((m) => m.uploaded || m.retracted) && !(outcome.background && pendingMarkers(own).length);
	});
	if (!missing.length) return 0;
	const low = lowDisk(cwd);
	warn(`ERROR: push stopped. I was unable to find any traces for ${missing.length} pushed commit(s) of ${outcome.repo}, which your TraceHub rules cover:`);
	for (const { sha, subject, traceIds } of missing) {
		const own = markers.filter((m) => traceIds.includes(m.traceId) || m.commit === sha);
		warn(`  ${sha.slice(0, 7)} ${subject}: ${own.length && own.every((m) => m.omitted) ? "its attached session shared nothing of the commit" : traceIds.length ? `upload failed: ${describeFailure(outcome.error ?? "unknown")}` : low ? `no trace was recorded when it was committed; ${low} may have kept its marker from being written` : "no agent session was found when it was committed"}`);
	}
	warn(`Fix: run "tracehub backfill ${short(missing.map((c) => c.sha))}" (or "tracehub backfill --pr <n>") where the agent ran, then push again. To override, set ${ENV_ALLOW_MISSING}=1 (${ENV_ALLOW_MISSING}=1 git push); CI skips this check.`);
	return 75;
}
async function uploadPushed(args, cwd) {
	if (hooksDisabled() || consentFor(cwd) !== true) return;
	const pushedUrl = args.positional[3];
	if (!pushedUrl) {
		warn("pre-push requires Git's destination arguments; forward \"$@\" from the hook; nothing was uploaded");
		return;
	}
	const push = pushTargetFor(cwd, {
		remote: args.positional[2],
		url: pushedUrl
	});
	if (!push) {
		warn(UPLOAD_POLICY_ERROR);
		return;
	}
	const dir = stateDir(cwd);
	const input = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
	if (!input.trim()) {
		if (pendingMarkers(readMarkers(dir)).length) warn("pre-push received no pushed refs; traces stay pending until the next push");
		return;
	}
	const pushed = pushedCommits(cwd, args.positional[2], input);
	const result = {
		repo: `${push.target.owner}/${push.target.repo}`,
		commits: pushed
	};
	const commits = pushedTraces(cwd, args.positional[2], input);
	appendMarkers(dir, linkEditSessions(cwd, push.target, commits));
	const markers = pushMarkers(cwd, input, commits, readMarkers(dir));
	if (!markers.length) return result;
	const pending = pendingMarkers(markers);
	if (pending.length) warn(`uploading traces for ${commitCount(pending)} pushed commit(s) from ${new Set(markers.map((marker) => marker.session)).size} session(s)`);
	const stay = `the markers of ${commitCount(pending)} commit(s) stay pending`;
	const stored = usableAuth();
	if (!stored) {
		if (pending.length) warn(`not signed in; ${stay} until a push after "tracehub setup"`);
		return {
			...result,
			error: "not signed in; run \"tracehub setup\""
		};
	}
	return {
		...result,
		...await uploadPush(cwd, dir, push, markers, stored, pushBudgetMs(), pushedUrl)
	};
}
var UPLOAD_LOG = "upload.log";
async function startBackground(cwd, dir, args) {
	const low = lowDisk(dir);
	if (low) return `${low}; the upload log could not be written`;
	try {
		const fd = openSync(join(dir, UPLOAD_LOG), "w");
		try {
			const child = spawn(process.execPath, [process.argv[1], ...args], {
				cwd,
				detached: true,
				stdio: [
					"ignore",
					fd,
					fd
				]
			});
			await new Promise((resolve, reject) => child.once("spawn", resolve).once("error", reject));
			child.unref();
		} finally {
			closeSync(fd);
		}
	} catch (err) {
		return describeFailure(firstLine(err));
	}
}
function notUploaded(dir, markers, error) {
	const shas = [...new Set(markers.flatMap((m) => m.commit ?? []))];
	if (!shas.length) return;
	let saved = "";
	try {
		updateRetry(dir, markers.map((m) => m.traceId));
	} catch (err) {
		saved = ` (the retry list could not be saved: ${describeFailure(firstLine(err))})`;
	}
	warn(`WARNING: no trace uploaded for ${short(shas)}: ${describeFailure(error)}. Retried on your next commit or push${saved}; or run "tracehub backfill ${short(shas)}"`);
}
async function hookUpload(args, cwd) {
	if (hooksDisabled() || consentFor(cwd) !== true) return 0;
	const [pushedUrl, ...ids] = args.positional.slice(2);
	if (!pushedUrl || !ids.length) return 0;
	const push = pushTargetFor(cwd, { url: pushedUrl });
	if (!push) {
		warn(UPLOAD_POLICY_ERROR);
		return 1;
	}
	const dir = stateDir(cwd);
	const markers = readMarkers(dir).filter((marker) => ids.includes(marker.traceId)).map((m) => {
		const commit = m.commit ?? commitOfTrace(cwd, m.traceId);
		return commit ? {
			...m,
			commit
		} : m;
	});
	if (!pendingMarkers(markers).length) return 0;
	const stored = usableAuth();
	if (!stored) {
		warn("not signed in; the markers stay pending");
		return 1;
	}
	const { error } = await uploadPush(cwd, dir, push, markers, stored, BACKGROUND_BUDGET_MS);
	return error ? 1 : 0;
}
var REGISTRY_TIMEOUT_MS = 5e3;
async function retryRegistration(token) {
	const store = readConsent(consentFile());
	if (!registrationPending(store) || currentHost().app) return;
	try {
		await registerConsent(tracehubUrl(), token, store, { timeoutMs: REGISTRY_TIMEOUT_MS });
		warn("registered your consent with TraceHub");
	} catch {}
}
async function cmdHook(args, cwd) {
	if (args.positional[1] === "update") {
		await updateInBackground(cwd);
		return 0;
	}
	if (args.positional[1] === "refresh") {
		try {
			const directory = join(configDir(), "hooks");
			if (hasGlobalHooks(directory, cwd)) installGlobalHooks(directory, cwd, process.env, bundle() ? hookRunner() : managedRunner());
		} catch {}
		try {
			for (const skill of agentSkills()) {
				if (skill.state !== "installed") continue;
				try {
					writeAgentSkill(skill.file);
				} catch {}
			}
		} catch {}
		return 0;
	}
	try {
		switch (args.positional[1]) {
			case "prepare-commit-msg":
				showUpdateNotice(cwd);
				hookPrepareCommitMsg(args, cwd);
				await retryFailed(cwd);
				break;
			case "pre-push":
				showUpdateNotice(cwd);
				checkForUpdate(cwd);
				return await hookPrePush(args, cwd);
			case "upload": return await hookUpload(args, cwd);
		}
	} catch (err) {
		warn(`WARNING: tracehub hook failed: ${describeFailure(firstLine(err))}; the commit or push goes on`);
	}
	return 0;
}
async function uploadPush(cwd, dir, push, markers, stored, budgetMs, pushedUrl) {
	try {
		const auth = await freshAuth(stored);
		if (pushedUrl) await retryRegistration(auth.accessToken);
		const client = clientFor(auth, budgetMs);
		await client.verifyPush(push);
		const result = await uploadMarkers(client, push.target, dir, cwd, repoRoot(cwd) ?? cwd, markers, redactOptions());
		const ids = [...new Set(result.skipped.map((m) => m.traceId))];
		let error = result.failed?.error;
		let log;
		if (pushedUrl && ranOutOfTime(result) && ids.length) {
			appendMarkers(dir, result.skipped);
			error = await startBackground(cwd, dir, [
				"hook",
				"upload",
				pushedUrl,
				...ids
			]);
			if (error) warn(`WARNING: could not continue the upload in the background: ${error}`);
			else log = join(dir, UPLOAD_LOG);
		}
		reportUpload(result, push.target, warn, log);
		if (error) notUploaded(dir, result.skipped, error);
		try {
			updateRetry(dir, [], [
				...result.uploaded,
				...result.outside,
				...result.retracted
			].map((m) => m.traceId));
		} catch {}
		return {
			error,
			background: !!log
		};
	} catch (err) {
		const error = firstLine(err);
		warn(`upload failed, left pending for the next push: ${describeFailure(error)}`);
		notUploaded(dir, pendingMarkers(markers), error);
		return { error };
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/protocol/context.ts
var MAX_TEXT = 32e3;
var MAX_MESSAGES = 1e3;
var PROVIDER_NAME = /^[a-z][a-z0-9-]{0,39}$/;
var CONTEXT_ID = /^[A-Za-z0-9._:/#@][A-Za-z0-9._:/#@-]{0,199}$/;
var MESSAGE_ID = /^[A-Za-z0-9._:/#@-]{1,200}$/;
function parseContextRef(raw) {
	const at = raw.indexOf(":");
	if (at < 0) return void 0;
	const provider = raw.slice(0, at);
	const id = raw.slice(at + 1);
	return PROVIDER_NAME.test(provider) && CONTEXT_ID.test(id) ? {
		provider,
		id
	} : void 0;
}
var isString = (value) => typeof value === "string";
var isTime = (value) => isString(value) && !Number.isNaN(Date.parse(value));
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function parseUrl(value) {
	if (!isString(value)) return void 0;
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:" ? url.href : void 0;
	} catch {
		return;
	}
}
function parseAuthor(value) {
	return isString(value) && value.trim() && value.length <= 100 ? value.trim() : void 0;
}
function parseContextEntries(raw, idOf) {
	if (!Array.isArray(raw) || raw.length > MAX_MESSAGES) return void 0;
	const entries = [];
	for (const item of raw) {
		if (!isObject(item) || !isObject(item["source"])) return void 0;
		const { text, at, source } = item;
		const author = parseAuthor(item["author"]);
		if (!author || !isString(text) || !isTime(at)) return void 0;
		const kind = source["kind"];
		if (!isString(kind) || !PROVIDER_NAME.test(kind)) return void 0;
		if (source["url"] !== void 0 && !parseUrl(source["url"])) return void 0;
		if (source["label"] !== void 0 && !isString(source["label"])) return void 0;
		const url = parseUrl(source["url"]);
		const label = isString(source["label"]) ? source["label"].slice(0, 200) : "";
		const entry = {
			author,
			text: text.slice(0, MAX_TEXT),
			at: new Date(at).toISOString(),
			source: {
				kind,
				...url ? { url } : {},
				...label ? { label } : {}
			}
		};
		const id = item["id"] === void 0 ? idOf(entry) : item["id"];
		if (!isString(id) || !MESSAGE_ID.test(id)) return void 0;
		entries.push({
			id,
			...entry
		});
	}
	return new Set(entries.map((e) => e.id)).size === entries.length ? entries : void 0;
}
function mergeConversations(lists) {
	const byRef = /* @__PURE__ */ new Map();
	for (const list of lists) for (const c of list) {
		const known = byRef.get(c.ref);
		const messages = new Map((known?.messages ?? []).map((m) => [m.id, m]));
		for (const m of c.messages) messages.set(m.id, m);
		const title = c.title ?? known?.title;
		const url = c.url ?? known?.url;
		byRef.set(c.ref, {
			ref: c.ref,
			...title ? { title } : {},
			...url ? { url } : {},
			messages: [...messages.values()].sort((a, b) => a.at.localeCompare(b.at))
		});
	}
	return [...byRef.values()];
}
var MAX_TIMEOUT_MS = 12e4;
var MAX_OUTPUT = 8388608;
function isProvider(raw) {
	if (typeof raw !== "object" || raw === null) return false;
	const { command, timeoutMs } = raw;
	return Array.isArray(command) && command.length > 0 && command.every((a) => typeof a === "string") && command.some((a) => a.includes("{id}")) && (timeoutMs === void 0 || Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 12e4);
}
function readProviders(file = providersFile()) {
	if (!existsSync(file)) return {};
	let raw;
	try {
		raw = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return {};
	}
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
	const providers = {};
	for (const [name, value] of Object.entries(raw)) if (PROVIDER_NAME.test(name) && isProvider(value)) providers[name] = value;
	return providers;
}
function writeProviders(providers, file = providersFile()) {
	mkdirSync(dirname(file), {
		recursive: true,
		mode: 448
	});
	writeFileSync(file, `${JSON.stringify(providers, null, 2)}\n`, { mode: 384 });
	chmodSync(file, 384);
}
function providerArgv(provider, id) {
	return provider.command.map((arg) => arg.split("{id}").join(id));
}
function contentId(entry) {
	const key = JSON.stringify([
		entry.author,
		entry.at,
		entry.text,
		entry.source.url ?? null
	]);
	return `h:${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
}
function conversationOf(ref, entries) {
	const first = entries[0]?.source;
	const url = first?.url;
	return {
		ref,
		...first?.label ? { title: first.label } : {},
		...url ? { url } : {},
		messages: entries.map((e) => ({
			id: e.id,
			author: e.author,
			text: e.text,
			at: e.at,
			...e.source.url && e.source.url !== url ? { url: e.source.url } : {}
		}))
	};
}
function manualConversations(text) {
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new Error("the messages are not JSON; expected a list of entries");
	}
	const entries = parseContextEntries(raw, contentId);
	if (!entries) throw new Error("expected a list of at most 1000 entries {id?, author, text, at, source: {kind, url?, label?}} with distinct ids");
	const bySource = /* @__PURE__ */ new Map();
	for (const entry of entries) {
		const key = JSON.stringify([
			entry.source.kind,
			entry.source.url ?? null,
			entry.source.label ?? null
		]);
		bySource.set(key, [...bySource.get(key) ?? [], entry]);
	}
	return [...bySource].map(([key, list]) => conversationOf(`manual:${createHash("sha256").update(key).digest("hex").slice(0, 16)}`, list));
}
var ProviderError = class extends Error {};
function run$1(argv, timeoutMs) {
	return new Promise((resolve, reject) => {
		const child = spawn(argv[0], argv.slice(1), {
			stdio: [
				"ignore",
				"pipe",
				"pipe"
			],
			shell: false
		});
		const out = [];
		const err = [];
		let size = 0;
		let failed;
		const timer = setTimeout(() => {
			failed = `timed out after ${timeoutMs} ms`;
			child.kill("SIGKILL");
		}, timeoutMs);
		child.stdout.on("data", (chunk) => {
			size += chunk.length;
			if (size > MAX_OUTPUT && !failed) {
				failed = "printed more than 8 MB";
				child.kill("SIGKILL");
			} else out.push(chunk);
		});
		child.stderr.on("data", (chunk) => {
			if (err.length < 64) err.push(chunk);
		});
		child.on("error", (e) => {
			clearTimeout(timer);
			reject(new ProviderError(`could not run ${argv[0]}: ${e.message}`));
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			if (failed) return reject(new ProviderError(failed));
			if (code !== 0) {
				const line = Buffer.concat(err).toString("utf8").trim().split("\n")[0];
				return reject(new ProviderError(`exited with ${code}${line ? `: ${line}` : ""}`));
			}
			resolve(Buffer.concat(out).toString("utf8"));
		});
	});
}
async function fetchContext(ref, allowed, providers = readProviders()) {
	if (!allowed) throw new ProviderError("no permission rule allows this repository");
	const parsed = parseContextRef(ref);
	if (!parsed) throw new ProviderError("not a <provider>:<id> reference");
	const provider = providers[parsed.provider];
	if (!provider) throw new ProviderError(`no provider "${parsed.provider}"; add one with "tracehub providers add"`);
	const output = await run$1(providerArgv(provider, parsed.id), provider.timeoutMs ?? 1e4);
	let raw;
	try {
		raw = JSON.parse(output);
	} catch {
		throw new ProviderError("printed no list of messages");
	}
	const entries = parseContextEntries(raw, contentId);
	if (!entries) throw new ProviderError("printed no list of messages");
	return conversationOf(ref, entries);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/context.ts
async function readStdin() {
	const chunks = [];
	for await (const chunk of process.stdin) chunks.push(chunk);
	return Buffer.concat(chunks).toString("utf8");
}
async function conversationsOf(args, allowed) {
	const refs = args.positional.slice(2);
	const from = flagValue(args, "from");
	if (!refs.length && !from) throw new Error("name a conversation (<provider>:<id>) or --from <file|->; \"-\" reads stdin");
	const lists = [];
	if (from) {
		const text = from === "-" ? await readStdin() : readFileSync(from, "utf8");
		lists.push(manualConversations(text));
	}
	for (const ref of refs) try {
		lists.push([await fetchContext(ref, allowed)]);
	} catch (err) {
		throw new Error(`context ${ref}: ${err.message}`);
	}
	return mergeConversations(lists);
}
async function add$1(args, cwd) {
	const pr = prOf(args, true);
	const target = uploadTargetFor(cwd);
	if (!target) throw new Error(UPLOAD_POLICY_ERROR);
	requireConsent(cwd, target);
	const redacted = redactValue(await conversationsOf(args, true), redactOptions());
	const context = redacted.value;
	if (redacted.findings.length) warn(`masked ${formatFindings(redacted.findings)} before upload`);
	const where = `${target.owner}/${target.repo}#${pr}`;
	const count = context.reduce((n, c) => n + c.messages.length, 0);
	if (args.flags["dry-run"]) {
		out(`would attach ${context.length} conversation(s), ${count} message(s), to ${where}:`);
		out(JSON.stringify(context, null, 2));
		return;
	}
	const { client } = await signedInClient();
	const result = await client.putContext(target, pr, context);
	if (result.withheld) warn(`tracehub withheld ${result.withheld} message(s) that look sensitive`);
	out(`attached ${context.length} conversation(s), ${count} message(s), to ${where}`);
	out(`${webUrl()}/pr/${target.owner}/${target.repo}/${pr}`);
}
async function remove$1(args, cwd) {
	const pr = prOf(args, true);
	const refs = [...new Set(args.positional.slice(2))];
	if (!refs.length) throw new Error("name a conversation to remove (<provider>:<id>)");
	for (const ref of refs) if (!parseContextRef(ref)) throw new Error(`"${ref}" is not a conversation (<provider>:<id>)`);
	const target = uploadTargetFor(cwd);
	if (!target) throw new Error(UPLOAD_POLICY_ERROR);
	const where = `${target.owner}/${target.repo}#${pr}`;
	const { client } = await signedInClient();
	const { removed } = await client.deleteContext(target, pr, refs);
	for (const ref of refs) if (!removed.includes(ref)) warn(`${ref} is not attached to ${where}`);
	out(`removed ${removed.length} conversation(s) from ${where}`);
	out(`${webUrl()}/pr/${target.owner}/${target.repo}/${pr}`);
}
async function cmdContext(args, cwd) {
	const sub = args.positional[1];
	if (sub === "add") return add$1(args, cwd);
	if (sub === "remove") return remove$1(args, cwd);
	throw new Error(`unknown context command "${sub}"; use add or remove`);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/providers.ts
function add(args) {
	const name = args.positional[2];
	if (!name || !PROVIDER_NAME.test(name)) throw new Error("a provider name is [a-z][a-z0-9-]*, 40 characters at most");
	const command = args.rest ?? [];
	if (!command.length) throw new Error("the command goes after \"--\": tracehub providers add <name> -- <command> … {id} …");
	if (!command.some((arg) => arg.includes("{id}"))) throw new Error("the command needs \"{id}\" where the conversation id goes");
	const provider = { command };
	const timeout = flagValue(args, "timeout");
	if (timeout !== void 0) {
		const ms = Number(timeout);
		if (!Number.isInteger(ms) || ms < 1 || ms > 12e4) throw new Error(`--timeout is 1 to ${MAX_TIMEOUT_MS} ms`);
		provider.timeoutMs = ms;
	}
	writeProviders({
		...readProviders(),
		[name]: provider
	});
	out(`provider ${name}: ${command.join(" ")}`);
}
function list() {
	const providers = Object.entries(readProviders());
	if (!providers.length) out("no providers");
	for (const [name, p] of providers) out(`${name}  ${p.command.join(" ")}  (${p.timeoutMs ?? 1e4} ms)`);
}
function remove(args) {
	const name = args.positional[2];
	const providers = readProviders();
	if (!name || !providers[name]) throw new Error(`no provider "${name ?? ""}"`);
	delete providers[name];
	writeProviders(providers);
	out(`removed provider ${name}`);
}
function cmdProviders(args) {
	const sub = args.positional[1];
	if (sub === "add") return add(args);
	if (sub === "list") return list();
	if (sub === "remove") return remove(args);
	throw new Error(`unknown providers command "${sub}"; use add, list or remove`);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/show.ts
function pagePath(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch {
		throw new Error("invalid TraceHub page URL");
	}
	const web = new URL(webUrl());
	const base = web.pathname.replace(/\/+$/, "");
	if (url.origin !== web.origin || !url.pathname.startsWith(`${base}/`)) throw new Error(`page URL must be on ${web.origin}${base}`);
	const match = /^\/(t|c|pr)\/([A-Za-z0-9._-]{1,100})\/([A-Za-z0-9._-]{1,100})\/([A-Za-z0-9]{1,40})(\.json|\/json)?\/?$/.exec(url.pathname.slice(base.length));
	if (match) {
		const [, kind, owner, repo, rawId] = match;
		const id = kind === "c" ? rawId.toLowerCase() : rawId;
		if (![owner, repo].some((s) => s === "." || s === "..") && (kind === "t" ? isTraceId(id) : kind === "c" ? /^[0-9a-f]{7,40}$/.test(id) : /^[1-9]\d{0,9}$/.test(id))) return `/${kind}/${owner.toLowerCase()}/${repo.toLowerCase()}/${id}`;
	}
	throw new Error("URL must name a TraceHub trace, commit or pull request page");
}
var time = (iso) => `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`;
function blameLine(raw, cwd, root) {
	const match = /^(.+):([1-9]\d*)$/.exec(raw);
	if (!match || isAbsolute(match[1])) return void 0;
	const file = resolve(cwd, match[1]);
	const path = relative(root, file);
	if (path === ".." || path.startsWith(`..${sep}`)) return void 0;
	const stat = statSync(file, { throwIfNoEntry: false });
	if (!stat) throw new Error(`file "${match[1]}" does not exist`);
	if (!stat.isFile()) return void 0;
	const line = Number(match[2]);
	const contents = readFileSync(file, "utf8");
	const count = contents ? contents.split("\n").length - Number(contents.endsWith("\n")) : 0;
	if (!Number.isSafeInteger(line) || line > count) throw new Error(`${raw} is past the end of the file`);
	const blame = tryGit([
		"-c",
		"core.quotePath=false",
		"blame",
		"--porcelain",
		"-L",
		`${line},${line}`,
		"--",
		path
	], { cwd: root });
	if (!blame) {
		if (!tryGit([
			"ls-files",
			"--error-unmatch",
			"--",
			path
		], { cwd: root }) || !tryGit([
			"rev-parse",
			"--verify",
			"--quiet",
			"HEAD"
		], { cwd: root })) throw new Error(`${raw} is not yet committed`);
		throw new Error(`could not blame ${raw}`);
	}
	const commit = blame.split(" ", 1)[0];
	if (/^0+$/.test(commit)) throw new Error(`${raw} is not yet committed`);
	const filename = /^filename (.+)$/m.exec(blame)?.[1];
	const text = /^\t(.*)$/m.exec(blame)?.[1] ?? "";
	if (!filename) throw new Error(`could not read the filename for ${raw}`);
	return {
		commit,
		path: filename.startsWith("\"") ? JSON.parse(filename) : filename,
		line,
		text
	};
}
function renderTurnPath(path) {
	return path.split(".").map((index, depth) => {
		const number = Number(index) + 1;
		return depth === 0 ? String(number) : `${depth % 2 ? "run" : "turn"} ${number}`;
	}).join(" › ");
}
function messageBody(message, level) {
	const indent = "  ".repeat(level);
	const lines = (message.withheld ? "[withheld: looked sensitive]" : message.text).split(/\r?\n/).map((line) => indent + line);
	if (message.translation) {
		lines.push(`${indent}in English (from ${message.translation.from}):`);
		lines.push(...message.translation.text.split(/\r?\n/).map((line) => `${indent}  ${line}`));
	}
	return lines.join("\n");
}
function contextText(context, login) {
	return [
		`Context ${context.ref}${context.title ? ` · ${context.title}` : ""}${login ? ` · attached by @${login}` : ""}`,
		...context.url ? [context.url] : [],
		...context.messages.map((message) => `  ${message.author} · ${time(message.at)}\n${messageBody(message, 2)}`)
	].join("\n");
}
function turnText(turn, index, level = 0) {
	const indent = "  ".repeat(level);
	return [
		`${indent}Turn ${index + 1} · ${time(turn.at)}`,
		...turn.messages.map((message) => `${indent}  ${message.role} · ${time(message.at)}\n${messageBody(message, level + 2)}`),
		...turn.changes.length ? [`${indent}  changed ${turn.changes.map((change) => `${change.path} +${change.added} -${change.removed}`).join(", ")}`] : [],
		...turn.runs.map((run, runIndex) => [`${indent}  Run ${runIndex + 1} · ${run.label}${run.agent ? ` · ${run.agent}` : ""}`, ...run.turns.length ? [turnsText(run.turns, level + 2)] : []].join("\n"))
	].join("\n");
}
function turnsText(turns, level = 0) {
	return turns.map((turn, index) => turnText(turn, index, level)).join("\n\n");
}
function sessionHeader(session, login) {
	return `Session ${session.agent}${session.title ? ` · ${session.title}` : ""}${session.model ? ` · ${session.model}` : ""}${login ? ` · @${login}` : ""}`;
}
function renderSession(session, login) {
	return [sessionHeader(session, login), ...session.turns.length ? [turnsText(session.turns)] : []].join("\n");
}
function documentBlocks(doc) {
	return doc.sessions.map((session) => renderSession(session, session.uploader.login));
}
function renderShow(doc, path) {
	const repo = `${doc.owner}/${doc.repo}`;
	const blocks = [`${"number" in doc ? `${repo}#${doc.number}${doc.title ? ` ${doc.title}` : ""}` : "sha" in doc ? `${repo}@${doc.sha.slice(0, 7)}` : `${repo} trace ${doc.traceId}`}\n${webUrl()}${path}`];
	if ("traceId" in doc) blocks.push(...documentBlocks(doc));
	else {
		const commits = "number" in doc ? doc.commits : [{
			sha: doc.sha,
			traceIds: doc.traces.map((trace) => trace.traceId)
		}];
		if (!commits.some((commit) => doc.traces.some((trace) => commit.traceIds.includes(trace.traceId)))) blocks.push("no traces");
		if ("number" in doc) for (const attached of doc.context) blocks.push(...attached.context.map((context) => contextText(context, attached.uploader.login)));
		for (const commit of commits) {
			const traces = commit.traceIds.flatMap((id) => doc.traces.filter((trace) => trace.traceId === id));
			if (!traces.length) {
				if ("number" in doc) blocks.push(`Commit ${commit.sha.slice(0, 7)} · no trace`);
				continue;
			}
			for (const trace of traces) blocks.push(`Commit ${commit.sha.slice(0, 7)} · trace ${trace.traceId}\n${webUrl()}/t/${doc.owner}/${doc.repo}/${trace.traceId}`, ...documentBlocks(trace));
		}
	}
	return blocks.join("\n\n");
}
async function cmdShow(args, cwd) {
	const hasPr = args.flags["pr"] !== void 0;
	const positional = args.positional.slice(1);
	if (positional.length !== (hasPr ? 0 : 1) || hasPr && typeof args.flags["pr"] !== "string" || args.rest?.length || Object.keys(args.flags).some((flag) => flag !== "pr" && flag !== "json") || args.flags["json"] !== void 0 && args.flags["json"] !== true) throw new Error("name exactly one commit, <path>:<line>, --pr <n> or page URL; see \"tracehub show --help\"");
	const pr = prOf(args);
	const revision = positional[0];
	let path;
	let line;
	if (revision && /^https?:\/\//.test(revision)) path = pagePath(revision);
	else {
		const root = repoRoot(cwd);
		if (!root) throw new Error("not a git repository; run it in a clone of the repository");
		const target = uploadTargetFor(cwd);
		if (!target) throw new Error("this clone's origin is not a repository TraceHub serves (assistant-ui)");
		line = revision ? blameLine(revision, cwd, root) : void 0;
		const sha = line?.commit ?? (pr === void 0 ? tryGit([
			"rev-parse",
			"--verify",
			"--quiet",
			"--end-of-options",
			`${revision}^{commit}`
		], { cwd }) : void 0);
		if (pr === void 0 && !sha) throw new Error(`unknown commit revision "${revision}"`);
		path = `/${pr === void 0 ? "c" : "pr"}/${target.owner}/${target.repo}/${pr ?? sha}`;
	}
	const { auth } = await signedInClient();
	const doc = await readPage(path, auth.accessToken);
	if (line) {
		if (!("sha" in doc)) throw new Error("expected a commit page");
		const hash = lineHash(line.text);
		const matches = doc.traces.flatMap((trace) => trace.sessions.flatMap((session) => {
			const turn = hash ? session.sourcemap[line.path]?.[hash] : void 0;
			return turn === void 0 ? [] : [{
				traceId: trace.traceId,
				session,
				turn
			}];
		}));
		if (args.flags["json"]) out(JSON.stringify({
			commit: line.commit,
			path: line.path,
			line: line.line,
			matches: matches.map(({ traceId, session, turn }) => ({
				traceId,
				session: session.name,
				turn
			})),
			page: doc
		}, null, 2));
		else if (matches.length) out([`${doc.owner}/${doc.repo}@${line.commit.slice(0, 7)}\n${webUrl()}${path}`, ...matches.map(({ traceId, session, turn }) => {
			const index = Number(turn.split(".", 1)[0]);
			return `${revision} was written in ${traceId} · ${sessionHeader(session, session.uploader.login)} · turn ${renderTurnPath(turn)}\n${turnText(session.turns[index], index)}`;
		})].join("\n\n"));
		else out(`${revision} is not attributed to a turn; the commit's conversations follow\n\n${renderShow(doc, path)}`);
		return;
	}
	out(args.flags["json"] ? JSON.stringify(doc, null, 2) : renderShow(doc, path));
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/preview.ts
function cmdPreview(args, cwd) {
	if (args.positional.length !== 1 || Object.keys(args.flags).length || args.rest?.length) throw usageError("preview", args);
	const root = repoRoot(cwd);
	const git = gitDir(cwd);
	if (!root || !git) throw new Error("not a git repository; run it in a clone of the repository");
	const known = readMarkers(join(git, GIT_STATE_DIR));
	const traces = branchPushTraces(cwd);
	const target = uploadTargetFor(cwd);
	const all = [...known, ...target ? linkEditSessions(cwd, target, traces, known) : []];
	const head = tryGit([
		"rev-parse",
		"--verify",
		"HEAD"
	], { cwd });
	const pending = head ? pendingMarkers(pushMarkers(cwd, `HEAD ${head} HEAD ${"0".repeat(head.length)}`, traces, all)) : [];
	if (!pending.length) {
		out("no pending traces");
		return;
	}
	const opts = redactOptions();
	for (const marker of pending) {
		const prepared = buildMarkerTrace(marker, all, cwd, root, opts);
		out(`Trace ${marker.traceId} · ${marker.session}`);
		if (!prepared) out("session not found on this machine; marker stays pending");
		else if (!prepared.built) out("session ran outside the repository; nothing to upload");
		else {
			out(renderSession(prepared.built.upload));
			out(formatReport(prepared.built.report));
		}
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/retract.ts
async function cmdRetract(args, cwd) {
	const commits = args.positional.slice(1);
	if (!commits.length || Object.keys(args.flags).length || args.rest?.length) throw new Error("name one or more commits; see \"tracehub retract --help\"");
	if (!repoRoot(cwd)) throw new Error("not a git repository; run it in a clone of the repository");
	const target = uploadTargetFor(cwd);
	if (!target) throw new Error("this clone's origin is not a repository TraceHub serves (assistant-ui)");
	let signedIn;
	let failed = false;
	for (const commit of commits) try {
		const sha = tryGit([
			"rev-parse",
			"--verify",
			"--quiet",
			"--end-of-options",
			`${commit}^{commit}`
		], { cwd });
		if (!sha) throw new Error(`unknown commit revision "${commit}"`);
		const named = traceIds(git([
			"show",
			"-s",
			"--format=%B",
			sha
		], { cwd }));
		signedIn ??= await signedInClient();
		let listed = [];
		let unread;
		try {
			listed = (await readPage(`/c/${target.owner}/${target.repo}/${sha}`, signedIn.auth.accessToken)).traces.map((trace) => trace.traceId);
		} catch (err) {
			if (!named.length) throw err;
			unread = err;
		}
		const ids = /* @__PURE__ */ new Set([...named, ...listed]);
		if (!ids.size) throw new Error("no trace linked to this commit");
		let retracted = 0;
		let yours = 0;
		let notYours;
		for (const id of ids) try {
			retracted += (await signedIn.client.retractTrace(target, id)).retracted;
			yours++;
		} catch (err) {
			if (!(err instanceof TracehubError && err.status === 404)) throw err;
			notYours = err;
		}
		if (!yours && !unread) throw notYours;
		out(`${commit}: retracted ${retracted} session(s)`);
		if (unread) throw unread;
	} catch (err) {
		out(`${commit}: ${firstLine(err)}`);
		failed = true;
	}
	if (failed) throw new Reported();
}
// node_modules/.pnpm/fast-string-truncated-width@3.0.3/node_modules/fast-string-truncated-width/dist/utils.js
var getCodePointsLength = (() => {
	const SURROGATE_PAIR_RE = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
	return (input) => {
		let surrogatePairsNr = 0;
		SURROGATE_PAIR_RE.lastIndex = 0;
		while (SURROGATE_PAIR_RE.test(input)) surrogatePairsNr += 1;
		return input.length - surrogatePairsNr;
	};
})();
var isFullWidth = (x) => {
	return x === 12288 || x >= 65281 && x <= 65376 || x >= 65504 && x <= 65510;
};
var isWideNotCJKTNotEmoji = (x) => {
	return x === 8987 || x === 9001 || x >= 12272 && x <= 12287 || x >= 12289 && x <= 12350 || x >= 12441 && x <= 12543 || x >= 12549 && x <= 12591 || x >= 12593 && x <= 12686 || x >= 12688 && x <= 12771 || x >= 12783 && x <= 12830 || x >= 12832 && x <= 12871 || x >= 12880 && x <= 19903 || x >= 65040 && x <= 65049 || x >= 65072 && x <= 65106 || x >= 65108 && x <= 65126 || x >= 65128 && x <= 65131 || x >= 127488 && x <= 127490 || x >= 127504 && x <= 127547 || x >= 127552 && x <= 127560 || x >= 131072 && x <= 196605 || x >= 196608 && x <= 262141;
};
// node_modules/.pnpm/fast-string-truncated-width@3.0.3/node_modules/fast-string-truncated-width/dist/index.js
var ANSI_RE = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]|\u001b\]8;[^;]*;.*?(?:\u0007|\u001b\u005c)/y;
var CONTROL_RE = /[\x00-\x08\x0A-\x1F\x7F-\x9F]{1,1000}/y;
var CJKT_WIDE_RE = /(?:(?![\uFF61-\uFF9F\uFF00-\uFFEF])[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Tangut}]){1,1000}/uy;
var TAB_RE = /\t{1,1000}/y;
var EMOJI_RE = /[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]{2}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{1,3}\u{E007F}|(?:\p{Emoji}\uFE0F\u20E3?|\p{Emoji_Modifier_Base}\p{Emoji_Modifier}?|\p{Emoji_Presentation})(?:\u200D(?:\p{Emoji_Modifier_Base}\p{Emoji_Modifier}?|\p{Emoji_Presentation}|\p{Emoji}\uFE0F\u20E3?))*/uy;
var LATIN_RE = /(?:[\x20-\x7E\xA0-\xFF](?!\uFE0F)){1,1000}/y;
var MODIFIER_RE = /\p{M}+/gu;
var NO_TRUNCATION$1 = {
	limit: 1e400,
	ellipsis: ""
};
var getStringTruncatedWidth = (input, truncationOptions = {}, widthOptions = {}) => {
	const LIMIT = truncationOptions.limit ?? 1e400;
	const ELLIPSIS = truncationOptions.ellipsis ?? "";
	const ELLIPSIS_WIDTH = truncationOptions?.ellipsisWidth ?? (ELLIPSIS ? getStringTruncatedWidth(ELLIPSIS, NO_TRUNCATION$1, widthOptions).width : 0);
	const ANSI_WIDTH = 0;
	const CONTROL_WIDTH = widthOptions.controlWidth ?? 0;
	const TAB_WIDTH = widthOptions.tabWidth ?? 8;
	const EMOJI_WIDTH = widthOptions.emojiWidth ?? 2;
	const FULL_WIDTH_WIDTH = 2;
	const REGULAR_WIDTH = widthOptions.regularWidth ?? 1;
	const WIDE_WIDTH = widthOptions.wideWidth ?? FULL_WIDTH_WIDTH;
	const PARSE_BLOCKS = [
		[LATIN_RE, REGULAR_WIDTH],
		[ANSI_RE, ANSI_WIDTH],
		[CONTROL_RE, CONTROL_WIDTH],
		[TAB_RE, TAB_WIDTH],
		[EMOJI_RE, EMOJI_WIDTH],
		[CJKT_WIDE_RE, WIDE_WIDTH]
	];
	let indexPrev = 0;
	let index = 0;
	let length = input.length;
	let lengthExtra = 0;
	let truncationEnabled = false;
	let truncationIndex = length;
	let truncationLimit = Math.max(0, LIMIT - ELLIPSIS_WIDTH);
	let unmatchedStart = 0;
	let unmatchedEnd = 0;
	let width = 0;
	let widthExtra = 0;
	outer: while (true) {
		if (unmatchedEnd > unmatchedStart || index >= length && index > indexPrev) {
			const unmatched = input.slice(unmatchedStart, unmatchedEnd) || input.slice(indexPrev, index);
			lengthExtra = 0;
			for (const char of unmatched.replaceAll(MODIFIER_RE, "")) {
				const codePoint = char.codePointAt(0) || 0;
				if (isFullWidth(codePoint)) widthExtra = FULL_WIDTH_WIDTH;
				else if (isWideNotCJKTNotEmoji(codePoint)) widthExtra = WIDE_WIDTH;
				else widthExtra = REGULAR_WIDTH;
				if (width + widthExtra > truncationLimit) truncationIndex = Math.min(truncationIndex, Math.max(unmatchedStart, indexPrev) + lengthExtra);
				if (width + widthExtra > LIMIT) {
					truncationEnabled = true;
					break outer;
				}
				lengthExtra += char.length;
				width += widthExtra;
			}
			unmatchedStart = unmatchedEnd = 0;
		}
		if (index >= length) break outer;
		for (let i = 0, l = PARSE_BLOCKS.length; i < l; i++) {
			const [BLOCK_RE, BLOCK_WIDTH] = PARSE_BLOCKS[i];
			BLOCK_RE.lastIndex = index;
			if (BLOCK_RE.test(input)) {
				lengthExtra = BLOCK_RE === CJKT_WIDE_RE ? getCodePointsLength(input.slice(index, BLOCK_RE.lastIndex)) : BLOCK_RE === EMOJI_RE ? 1 : BLOCK_RE.lastIndex - index;
				widthExtra = lengthExtra * BLOCK_WIDTH;
				if (width + widthExtra > truncationLimit) truncationIndex = Math.min(truncationIndex, index + Math.floor((truncationLimit - width) / BLOCK_WIDTH));
				if (width + widthExtra > LIMIT) {
					truncationEnabled = true;
					break outer;
				}
				width += widthExtra;
				unmatchedStart = indexPrev;
				unmatchedEnd = index;
				index = indexPrev = BLOCK_RE.lastIndex;
				continue outer;
			}
		}
		index += 1;
	}
	return {
		width: truncationEnabled ? truncationLimit : width,
		index: truncationEnabled ? truncationIndex : length,
		truncated: truncationEnabled,
		ellipsed: truncationEnabled && LIMIT >= ELLIPSIS_WIDTH
	};
};
// node_modules/.pnpm/fast-string-width@3.0.2/node_modules/fast-string-width/dist/index.js
var NO_TRUNCATION = {
	limit: 1e400,
	ellipsis: "",
	ellipsisWidth: 0
};
var fastStringWidth = (input, options = {}) => {
	return getStringTruncatedWidth(input, NO_TRUNCATION, options).width;
};
// node_modules/.pnpm/fast-wrap-ansi@0.2.2/node_modules/fast-wrap-ansi/lib/main.js
var ESC$1 = "\x1B";
var CSI$1 = "";
var END_CODE = 39;
var ANSI_ESCAPE_BELL = "\x07";
var ANSI_CSI = "[";
var ANSI_OSC = "]";
var ANSI_SGR_TERMINATOR = "m";
var ANSI_ESCAPE_LINK = `${ANSI_OSC}8;;`;
var GROUP_REGEX = new RegExp(`(?:\\${ANSI_CSI}(?<code>\\d+)m|\\${ANSI_ESCAPE_LINK}(?<uri>.*)${ANSI_ESCAPE_BELL})`, "y");
var getClosingCode = (openingCode) => {
	if (openingCode >= 30 && openingCode <= 37) return 39;
	if (openingCode >= 90 && openingCode <= 97) return 39;
	if (openingCode >= 40 && openingCode <= 47) return 49;
	if (openingCode >= 100 && openingCode <= 107) return 49;
	if (openingCode === 1 || openingCode === 2) return 22;
	if (openingCode === 3) return 23;
	if (openingCode === 4) return 24;
	if (openingCode === 7) return 27;
	if (openingCode === 8) return 28;
	if (openingCode === 9) return 29;
	if (openingCode === 0) return 0;
};
var wrapAnsiCode = (code) => `${ESC$1}${ANSI_CSI}${code}${ANSI_SGR_TERMINATOR}`;
var wrapAnsiHyperlink = (url) => `${ESC$1}${ANSI_ESCAPE_LINK}${url}${ANSI_ESCAPE_BELL}`;
var wrapWord = (rows, word, columns) => {
	const characters = word[Symbol.iterator]();
	let isInsideEscape = false;
	let isInsideLinkEscape = false;
	let lastRow = rows.at(-1);
	let visible = lastRow === void 0 ? 0 : fastStringWidth(lastRow);
	let currentCharacter = characters.next();
	let nextCharacter = characters.next();
	let rawCharacterIndex = 0;
	while (!currentCharacter.done) {
		const character = currentCharacter.value;
		const characterLength = fastStringWidth(character);
		if (visible + characterLength <= columns) rows[rows.length - 1] += character;
		else {
			rows.push(character);
			visible = 0;
		}
		if (character === ESC$1 || character === CSI$1) {
			isInsideEscape = true;
			isInsideLinkEscape = word.startsWith(ANSI_ESCAPE_LINK, rawCharacterIndex + 1);
		}
		if (isInsideEscape) {
			if (isInsideLinkEscape) {
				if (character === ANSI_ESCAPE_BELL) {
					isInsideEscape = false;
					isInsideLinkEscape = false;
				}
			} else if (character === ANSI_SGR_TERMINATOR) isInsideEscape = false;
		} else {
			visible += characterLength;
			if (visible === columns && !nextCharacter.done) {
				rows.push("");
				visible = 0;
			}
		}
		currentCharacter = nextCharacter;
		nextCharacter = characters.next();
		rawCharacterIndex += character.length;
	}
	lastRow = rows.at(-1);
	if (!visible && lastRow !== void 0 && lastRow.length && rows.length > 1) rows[rows.length - 2] += rows.pop();
};
var stringVisibleTrimSpacesRight = (string) => {
	const words = string.split(" ");
	let last = words.length;
	while (last) {
		if (fastStringWidth(words[last - 1])) break;
		last--;
	}
	if (last === words.length) return string;
	return words.slice(0, last).join(" ") + words.slice(last).join("");
};
var exec = (string, columns, options = {}) => {
	if (options.trim !== false && string.trim() === "") return "";
	let returnValue = "";
	let escapeCode;
	let escapeUrl;
	const words = string.split(" ");
	let rows = [""];
	let rowLength = 0;
	for (let index = 0; index < words.length; index++) {
		const word = words[index];
		if (options.trim !== false) {
			const row = rows.at(-1) ?? "";
			const trimmed = row.trimStart();
			if (row.length !== trimmed.length) {
				rows[rows.length - 1] = trimmed;
				rowLength = fastStringWidth(trimmed);
			}
		}
		if (index !== 0) {
			if (rowLength >= columns && (options.wordWrap === false || options.trim === false)) {
				rows.push("");
				rowLength = 0;
			}
			if (rowLength || options.trim === false) {
				rows[rows.length - 1] += " ";
				rowLength++;
			}
		}
		const wordLength = fastStringWidth(word);
		if (options.hard && wordLength > columns) {
			const remainingColumns = columns - rowLength;
			const breaksStartingThisLine = 1 + Math.floor((wordLength - remainingColumns - 1) / columns);
			if (Math.floor((wordLength - 1) / columns) < breaksStartingThisLine) rows.push("");
			wrapWord(rows, word, columns);
			rowLength = fastStringWidth(rows.at(-1) ?? "");
			continue;
		}
		if (rowLength + wordLength > columns && rowLength && wordLength) {
			if (options.wordWrap === false && rowLength < columns) {
				wrapWord(rows, word, columns);
				rowLength = fastStringWidth(rows.at(-1) ?? "");
				continue;
			}
			rows.push("");
			rowLength = 0;
		}
		if (rowLength + wordLength > columns && options.wordWrap === false) {
			wrapWord(rows, word, columns);
			rowLength = fastStringWidth(rows.at(-1) ?? "");
			continue;
		}
		rows[rows.length - 1] += word;
		rowLength += wordLength;
	}
	if (options.trim !== false) rows = rows.map((row) => stringVisibleTrimSpacesRight(row));
	const preString = rows.join("\n");
	let inSurrogate = false;
	for (let i = 0; i < preString.length; i++) {
		const character = preString[i];
		returnValue += character;
		if (!inSurrogate) {
			inSurrogate = character >= "\ud800" && character <= "\udbff";
			if (inSurrogate) continue;
		} else inSurrogate = false;
		if (character === ESC$1 || character === CSI$1) {
			GROUP_REGEX.lastIndex = i + 1;
			const groups = GROUP_REGEX.exec(preString)?.groups;
			if (groups?.code !== void 0) {
				const code = Number.parseFloat(groups.code);
				escapeCode = code === END_CODE ? void 0 : code;
			} else if (groups?.uri !== void 0) escapeUrl = groups.uri.length === 0 ? void 0 : groups.uri;
		}
		if (preString[i + 1] === "\n") {
			if (escapeUrl) returnValue += wrapAnsiHyperlink("");
			const closingCode = escapeCode ? getClosingCode(escapeCode) : void 0;
			if (escapeCode && closingCode) returnValue += wrapAnsiCode(closingCode);
		} else if (character === "\n") {
			if (escapeCode && getClosingCode(escapeCode)) returnValue += wrapAnsiCode(escapeCode);
			if (escapeUrl) returnValue += wrapAnsiHyperlink(escapeUrl);
		}
	}
	return returnValue;
};
var CRLF_OR_LF = /\r?\n/;
function wrapAnsi(string, columns, options) {
	return String(string).normalize().split(CRLF_OR_LF).map((line) => exec(line, columns, options)).join("\n");
}
// node_modules/.pnpm/sisteransi@2.0.0/node_modules/sisteransi/dist/index.js
var ESC = "\x1B";
var CSI = `${ESC}[`;
var cursor = {
	to(x, y) {
		if (!y) return `${CSI}${x + 1}G`;
		return `${CSI}${y + 1};${x + 1}H`;
	},
	move(x, y) {
		let ret = "";
		if (x < 0) ret += `${CSI}${-x}D`;
		else if (x > 0) ret += `${CSI}${x}C`;
		if (y < 0) ret += `${CSI}${-y}A`;
		else if (y > 0) ret += `${CSI}${y}B`;
		return ret;
	},
	up: (count = 1) => `${CSI}${count}A`,
	down: (count = 1) => `${CSI}${count}B`,
	forward: (count = 1) => `${CSI}${count}C`,
	backward: (count = 1) => `${CSI}${count}D`,
	nextLine: (count = 1) => `${CSI}E`.repeat(count),
	prevLine: (count = 1) => `${CSI}F`.repeat(count),
	left: `${CSI}G`,
	hide: `${CSI}?25l`,
	show: `${CSI}?25h`,
	save: `${ESC}7`,
	restore: `${ESC}8`
};
var erase = {
	screen: `${CSI}2J`,
	up: (count = 1) => `${CSI}1J`.repeat(count),
	down: (count = 1) => `${CSI}J`.repeat(count),
	line: `${CSI}2K`,
	lineEnd: `${CSI}K`,
	lineStart: `${CSI}1K`,
	lines(count) {
		let clear = "";
		for (let i = 0; i < count; i++) clear += this.line + (i < count - 1 ? cursor.up() : "");
		if (count) clear += cursor.left;
		return clear;
	}
};
// node_modules/.pnpm/@clack+core@1.6.0/node_modules/@clack/core/dist/index.mjs
function findCursor(o, s, l) {
	if (!l.some((r) => !r.disabled)) return o;
	const t = o + s, n = Math.max(l.length - 1, 0), e = t < 0 ? n : t > n ? 0 : t;
	return l[e]?.disabled ? findCursor(e, s < 0 ? -1 : 1, l) : e;
}
var settings = {
	actions: /* @__PURE__ */ new Set([
		"up",
		"down",
		"left",
		"right",
		"space",
		"enter",
		"cancel"
	]),
	aliases: /* @__PURE__ */ new Map([
		["k", "up"],
		["j", "down"],
		["h", "left"],
		["l", "right"],
		["", "cancel"],
		["escape", "cancel"]
	]),
	messages: {
		cancel: "Canceled",
		error: "Something went wrong"
	},
	withGuide: true,
	accessible: void 0,
	date: {
		monthNames: [...[
			"January",
			"February",
			"March",
			"April",
			"May",
			"June",
			"July",
			"August",
			"September",
			"October",
			"November",
			"December"
		]],
		messages: {
			required: "Please enter a valid date",
			invalidMonth: "There are only 12 months in a year",
			invalidDay: (n, e) => `There are only ${n} days in ${e}`,
			afterMin: (n) => `Date must be on or after ${n.toISOString().slice(0, 10)}`,
			beforeMax: (n) => `Date must be on or before ${n.toISOString().slice(0, 10)}`
		}
	}
};
function isAccessible(n) {
	if (n !== void 0) return n;
	if (settings.accessible !== void 0) return settings.accessible;
	const e = process.env.ACCESSIBLE;
	return e !== void 0 && e !== "" && e !== "0" && e !== "false";
}
function isActionKey(n, e) {
	if (typeof n == "string") return settings.aliases.get(n) === e;
	for (const s of n) if (s !== void 0 && isActionKey(s, e)) return true;
	return false;
}
function diffLines(i, s) {
	if (i === s) return;
	const e = i.split(`
`), t = s.split(`
`), r = Math.max(e.length, t.length), f = [];
	for (let n = 0; n < r; n++) e[n] !== t[n] && f.push(n);
	return {
		lines: f,
		numLinesBefore: e.length,
		numLinesAfter: t.length,
		numLines: r
	};
}
globalThis.process.platform.startsWith("win");
var CANCEL_SYMBOL = Symbol("clack:cancel");
function isCancel(e) {
	return e === CANCEL_SYMBOL;
}
function setRawMode(e, r) {
	const o = e;
	o.isTTY && o.setRawMode(r);
}
var getColumns = (e) => "columns" in e && typeof e.columns == "number" ? e.columns : 80;
var getRows = (e) => "rows" in e && typeof e.rows == "number" ? e.rows : 20;
function wrapTextWithPrefix(e, r, o, n = o, s = o, t) {
	return wrapAnsi(r, getColumns(e ?? stdout) - fastStringWidth(o), {
		hard: true,
		trim: false
	}).split(`
`).map((c, a, g) => {
		const m = t ? t(c, a) : c;
		return a === 0 ? `${n}${m}` : a === g.length - 1 ? `${s}${m}` : `${o}${m}`;
	}).join(`
`);
}
function runValidation(e, a) {
	if ("~standard" in e) {
		const n = e["~standard"].validate(a);
		return n instanceof Promise ? n.then((r) => r.issues?.at(0)?.message) : n.issues?.at(0)?.message;
	}
	return e(a);
}
var C$1 = class C {
	input;
	output;
	_abortSignal;
	rl;
	opts;
	_render;
	_track = false;
	_prevFrame = "";
	_subscribers = /* @__PURE__ */ new Map();
	_cursor = 0;
	state = "initial";
	error = "";
	value;
	userInput = "";
	/**
	* Whether accessible (static, screen-reader friendly) output is enabled for
	* this prompt, resolved from the `accessible` option, the global setting,
	* and the `ACCESSIBLE` env var.
	*/
	get accessible() {
		return isAccessible(this.opts.accessible);
	}
	constructor(t, e = true) {
		const { input: i = stdin, output: s = stdout, render: r, signal: n, ...o } = t;
		this.opts = o, this.onKeypress = this.onKeypress.bind(this), this.close = this.close.bind(this), this.render = this.render.bind(this), this._render = r.bind(this), this._track = e, this._abortSignal = n, this.input = i, this.output = s;
	}
	/**
	* Unsubscribe all listeners
	*/
	unsubscribe() {
		this._subscribers.clear();
	}
	/**
	* Set a subscriber with opts
	* @param event - The event name
	*/
	setSubscriber(t, e) {
		const i = this._subscribers.get(t) ?? [];
		i.push(e), this._subscribers.set(t, i);
	}
	/**
	* Subscribe to an event
	* @param event - The event name
	* @param cb - The callback
	*/
	on(t, e) {
		this.setSubscriber(t, { cb: e });
	}
	/**
	* Subscribe to an event once
	* @param event - The event name
	* @param cb - The callback
	*/
	once(t, e) {
		this.setSubscriber(t, {
			cb: e,
			once: true
		});
	}
	/**
	* Emit an event with data
	* @param event - The event name
	* @param data - The data to pass to the callback
	*/
	emit(t, ...e) {
		const i = this._subscribers.get(t) ?? [], s = [];
		for (const r of i) r.cb(...e), r.once && s.push(() => i.splice(i.indexOf(r), 1));
		for (const r of s) r();
	}
	prompt() {
		return new Promise((t) => {
			if (this._abortSignal) {
				if (this._abortSignal.aborted) return this.state = "cancel", this.close(), t(CANCEL_SYMBOL);
				this._abortSignal.addEventListener("abort", () => {
					this.state = "cancel", this.close();
				}, { once: true });
			}
			this.rl = f__default.createInterface({
				input: this.input,
				tabSize: 2,
				prompt: "",
				escapeCodeTimeout: 50,
				terminal: true
			}), this.rl.prompt(), this.opts.initialUserInput !== void 0 && this._setUserInput(this.opts.initialUserInput, true), this.input.on("keypress", this.onKeypress), setRawMode(this.input, true), this.output.on("resize", this.render), this.render(), this.once("submit", () => {
				this.output.write(cursor.show), this.output.off("resize", this.render), setRawMode(this.input, false), t(this.value);
			}), this.once("cancel", () => {
				this.output.write(cursor.show), this.output.off("resize", this.render), setRawMode(this.input, false), t(CANCEL_SYMBOL);
			});
		});
	}
	_isActionKey(t, e) {
		return t === "	";
	}
	_shouldSubmit(t, e) {
		return true;
	}
	_setValue(t) {
		this.value = t, this.emit("value", this.value);
	}
	_setUserInput(t, e) {
		this.userInput = t ?? "", this.emit("userInput", this.userInput), e && this._track && this.rl && (this.rl.write(this.userInput), this._cursor = this.rl.cursor);
	}
	_clearUserInput() {
		this.rl?.write(null, {
			ctrl: true,
			name: "u"
		}), this._setUserInput("");
	}
	async onKeypress(t, e) {
		if (this.state !== "validating") {
			if (this._track && e.name !== "return" && (e.name && this._isActionKey(t, e) && this.rl?.write(null, {
				ctrl: true,
				name: "h"
			}), this._cursor = this.rl?.cursor ?? 0, this._setUserInput(this.rl?.line)), this.state === "error" && (this.state = "active"), e?.name && (!this._track && settings.aliases.has(e.name) && this.emit("cursor", settings.aliases.get(e.name)), settings.actions.has(e.name) && this.emit("cursor", e.name)), t && (t.toLowerCase() === "y" || t.toLowerCase() === "n") && this.emit("confirm", t.toLowerCase() === "y"), this.emit("key", t, e), e?.name === "return" && this._shouldSubmit(t, e)) {
				if (this.opts.validate) {
					const i = runValidation(this.opts.validate, this.value);
					let s;
					i instanceof Promise ? (this.state = "validating", this.render(), s = await i) : s = i, s && (this.error = s instanceof Error ? s.message : s, this.state = "error", this.rl?.write(this.userInput));
				}
				this.state !== "error" && (this.state = "submit");
			}
			isActionKey([
				t,
				e?.name,
				e?.sequence
			], "cancel") && (this.state = "cancel"), (this.state === "submit" || this.state === "cancel") && this.emit("finalize"), this.render(), (this.state === "submit" || this.state === "cancel") && this.close();
		}
	}
	close() {
		this.input.unpipe(), this.input.removeListener("keypress", this.onKeypress), this.output.write(`
`), setRawMode(this.input, false), this.rl?.close(), this.rl = void 0, this.emit(`${this.state}`, this.value), this.unsubscribe();
	}
	restoreCursor() {
		const t = wrapAnsi(this._prevFrame, getColumns(this.output), {
			hard: true,
			trim: false
		}).split(`
`).length - 1;
		this.output.write(cursor.move(-999, t * -1));
	}
	render() {
		const t = wrapAnsi(this._render(this) ?? "", getColumns(this.output), {
			hard: true,
			trim: false
		});
		if (t !== this._prevFrame) {
			if (this.state === "initial") this.output.write(cursor.hide);
			else {
				const e = diffLines(this._prevFrame, t), i = getRows(this.output);
				if (this.restoreCursor(), e) {
					const s = Math.max(0, e.numLinesAfter - i), r = Math.max(0, e.numLinesBefore - i);
					let n = e.lines.find((o) => o >= s);
					if (n === void 0) {
						this._prevFrame = t;
						return;
					}
					if (e.lines.length === 1) {
						this.output.write(cursor.move(0, n - r)), this.output.write(erase.lines(1));
						const o = t.split(`
`);
						this.output.write(o[n]), this._prevFrame = t, this.output.write(cursor.move(0, o.length - n - 1));
						return;
					} else if (e.lines.length > 1) {
						if (s < r) n = s;
						else {
							const h = n - r;
							h > 0 && this.output.write(cursor.move(0, h));
						}
						this.output.write(erase.down());
						const m = t.split(`
`).slice(n);
						this.output.write(m.join(`
`)), this._prevFrame = t;
						return;
					}
				}
				this.output.write(erase.down());
			}
			this.output.write(t), this.state === "initial" && (this.state = "active"), this._prevFrame = t;
		}
	}
};
var r = class extends C$1 {
	get cursor() {
		return this.value ? 0 : 1;
	}
	get _value() {
		return this.cursor === 0;
	}
	constructor(t) {
		super(t, false), this.value = !!t.initialValue, this.on("userInput", () => {
			this.value = this._value;
		}), this.on("confirm", (i) => {
			this.output.write(cursor.move(0, -1)), this.value = i, this.state = "submit", this.close();
		}), this.on("cursor", () => {
			this.value = !this.value;
		});
	}
};
var a = class extends C$1 {
	options;
	cursor = 0;
	get _value() {
		return this.options[this.cursor]?.value;
	}
	get _enabledOptions() {
		return this.options.filter((e) => e.disabled !== true);
	}
	toggleAll() {
		const e = this._enabledOptions, i = this.value !== void 0 && this.value.length === e.length;
		this.value = i ? [] : e.map((t) => t.value);
	}
	toggleInvert() {
		const e = this.value;
		if (!e) return;
		const i = this._enabledOptions.filter((t) => !e.includes(t.value));
		this.value = i.map((t) => t.value);
	}
	toggleValue() {
		this.value === void 0 && (this.value = []);
		const e = this.value.includes(this._value);
		this.value = e ? this.value.filter((i) => i !== this._value) : [...this.value, this._value];
	}
	constructor(e) {
		super(e, false), this.options = e.options, this.value = [...e.initialValues ?? []];
		const i = Math.max(this.options.findIndex(({ value: t }) => t === e.cursorAt), 0);
		this.cursor = this.options[i]?.disabled ? findCursor(i, 1, this.options) : i, this.on("key", (t, s) => {
			s.name === "a" && this.toggleAll(), s.name === "i" && this.toggleInvert(), s.name === void 0 && t === "　" && this.toggleValue();
		}), this.on("cursor", (t) => {
			switch (t) {
				case "left":
				case "up":
					this.cursor = findCursor(this.cursor, -1, this.options);
					break;
				case "down":
				case "right":
					this.cursor = findCursor(this.cursor, 1, this.options);
					break;
				case "space": this.toggleValue();
			}
		});
	}
};
var n$1 = class n extends C$1 {
	options;
	cursor = 0;
	get _selectedValue() {
		return this.options[this.cursor];
	}
	changeValue() {
		const e = this._selectedValue;
		this.value = e === void 0 ? void 0 : e.value;
	}
	constructor(e) {
		super(e, false), this.options = e.options;
		const o = this.options.findIndex(({ value: s }) => s === e.initialValue), t = o === -1 ? 0 : o;
		this.cursor = this.options[t]?.disabled ? findCursor(t, 1, this.options) : t, this.changeValue(), this.on("cursor", (s) => {
			switch (s) {
				case "left":
				case "up":
					this.cursor = findCursor(this.cursor, -1, this.options);
					break;
				case "down":
				case "right": this.cursor = findCursor(this.cursor, 1, this.options);
			}
			this.changeValue();
		});
	}
};
var n = class extends C$1 {
	get userInputWithCursor() {
		if (this.state === "submit") return this.userInput;
		const t = this.userInput;
		if (this.cursor >= t.length) return `${this.userInput}\u2588`;
		const r = t.slice(0, this.cursor), s = t.slice(this.cursor, this.cursor + 1), e = t.slice(this.cursor + 1);
		return `${r}${styleText("inverse", s)}${e}`;
	}
	get cursor() {
		return this._cursor;
	}
	constructor(t) {
		super({
			...t,
			initialUserInput: t.initialUserInput ?? t.initialValue
		}), this.on("userInput", (r) => {
			this._setValue(r);
		}), this.on("finalize", () => {
			this.value || (this.value = t.defaultValue), this.value === void 0 && (this.value = "");
		});
	}
};
// node_modules/.pnpm/@clack+prompts@1.9.0/node_modules/@clack/prompts/dist/index.mjs
function isUnicodeSupported() {
	if (process$1.platform !== "win32") return process$1.env.TERM !== "linux";
	return Boolean(process$1.env.CI) || Boolean(process$1.env.WT_SESSION) || Boolean(process$1.env.TERMINUS_SUBLIME) || process$1.env.ConEmuTask === "{cmd::Cmder}" || process$1.env.TERM_PROGRAM === "Terminus-Sublime" || process$1.env.TERM_PROGRAM === "vscode" || process$1.env.TERM === "xterm-256color" || process$1.env.TERM === "alacritty" || process$1.env.TERMINAL_EMULATOR === "JetBrains-JediTerm";
}
var unicode = isUnicodeSupported();
var unicodeOr = (e, o) => unicode ? e : o;
var S_STEP_ACTIVE = unicodeOr("◆", "*");
var S_STEP_CANCEL = unicodeOr("■", "x");
var S_STEP_ERROR = unicodeOr("▲", "x");
var S_STEP_SUBMIT = unicodeOr("◇", "o");
var S_BAR_START = unicodeOr("┌", "T");
var S_BAR = unicodeOr("│", "|");
var S_BAR_END = unicodeOr("└", "—");
var S_RADIO_ACTIVE = unicodeOr("●", ">");
var S_RADIO_INACTIVE = unicodeOr("○", " ");
var S_CHECKBOX_ACTIVE = unicodeOr("◻", "[•]");
var S_CHECKBOX_SELECTED = unicodeOr("◼", "[+]");
var S_CHECKBOX_INACTIVE = unicodeOr("◻", "[ ]");
var S_BAR_H = unicodeOr("─", "-");
var S_CORNER_TOP_RIGHT = unicodeOr("╮", "+");
var S_CONNECT_LEFT = unicodeOr("├", "+");
var S_CORNER_BOTTOM_RIGHT = unicodeOr("╯", "+");
var S_CORNER_BOTTOM_LEFT = unicodeOr("╰", "+");
var S_INFO = unicodeOr("●", "•");
var S_SUCCESS = unicodeOr("◆", "*");
var S_WARN = unicodeOr("▲", "!");
var S_ERROR = unicodeOr("■", "x");
var symbol = (e) => {
	switch (e) {
		case "initial":
		case "active": return styleText("cyan", S_STEP_ACTIVE);
		case "cancel": return styleText("red", S_STEP_CANCEL);
		case "error": return styleText("yellow", S_STEP_ERROR);
		case "submit": return styleText("green", S_STEP_SUBMIT);
		case "validating": return styleText("dim", S_STEP_ACTIVE);
	}
};
var symbolBar = (e) => {
	switch (e) {
		case "initial":
		case "active": return styleText("cyan", S_BAR);
		case "cancel": return styleText("red", S_BAR);
		case "error": return styleText("yellow", S_BAR);
		case "submit": return styleText("green", S_BAR);
	}
};
function formatInstructionFooter(e, o, r) {
	const s = r ? `${styleText("cyan", S_BAR)}  ` : "", n = wrapTextWithPrefix(e, o.join(" • "), s).split(`
`);
	return r && n.push(styleText("cyan", S_BAR_END)), n;
}
var E$1 = (l, e, w, p, b, C = false) => {
	let r = e, O = 0;
	if (C) for (let i = p - 1; i >= w; i--) {
		const m = l[i];
		if (m && (r -= m.length), O++, r <= b) break;
	}
	else for (let i = w; i < p; i++) {
		const m = l[i];
		if (m && (r -= m.length), O++, r <= b) break;
	}
	return {
		lineCount: r,
		removals: O
	};
};
var limitOptions = ({ cursor: l, options: e, style: w, output: p = process.stdout, maxItems: b = Number.POSITIVE_INFINITY, columnPadding: C = 0, rowPadding: r = 4 }) => {
	const i = getColumns(p) - C, m = getRows(p), M = styleText("dim", "..."), v = Math.max(m - r, 0), a = Math.max(Math.min(b, v), 5);
	let f = 0;
	l >= a - 3 && (f = Math.max(Math.min(l - a + 3, e.length - a), 0));
	let d = a < e.length && f > 0, c = a < e.length && f + a < e.length;
	const I = Math.min(f + a, e.length), s = [];
	let g = 0;
	d && g++, c && g++;
	const T = f + (d ? 1 : 0), W = I - (c ? 1 : 0);
	for (let t = T; t < W; t++) {
		const n = e[t], h = wrapAnsi(n !== void 0 ? w(n, t === l) : "", i, {
			hard: true,
			trim: false
		}).split(`
`);
		s.push(h), g += h.length;
	}
	if (g > v) {
		let t = 0, n = 0, o = g;
		const h = l - T;
		let u = v;
		const L = () => E$1(s, o, 0, h, u), y = () => E$1(s, o, h + 1, s.length, u, true);
		d ? ({lineCount: o, removals: t} = L(), o > u && (c || (u -= 1), {lineCount: o, removals: n} = y())) : (c || (u -= 1), {lineCount: o, removals: n} = y(), o > u && (u -= 1, {lineCount: o, removals: t} = L())), t > 0 && (d = true, s.splice(0, t)), n > 0 && (c = true, s.splice(s.length - n, n));
	}
	const x = [];
	d && x.push(M);
	for (const t of s) for (const n of t) x.push(n);
	return c && x.push(M), x;
};
var confirm = (e) => {
	const a = e.active ?? "Yes", o = e.inactive ?? "No";
	return new r({
		active: a,
		inactive: o,
		signal: e.signal,
		input: e.input,
		output: e.output,
		initialValue: e.initialValue ?? true,
		render() {
			const i = e.withGuide ?? settings.withGuide, u = `${symbol(this.state)}  `, l = i ? `${styleText("gray", S_BAR)}  ` : "", f = wrapTextWithPrefix(e.output, e.message, l, u), s = `${i ? `${styleText("gray", S_BAR)}
` : ""}${f}
`, c = this.value ? a : o;
			switch (this.state) {
				case "submit": return `${s}${i ? `${styleText("gray", S_BAR)}  ` : ""}${styleText("dim", c)}`;
				case "cancel": return `${s}${i ? `${styleText("gray", S_BAR)}  ` : ""}${styleText(["strikethrough", "dim"], c)}${i ? `
${styleText("gray", S_BAR)}` : ""}`;
				default: {
					const r = i ? `${styleText("cyan", S_BAR)}  ` : "", g = i ? styleText("cyan", S_BAR_END) : "";
					return `${s}${r}${this.value ? `${styleText("green", S_RADIO_ACTIVE)} ${a}` : `${styleText("dim", S_RADIO_INACTIVE)} ${styleText("dim", a)}`}${e.vertical ? i ? `
${styleText("cyan", S_BAR)}  ` : `
` : ` ${styleText("dim", "/")} `}${this.value ? `${styleText("dim", S_RADIO_INACTIVE)} ${styleText("dim", o)}` : `${styleText("green", S_RADIO_ACTIVE)} ${o}`}
${g}
`;
				}
			}
		}
	}).prompt();
};
var MULTISELECT_INSTRUCTIONS = [
	`${styleText("dim", "↑/↓")} to navigate`,
	`${styleText("dim", "Space:")} select`,
	`${styleText("dim", "Enter:")} confirm`
];
var m = (n, u) => n.split(`
`).map((d) => u(d)).join(`
`);
var multiselect = (n) => {
	const u = (t, a) => {
		const r = t.label ?? String(t.value);
		return a === "disabled" ? `${styleText("gray", S_CHECKBOX_INACTIVE)} ${m(r, (o) => styleText(["strikethrough", "gray"], o))}${t.hint ? ` ${styleText("dim", `(${t.hint ?? "disabled"})`)}` : ""}` : a === "active" ? `${styleText("cyan", S_CHECKBOX_ACTIVE)} ${r}${t.hint ? ` ${styleText("dim", `(${t.hint})`)}` : ""}` : a === "selected" ? `${styleText("green", S_CHECKBOX_SELECTED)} ${m(r, (o) => styleText("dim", o))}${t.hint ? ` ${styleText("dim", `(${t.hint})`)}` : ""}` : a === "cancelled" ? `${m(r, (o) => styleText(["strikethrough", "dim"], o))}` : a === "active-selected" ? `${styleText("green", S_CHECKBOX_SELECTED)} ${r}${t.hint ? ` ${styleText("dim", `(${t.hint})`)}` : ""}` : a === "submitted" ? `${m(r, (o) => styleText("dim", o))}` : `${styleText("dim", S_CHECKBOX_INACTIVE)} ${m(r, (o) => styleText("dim", o))}`;
	}, d = n.required ?? true, x = n.showInstructions ?? true;
	return new a({
		options: n.options,
		signal: n.signal,
		input: n.input,
		output: n.output,
		initialValues: n.initialValues,
		required: d,
		cursorAt: n.cursorAt,
		validate(t) {
			if (d && (t === void 0 || t.length === 0)) return `Please select at least one option.
${styleText("reset", styleText("dim", `Press ${styleText([
				"gray",
				"bgWhite",
				"inverse"
			], " space ")} to select, ${styleText("gray", styleText("bgWhite", styleText("inverse", " enter ")))} to submit`))}`;
		},
		render() {
			const t = n.withGuide ?? settings.withGuide, a = wrapTextWithPrefix(n.output, n.message, t ? `${symbolBar(this.state)}  ` : "", `${symbol(this.state)}  `), r = `${t ? `${styleText("gray", S_BAR)}
` : ""}${a}
`, o = this.value ?? [], g = (i, l) => {
				if (i.disabled) return u(i, "disabled");
				const s = o.includes(i.value);
				return l && s ? u(i, "active-selected") : s ? u(i, "selected") : u(i, l ? "active" : "inactive");
			};
			switch (this.state) {
				case "submit": {
					const i = this.options.filter(({ value: s }) => o.includes(s)).map((s) => u(s, "submitted")).join(styleText("dim", ", ")) || styleText("dim", "none");
					return `${r}${wrapTextWithPrefix(n.output, i, t ? `${styleText("gray", S_BAR)}  ` : "")}`;
				}
				case "cancel": {
					const i = this.options.filter(({ value: s }) => o.includes(s)).map((s) => u(s, "cancelled")).join(styleText("dim", ", "));
					if (i.trim() === "") return `${r}${styleText("gray", S_BAR)}`;
					return `${r}${wrapTextWithPrefix(n.output, i, t ? `${styleText("gray", S_BAR)}  ` : "")}${t ? `
${styleText("gray", S_BAR)}` : ""}`;
				}
				case "error": {
					const i = t ? `${styleText("yellow", S_BAR)}  ` : "", l = this.error.split(`
`).map(($, v) => v === 0 ? `${t ? `${styleText("yellow", S_BAR_END)}  ` : ""}${styleText("yellow", $)}` : `   ${$}`).join(`
`), s = r.split(`
`).length, h = l.split(`
`).length + 1;
					return `${r}${i}${limitOptions({
						output: n.output,
						options: this.options,
						cursor: this.cursor,
						maxItems: n.maxItems,
						columnPadding: i.length,
						rowPadding: s + h,
						style: g
					}).join(`
${i}`)}
${l}
`;
				}
				default: {
					const i = t ? `${styleText("cyan", S_BAR)}  ` : "", l = r.split(`
`).length, s = x ? formatInstructionFooter(n.output, MULTISELECT_INSTRUCTIONS, t) : t ? [styleText("cyan", S_BAR_END)] : [], h = s.join(`
`), $ = s.length + 1;
					return `${r}${i}${limitOptions({
						output: n.output,
						options: this.options,
						cursor: this.cursor,
						maxItems: n.maxItems,
						columnPadding: i.length,
						rowPadding: l + $,
						style: g
					}).join(`
${i}`)}
${h}
`;
				}
			}
		}
	}).prompt();
};
var log = {
	message: (s = [], { symbol: e = styleText("gray", S_BAR), secondarySymbol: r = styleText("gray", S_BAR), output: m = process.stdout, spacing: l = 1, withGuide: c } = {}) => {
		const t = [], o = c ?? settings.withGuide, f = o ? r : "", O = o ? `${e}  ` : "", u = o ? `${r}  ` : "";
		for (let i = 0; i < l; i++) t.push(f);
		const g = Array.isArray(s) ? s : s.split(`
`);
		if (g.length > 0) {
			const [i, ...y] = g;
			i.length > 0 ? t.push(`${O}${i}`) : t.push(o ? e : "");
			for (const p of y) p.length > 0 ? t.push(`${u}${p}`) : t.push(o ? r : "");
		}
		m.write(`${t.join(`
`)}
`);
	},
	info: (s, e) => {
		log.message(s, {
			...e,
			symbol: styleText("blue", S_INFO)
		});
	},
	success: (s, e) => {
		log.message(s, {
			...e,
			symbol: styleText("green", S_SUCCESS)
		});
	},
	step: (s, e) => {
		log.message(s, {
			...e,
			symbol: styleText("green", S_STEP_SUBMIT)
		});
	},
	warn: (s, e) => {
		log.message(s, {
			...e,
			symbol: styleText("yellow", S_WARN)
		});
	},
	/** alias for `log.warn()`. */
	warning: (s, e) => {
		log.warn(s, e);
	},
	error: (s, e) => {
		log.message(s, {
			...e,
			symbol: styleText("red", S_ERROR)
		});
	}
};
var cancel = (o = "", t) => {
	const i = t?.output ?? process.stdout, e = t?.withGuide ?? settings.withGuide ? `${styleText("gray", S_BAR_END)}  ` : "";
	i.write(`${e}${styleText("red", o)}

`);
};
var intro = (o = "", t) => {
	const i = t?.output ?? process.stdout, e = t?.withGuide ?? settings.withGuide ? `${styleText("gray", S_BAR_START)}  ` : "";
	i.write(`${e}${o}
`);
};
var outro = (o = "", t) => {
	const i = t?.output ?? process.stdout, e = t?.withGuide ?? settings.withGuide ? `${styleText("gray", S_BAR)}
${styleText("gray", S_BAR_END)}  ` : "";
	i.write(`${e}${o}

`);
};
var W = (o) => o;
var C = (o, e, s) => {
	const a = {
		hard: true,
		trim: false
	}, i = wrapAnsi(o, e, a).split(`
`), c = i.reduce((n, t) => Math.max(fastStringWidth(t), n), 0);
	return wrapAnsi(o, e - (i.map(s).reduce((n, t) => Math.max(fastStringWidth(t), n), 0) - c), a);
};
var note = (o = "", e = "", s) => {
	const a = s?.output ?? process$1.stdout, i = s?.withGuide ?? settings.withGuide, c = s?.format ?? W, g = [
		"",
		...C(o, getColumns(a) - 6, c).split(`
`).map(c),
		""
	], n = fastStringWidth(e), t = Math.max(g.reduce((m, F) => {
		const O = fastStringWidth(F);
		return O > m ? O : m;
	}, 0), n) + 2, h = g.map((m) => `${styleText("gray", S_BAR)}  ${m}${" ".repeat(t - fastStringWidth(m))}${styleText("gray", S_BAR)}`).join(`
`), T = i ? `${styleText("gray", S_BAR)}
` : "", l$1 = i ? S_CONNECT_LEFT : S_CORNER_BOTTOM_LEFT;
	a.write(`${T}${styleText("green", S_STEP_SUBMIT)}  ${styleText("reset", e)} ${styleText("gray", S_BAR_H.repeat(Math.max(t - n - 1, 1)) + S_CORNER_TOP_RIGHT)}
${h}
${styleText("gray", l$1 + S_BAR_H.repeat(t + 2) + S_CORNER_BOTTOM_RIGHT)}
`);
};
var SELECT_INSTRUCTIONS = [`${styleText("dim", "↑/↓")} to navigate`, `${styleText("dim", "Enter:")} confirm`];
var c = (t, o) => t.includes(`
`) ? t.split(`
`).map((d) => o(d)).join(`
`) : o(t);
var select = (t) => {
	const o = (n, m) => {
		if (n === void 0) return "";
		const s = n.label ?? String(n.value);
		switch (m) {
			case "disabled": return `${styleText("gray", S_RADIO_INACTIVE)} ${c(s, (i) => styleText("gray", i))}${n.hint ? ` ${styleText("dim", `(${n.hint ?? "disabled"})`)}` : ""}`;
			case "selected": return `${c(s, (i) => styleText("dim", i))}`;
			case "active": return `${styleText("green", S_RADIO_ACTIVE)} ${s}${n.hint ? ` ${styleText("dim", `(${n.hint})`)}` : ""}`;
			case "cancelled": return `${c(s, (i) => styleText(["strikethrough", "dim"], i))}`;
			default: return `${styleText("dim", S_RADIO_INACTIVE)} ${c(s, (i) => styleText("dim", i))}`;
		}
	}, d = t.showInstructions ?? true;
	return new n$1({
		options: t.options,
		signal: t.signal,
		input: t.input,
		output: t.output,
		initialValue: t.initialValue,
		render() {
			const n = t.withGuide ?? settings.withGuide, m = `${symbol(this.state)}  `, s = `${symbolBar(this.state)}  `, i = wrapTextWithPrefix(t.output, t.message, s, m), u = `${n ? `${styleText("gray", S_BAR)}
` : ""}${i}
`;
			switch (this.state) {
				case "submit": {
					const r = n ? `${styleText("gray", S_BAR)}  ` : "";
					return `${u}${wrapTextWithPrefix(t.output, o(this.options[this.cursor], "selected"), r)}`;
				}
				case "cancel": {
					const r = n ? `${styleText("gray", S_BAR)}  ` : "";
					return `${u}${wrapTextWithPrefix(t.output, o(this.options[this.cursor], "cancelled"), r)}${n ? `
${styleText("gray", S_BAR)}` : ""}`;
				}
				default: {
					const r = n ? `${styleText("cyan", S_BAR)}  ` : "", a = u.split(`
`).length, p = d ? formatInstructionFooter(t.output, SELECT_INSTRUCTIONS, n) : n ? [styleText("cyan", S_BAR_END)] : [], f = p.join(`
`), b = p.length + 1;
					return `${u}${r}${limitOptions({
						output: t.output,
						cursor: this.cursor,
						options: this.options,
						maxItems: t.maxItems,
						columnPadding: r.length,
						rowPadding: a + b,
						style: (g, x) => o(g, g.disabled ? "disabled" : x ? "active" : "inactive")
					}).join(`
${r}`)}
${f}
`;
				}
			}
		}
	}).prompt();
};
`${styleText("gray", S_BAR)}`;
var text = (t) => new n({
	validate: t.validate,
	placeholder: t.placeholder,
	defaultValue: t.defaultValue,
	initialValue: t.initialValue,
	output: t.output,
	signal: t.signal,
	input: t.input,
	render() {
		const r = t?.withGuide ?? settings.withGuide, l = `${`${r ? `${styleText("gray", S_BAR)}
` : ""}${symbol(this.state)}  `}${t.message}
`, d = t.placeholder && t.placeholder.length > 0 ? styleText("inverse", t.placeholder[0]) + styleText("dim", t.placeholder.slice(1)) : styleText(["inverse", "hidden"], "_"), o = this.userInput ? this.userInputWithCursor : d, s = this.value ?? "";
		switch (this.state) {
			case "validating": {
				const n = r ? `${styleText("cyan", S_BAR)}  ` : "", i = r ? styleText("cyan", S_BAR_END) : "";
				return `${l}${n}${styleText("dim", o)}
${i}  ${styleText("dim", "Validating...")}
`;
			}
			case "error": {
				const n = this.error ? `  ${styleText("yellow", this.error)}` : "", i = r ? `${styleText("yellow", S_BAR)}  ` : "", c = r ? styleText("yellow", S_BAR_END) : "";
				return `${l.trim()}
${i}${o}
${c}${n}
`;
			}
			case "submit": {
				const n = s ? `${r ? "  " : ""}${styleText("dim", s)}` : "";
				return `${l}${r ? styleText("gray", S_BAR) : ""}${n}`;
			}
			case "cancel": {
				const n = s ? `  ${styleText(["strikethrough", "dim"], s)}` : "", i = r ? styleText("gray", S_BAR) : "";
				return `${l}${i}${n}${s.trim() ? `
${i}` : ""}`;
			}
			default: return `${l}${r ? `${styleText("cyan", S_BAR)}  ` : ""}${o}
${r ? styleText("cyan", S_BAR_END) : ""}
`;
		}
	}
}).prompt();
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/clipboard.ts
function candidates() {
	if (process.platform === "darwin") return [["pbcopy", []]];
	if (process.platform === "win32") return [["clip", []]];
	return [
		...process.env["WAYLAND_DISPLAY"] ? [["wl-copy", []]] : [],
		["xclip", ["-selection", "clipboard"]],
		["xsel", ["--clipboard", "--input"]]
	];
}
function run(command, args, text) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { stdio: [
			"pipe",
			"ignore",
			"ignore"
		] });
		const timer = setTimeout(() => {
			child.kill();
			resolve(false);
		}, 2e3);
		child.on("error", () => {
			clearTimeout(timer);
			resolve(false);
		});
		child.on("exit", (code) => {
			clearTimeout(timer);
			resolve(code === 0);
		});
		child.stdin.on("error", () => {});
		child.stdin.end(text);
	});
}
async function copyToClipboard(text) {
	if (process.env["TRACEHUB_TEST"] !== void 0 || process.env["VITEST"] !== void 0) return false;
	for (const [command, args] of candidates()) if (await run(command, args, text)) return true;
	return false;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/ui.ts
var paint = (style) => (text) => text.split("\n").map((line) => styleText(style, line)).join("\n");
var bold = paint("bold");
var dim = paint("dim");
var accent = paint("cyan");
var good = paint("green");
var bad = paint("red");
var S_DONE = unicodeOr("✓", "√");
var S_STEP = unicodeOr("●", "*");
var S_SKIP = unicodeOr("–", "-");
var FRAMES = unicodeOr("◒◐◓◑", "-\\|/").split("");
function title(command) {
	const badge = styleText(["bgCyan", "black"], " tracehub ");
	return badge === " tracehub " ? `tracehub ${command}` : `${badge} ${bold(command)}`;
}
function step(n, of, name, io) {
	log.message(`${dim(`Step ${n} of ${of} ·`)} ${bold(name)}`, {
		...io,
		symbol: accent(S_STEP)
	});
}
function done(message, io, spacing = 1) {
	log.message(message, {
		...io,
		symbol: good(S_DONE),
		spacing
	});
}
function skipped(message, io) {
	log.message(dim(message), {
		...io,
		symbol: dim(S_SKIP)
	});
}
function rows(entries) {
	const width = Math.max(...entries.map(([label]) => label.length));
	return entries.map(([label, value]) => `${dim(label.padEnd(width))}  ${value}`).join("\n");
}
function tilde(path) {
	const home = homedir();
	return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}
var plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
var Stopped = class extends Error {
	constructor() {
		super("stopped");
	}
};
async function waiting(message, work, io) {
	const output = io.output ?? process.stdout;
	const input = io.input ?? process.stdin;
	const animate = output.isTTY === true;
	const abort = new AbortController();
	let stop = () => {};
	const stopped = new Promise((_, reject) => {
		stop = () => {
			abort.abort();
			reject(new Stopped());
		};
	});
	stopped.catch(() => {});
	const onKey = (chunk) => {
		const key = String(chunk);
		if (key.includes("") || key === "\x1B") stop();
	};
	const raw = input.isTTY === true && !input.isRaw;
	if (raw) input.setRawMode(true);
	input.on("data", onKey);
	input.resume();
	let frame = 0;
	let drawn = false;
	const line = () => `${accent(FRAMES[frame++ % FRAMES.length])}  ${message} ${dim("(Ctrl-C to stop)")}`;
	const draw = () => {
		if (!drawn) {
			output.write(`${styleText("gray", S_BAR)}\n`);
			drawn = true;
			if (!animate) {
				output.write(`${line()}\n`);
				return;
			}
			output.write("\x1B[?25l");
		}
		if (animate) output.write(`\r\x1b[2K${line()}`);
	};
	const late = setTimeout(draw, 200);
	const timer = animate ? setInterval(() => drawn && draw(), 100) : void 0;
	const clear = () => {
		clearTimeout(late);
		clearInterval(timer);
		input.off("data", onKey);
		input.pause();
		if (raw) input.setRawMode(false);
		if (drawn && animate) output.write(abort.signal.aborted ? "\r\x1B[2K\x1B[?25h" : "\r\x1B[2K\x1B[1A\x1B[2K\r\x1B[?25h");
	};
	try {
		return await Promise.race([work(abort.signal), stopped]);
	} finally {
		clear();
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/signin.ts
function browserCommand(url) {
	if (process.platform === "darwin") return ["open", [url]];
	if (process.platform === "win32") return ["cmd", [
		"/c",
		"start",
		"",
		url
	]];
	return ["xdg-open", [url]];
}
function openInBrowser(url) {
	const [cmd, args] = browserCommand(url);
	spawn(cmd, args, {
		detached: true,
		stdio: "ignore"
	}).on("error", () => {}).unref();
}
function loginFailure(err) {
	if (!(err instanceof GitHubRefusal)) return err.message;
	if (err.code === "access_denied") return "The sign-in was cancelled in the browser.";
	if (err.code === "expired_token") return "The code expired before it was confirmed.";
	return `GitHub refused the sign-in: ${err.message}`;
}
async function signIn(options) {
	const io = options.streams ?? {};
	const github = githubClient(process.env, options.fetchFn);
	let device;
	try {
		device = await waiting("Asking GitHub for a code", () => startDeviceLogin(github), io);
	} catch (err) {
		if (err instanceof Stopped) throw err;
		throw new Error(`Couldn't reach GitHub to start the sign-in: ${loginFailure(err)}`);
	}
	const code = styleText(["bold", "inverse"], ` ${device.userCode} `);
	log.message([`Your one-time code   ${code === ` ${device.userCode} ` ? bold(device.userCode) : code}`, dim(`Enter it at ${device.verificationUri}`)].join("\n"), {
		...io,
		symbol: accent("●")
	});
	if (isCancel(await text({
		...io,
		message: "Press Enter to copy the code and open GitHub",
		placeholder: "Enter ↵",
		defaultValue: ""
	}))) throw new Stopped();
	if (await (options.copy ?? copyToClipboard)(device.userCode)) done("Code copied", io, 0);
	else log.message(dim("No clipboard here: type the code above on that page."), {
		...io,
		spacing: 0
	});
	(options.openBrowser ?? openInBrowser)(device.verificationUri);
	let auth;
	try {
		auth = await waiting("Waiting for you to authorize tracehub in the browser", async (signal) => {
			const pause = (ms) => new Promise((resolve, reject) => {
				if (signal.aborted) return reject(new Stopped());
				const timer = setTimeout(resolve, ms);
				signal.addEventListener("abort", () => {
					clearTimeout(timer);
					reject(new Stopped());
				});
			});
			const tokens = await awaitTokens(github, device, pause);
			return {
				login: await loginOf(github, tokens.accessToken),
				...tokens
			};
		}, io);
	} catch (err) {
		if (err instanceof Stopped) throw err;
		throw new Error(loginFailure(err));
	}
	writeAuth(auth);
	return auth;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/setup.ts
var STEPS = 4;
async function answer(prompt) {
	const value = await prompt;
	if (isCancel(value)) throw new Stopped();
	return value;
}
async function cmdSetup(args, cwd, options = {}) {
	const host = args.flags["host"];
	if (args.positional.length > 1 || host === true || Object.keys(args.flags).some((flag) => flag !== "host")) throw usageError("setup", args);
	if (host !== void 0) options = {
		...options,
		host
	};
	requireTerminal("setup", options.interactive);
	const io = options.streams ?? {};
	const progress = {
		account: "",
		rules: "",
		hooks: ""
	};
	const saved = () => [
		progress.account,
		progress.rules,
		progress.hooks
	].filter(Boolean).join(", ");
	intro(title("setup"), io);
	log.message(dim("Link the coding-agent sessions behind your commits to your pull requests.\nFour short steps; each is saved as you go."), io);
	try {
		const account = await accountStep(io, options);
		progress.account = `account (${account ?? "not signed in"})`;
		const rules = await rulesStep(io, cwd, () => {
			progress.rules = "your rule changes";
			markPending();
		});
		progress.rules = "permission rules";
		const registry = await registerRules(io, options);
		const hooks = await hooksStep(io, cwd);
		progress.hooks = `Git hooks (${hooks})`;
		summary(io, account, rules, hooks, registry, await skillStep(io));
	} catch (err) {
		if (err instanceof Stopped) {
			cancel(saved() ? `Setup stopped. Saved: ${saved()}.\n   Run tracehub setup again to pick up from here.` : "Setup stopped. Nothing was changed.", io);
			return;
		}
		log.error(err.message, io);
		cancel(saved() ? `Setup stopped. Saved: ${saved()}.` : "Setup stopped. Nothing was changed.", io);
		throw new Reported(err.message);
	}
}
async function accountStep(io, options) {
	step(1, STEPS, "Account", io);
	const host = await hostStep(io, options.host);
	let auth = readAuth();
	if (auth && isExpired(auth)) {
		log.warn(`Your sign-in as ${auth.login} expired. Sign in again.`, io);
		auth = void 0;
	} else if (auth) {
		const current = auth;
		try {
			auth = await waiting("Checking your GitHub sign-in", () => freshAuth(current, process.env, options.fetchFn), io);
		} catch (err) {
			if (err instanceof Stopped || readAuth()) throw err;
			log.warn(err.message, io);
			auth = void 0;
		}
	}
	if (await answer(auth ? select({
		...io,
		message: `Signed in to GitHub as ${bold(auth.login)}`,
		options: [{
			value: "keep",
			label: `Keep ${auth.login}`
		}, {
			value: "switch",
			label: "Use another GitHub account",
			hint: "signs in again in the browser"
		}]
	}) : select({
		...io,
		message: "Sign in to GitHub",
		options: [{
			value: "switch",
			label: "Sign in with GitHub",
			hint: "opens your browser"
		}, {
			value: "keep",
			label: "Skip for now",
			hint: "nothing uploads until you sign in"
		}]
	})) === "keep") {
		if (host && auth) await appHostSignIn(io, options, host);
		return auth?.login;
	}
	if (auth) log.info("GitHub signs in whichever account your browser uses;\nswitch accounts on github.com first.", io);
	const signed = await signIn({
		streams: io,
		...options.fetchFn ? { fetchFn: options.fetchFn } : {},
		...options.openBrowser ? { openBrowser: options.openBrowser } : {},
		...options.copy ? { copy: options.copy } : {}
	});
	done(`Signed in as ${bold(signed.login)}`, io);
	if (host) await appHostSignIn(io, options, host);
	return signed.login;
}
async function hostStep(io, given) {
	if (process.env["TRACEHUB_URL"]) {
		log.info(`${ENV_TRACEHUB} picks the host: ${tracehubUrl()}`, io);
		return;
	}
	const saved = savedHost();
	const parsed = parseHostUrl(given ?? await answer(text({
		...io,
		message: "TraceHub host",
		placeholder: `${saved ?? "https://assisted-by.aui.dev"} (Enter keeps it)`,
		defaultValue: saved ?? "https://assisted-by.aui.dev",
		validate: (value) => {
			if (!value?.trim()) return void 0;
			const parsed = parseHostUrl(value);
			return "error" in parsed ? parsed.error : void 0;
		}
	})));
	if ("error" in parsed) throw new Error(parsed.error);
	if (parsed.app) parsed.url = await resolveHost(parsed.url);
	saveHost(parsed.app ? parsed.url : void 0);
	done(parsed.app ? `Traces go to your own host, ${bold(parsed.url)}` : "Traces go to the hosted TraceHub", io, 0);
	if (parsed.app) log.info("GitHub sign-in still checks which repositories you may upload from;\nappOS signs you in to the host.", io);
	return parsed.app ? parsed.url : void 0;
}
async function appHostSignIn(io, options, host) {
	if (readHostTokens(host)) try {
		await hostAccessToken(host, options.fetchFn);
		done(`Signed in to ${bold(host)}`, io, 0);
		return;
	} catch {}
	const open = options.openBrowser ?? openInBrowser;
	await waiting("Allow tracehub in appOS, in your browser", () => signInToHost(host, {
		...options.fetchFn ? { fetchFn: options.fetchFn } : {},
		openBrowser: (url) => {
			log.message(dim(`If no browser opens, visit:\n${url}`), io);
			open(url);
		}
	}), io);
	done(`Signed in to ${bold(host)}`, io, 0);
}
var SHARING = [
	"· The whole agent conversation, and the changes you push",
	"· Visible to the repository's maintainers (write, maintain or admin)",
	"· Tool calls stay visible to you only",
	"· Secrets are redacted on a best-effort basis: keep private work",
	"  in a separate agent session"
].join("\n");
var kindOf = (rule) => rule.kind === "organization" ? "all repositories" : "repository";
function ruleList(rules) {
	if (!rules.length) return dim("None yet: nothing uploads until you allow an\norganization or a repository.");
	const width = Math.max(...rules.map((rule) => rule.scope.length));
	return rules.map((rule) => `${rule.scope.padEnd(width)}  ${dim(kindOf(rule))}${rule.upload ? "" : `  ${bad("declined")}`}`).join("\n");
}
async function rulesStep(io, cwd, changed) {
	step(2, STEPS, "Permission rules", io);
	log.message(dim("Sessions upload only for the organizations and repositories you allow."), io);
	const file = consentFile();
	let store = readConsent(file);
	const ignored = ignoredRules(store);
	if (ignored.length) {
		store = removeConsent(store, ignored);
		writeConsent(file, store);
		changed();
		log.warn(`Removed ${ignored.map((key) => key === "github.com/*" ? "the consent for every GitHub repository" : `"${key}"`).join(", ")}:\na rule is for one organization or one repository. Add the ones you want.`, io);
	}
	let shown = false;
	for (;;) {
		const rules = consentRules(store);
		if (!shown) note(ruleList(rules), "Your rules", io);
		shown = true;
		const action = await answer(select({
			...io,
			message: "Change the permission rules?",
			initialValue: rules.length ? "done" : "add",
			options: [
				{
					value: "add",
					label: "Allow an organization or repository"
				},
				...rules.length ? [{
					value: "revoke",
					label: "Revoke rules"
				}] : [],
				{
					value: "done",
					label: "Continue",
					hint: rules.length ? "to Git hooks" : "without a rule, nothing uploads"
				}
			]
		}));
		if (action === "done") return rules;
		if (action === "revoke") {
			const revoked = await answer(multiselect({
				...io,
				message: "Revoke which rules?",
				options: rules.map((rule) => ({
					value: rule.key,
					label: rule.scope,
					hint: rule.upload ? kindOf(rule) : `${kindOf(rule)}, declined`
				})),
				required: false
			}));
			if (revoked.length) {
				store = removeConsent(store, revoked);
				writeConsent(file, store);
				changed();
				done(`Revoked ${plural(revoked.length, "rule")}`, io);
				shown = false;
			} else skipped("Nothing revoked", io);
			continue;
		}
		const key = await chooseScope(io, cwd, rules);
		const scope = key.slice(11).replace(/\/\*$/, "");
		const organization = key.endsWith("/*");
		note(SHARING, "What an upload shares", io);
		if (await answer(confirm({
			...io,
			message: `Allow uploads for ${bold(scope)}${organization ? dim(" (all repositories)") : ""}?`,
			initialValue: false
		}))) {
			store = setConsent(store, key, true);
			writeConsent(file, store);
			changed();
			done(`Allowed ${bold(scope)}`, io);
			shown = false;
		} else skipped("No rule added", io);
	}
}
async function registerRules(io, options) {
	const store = readConsent(consentFile());
	if (currentHost().app) return "nothing";
	const auth = readAuth();
	if (!auth || isExpired(auth)) {
		if (!registrationPending(store)) return "nothing";
		markPending();
		log.info("Sign in so TraceHub can register your consent. Your rules work\nhere either way.", io);
		return "signed out";
	}
	try {
		await waiting("Registering your consent with TraceHub", (signal) => registerConsent(tracehubUrl(), auth.accessToken, store, {
			signal,
			...options.fetchFn ? { fetchFn: options.fetchFn } : {}
		}), io);
	} catch (err) {
		if (err instanceof Stopped) throw err;
		log.warn(`Couldn't register your consent with TraceHub (${reason(err)}).\nYour rules are saved here; they're sent on your next push or setup.`, io);
		return "pending";
	}
	done(consentRules(store).length ? "Registered your consent with TraceHub" : "TraceHub knows this machine has no rules", io);
	return "registered";
}
function typedScope(value) {
	const typed = value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com[/:]/i, "").replace(/^git@github\.com:/i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
	if (!typed) return { error: "Type an organization, like acme, or a repository, like acme/web." };
	if (typed.includes("*")) return { error: "No wildcards: type just the organization to allow all its repositories." };
	const [owner, repo, ...rest] = typed.split("/");
	if (rest.length) return { error: "Use owner or owner/repo, with at most one slash." };
	if (!/^[a-z0-9-]+$/i.test(owner ?? "")) return { error: `"${owner}" isn't a GitHub owner: letters, digits and hyphens only.` };
	const key = scopeKey(typed);
	if (!key || repo === "") return { error: `"${repo}" isn't a valid repository name.` };
	return { key };
}
async function chooseScope(io, cwd, rules) {
	const allowed = new Set(rules.filter((rule) => rule.upload).map((rule) => rule.key));
	const origin = originUrl(cwd);
	const repo = origin ? consentScope(origin) : void 0;
	const owner = repo?.split("/")[1];
	const org = owner && `github.com/${owner}/*`;
	const suggestions = repo && org ? [{
		value: repo,
		label: repo.slice(11),
		hint: "this repository"
	}, {
		value: org,
		label: owner,
		hint: `every repository in ${owner}, now and later`
	}].filter((option) => !allowed.has(option.value) && !(option.value === repo && allowed.has(org))) : [];
	const picked = suggestions.length ? await answer(select({
		...io,
		message: "Allow uploads for",
		options: [...suggestions, {
			value: "other",
			label: "Another organization or repository…"
		}]
	})) : "other";
	if (picked !== "other") return picked;
	return typedScope(await answer(text({
		...io,
		message: "Organization or repository",
		placeholder: "owner, or owner/repo",
		validate: (value) => {
			const result = typedScope(value ?? "");
			return "error" in result ? result.error : void 0;
		}
	}))).key;
}
var HOOKS = [
	rows([["prepare-commit-msg", "marks commits made with an agent (Assisted-by)"], ["pre-push", "uploads their sessions, redacted, as you push"]]),
	"",
	"They run in every repository, and only act where a rule allows.",
	"Your own hooks still run; a hook never blocks a commit or push.",
	`Skip them once with ${bold("TRACEHUB=0")}, e.g. TRACEHUB=0 git push.`
].join("\n");
var hooksRunner = (io, cwd) => waiting("Installing tracehub for the hooks", () => setupRunner(cwd), io);
async function hooksStep(io, cwd) {
	step(3, STEPS, "Git hooks", io);
	note(HOOKS, "What the hooks do", io);
	const local = tryGit([
		"config",
		"--local",
		"core.hooksPath"
	], { cwd });
	if (local && !configHooksSupported(cwd)) log.warn(`This repository sets its own core.hooksPath (${local}, Husky does),\nso global hooks don't run here; Git 2.54 or newer runs them too.`, io);
	const directory = join(configDir(), "hooks");
	try {
		if (hasGlobalHooks(directory, cwd)) {
			if (await answer(select({
				...io,
				message: "The global Git hooks are installed",
				options: [{
					value: "keep",
					label: "Keep them"
				}, {
					value: "remove",
					label: "Remove them",
					hint: "restores your previous hooks setting"
				}]
			})) === "remove") {
				removeGlobalHooks(directory, cwd);
				done("Removed the global Git hooks", io);
				return "removed";
			}
			if (installGlobalHooks(directory, cwd, process.env, await hooksRunner(io, cwd)) === "updated") {
				done("Updated the hooks to run this tracehub", io);
				return "updated";
			}
			return "installed";
		}
		if (!await answer(confirm({
			...io,
			message: "Install the global Git hooks?",
			initialValue: true
		}))) {
			skipped("Hooks not installed", io);
			return "not installed";
		}
		installGlobalHooks(directory, cwd, process.env, await hooksRunner(io, cwd));
		done(`Installed the global Git hooks ${dim(`in ${tilde(directory)}`)}`, io);
		return "installed";
	} catch (err) {
		if (err instanceof Stopped) throw err;
		log.error(`Couldn't change the Git hooks, so they were left as they are:\n${err.message}`, io);
		return "unchanged";
	}
}
var listed = (items) => items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0] ?? "";
async function skillStep(io) {
	step(4, STEPS, "Agent skill", io);
	const skills = agentSkills();
	note("Teach Claude Code and Codex when and how to use tracehub.\nThe optional skill lists the commands and updates with tracehub.\nIt is installed only for agents whose directory already exists.", "What the skill does", io);
	for (const skill of skills.filter((skill) => skill.state === "foreign")) log.warn(`Kept your own skill at ${tilde(skill.file)}.`, io);
	const installed = skills.filter((skill) => skill.state === "installed");
	const targets = installed.length ? installed : skills.filter((skill) => skill.state === "available");
	if (!targets.length) {
		skipped("No agent directory available for the skill", io);
		return "not installed";
	}
	const names = listed(targets.map((skill) => skill.agent));
	if (installed.length) {
		if (await answer(select({
			...io,
			message: `The tracehub skill is installed for ${names}`,
			options: [{
				value: "keep",
				label: "Keep it",
				hint: "updates it to this version"
			}, {
				value: "remove",
				label: "Remove it"
			}]
		})) === "remove") {
			for (const skill of targets) removeAgentSkill(skill.file);
			done(`Removed the tracehub skill for ${names}`, io);
			return "removed";
		}
	} else if (!await answer(confirm({
		...io,
		message: `Install the tracehub skill for ${names}?`,
		initialValue: true
	}))) {
		skipped("Agent skill not installed", io);
		return "not installed";
	}
	for (const skill of targets) writeAgentSkill(skill.file);
	done(`${installed.length ? "Updated" : "Installed"} the tracehub skill for ${names}`, io);
	return `installed for ${names}`;
}
function summary(io, account, rules, hooks, registry, skill) {
	const allowed = rules.filter((rule) => rule.upload);
	const hooksOn = hooks === "installed" || hooks === "updated";
	note(rows([
		["Account", account ?? dim("not signed in")],
		["Uploads", allowed.length ? allowed.map((rule) => rule.kind === "organization" ? `${rule.scope} ${dim("(all repos)")}` : rule.scope).join(", ") : dim("none")],
		...allowed.length || registry === "pending" ? [["TraceHub", {
			registered: "consent registered",
			pending: dim("consent not registered yet; sent on your next push"),
			"signed out": dim("consent not registered; sign in"),
			nothing: dim("consent not registered")
		}[registry]]] : [],
		["Git hooks", {
			installed: `installed ${dim(tilde(join(configDir(), "hooks")))}`,
			updated: `updated ${dim(tilde(join(configDir(), "hooks")))}`,
			removed: "removed",
			"not installed": dim("not installed"),
			unchanged: dim("left as they were")
		}[hooks]],
		["Agent skill", skill]
	]), "Summary", io);
	const missing = [
		...account ? [] : ["sign in"],
		...allowed.length ? [] : ["allow an organization or repository"],
		...hooksOn ? [] : ["install the Git hooks"]
	];
	if (!missing.length) {
		outro(`You're all set. Commit and push as usual: commits made with an agent\n   get an Assisted-by link, and their sessions upload when you push.`, io);
		return;
	}
	outro(`Saved. Nothing uploads until you ${listed(missing)}:\n   run tracehub setup again when you're ready.`, io);
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/uninstall.ts
async function cmdUninstall(args, cwd, options = {}) {
	if (args.positional.length > 1 || Object.keys(args.flags).length) throw usageError("uninstall", args);
	requireTerminal("uninstall", options.interactive);
	const io = options.streams ?? {};
	const ask = async (message) => {
		const value = await confirm({
			...io,
			message,
			initialValue: false
		});
		if (isCancel(value)) throw new Stopped();
		return value;
	};
	intro(title("uninstall"), io);
	const hooks = join(configDir(), "hooks");
	const hooksInstalled = existsSync(join(hooks, "tracehub.json"));
	const skills = agentSkills().filter((skill) => skill.state === "installed");
	const rules = consentRules(readConsent(consentFile()));
	const login = readAuth()?.login;
	const git = gitDir(cwd);
	const state = git && join(git, "tracehub");
	const hasState = !!state && existsSync(state);
	const hasDeny = existsSync(denyFile());
	const managed = [
		"versions",
		"current",
		"update.json",
		"update.lock"
	].map((name) => join(configDir(), name)).filter((file) => lstatSync(file, { throwIfNoEntry: false }));
	if (!hooksInstalled && !skills.length && !rules.length && !login && !hasDeny && !hasState && !managed.length) {
		outro("Nothing to remove: tracehub isn't set up on this machine.", io);
		return;
	}
	const removes = [];
	for (const skill of skills) removes.push([`${skill.agent} skill`, tilde(skill.file)]);
	if (hooksInstalled) removes.push(["Git hooks", `${tilde(hooks)}, restoring your previous hooks setting`]);
	if (rules.length) removes.push(["Rules", `${plural(rules.length, "permission rule")} (${rules.map((rule) => rule.scope).join(", ")})`]);
	if (login) removes.push(["Sign-in", `GitHub account ${login}`]);
	if (managed.length) removes.push(["Managed install", `${managed.map((file) => basename(file)).join(", ")} (${tilde(configDir())})`]);
	let stage = "Nothing was changed.";
	try {
		if (removes.length) {
			note(`${rows(removes)}\n\n${dim("You'll be asked about your deny list and this repository's\ntrace state. Other repositories keep their .git/tracehub.")}`, "This removes", io);
			if (!await ask("Uninstall tracehub?")) {
				cancel("Nothing was changed.", io);
				return;
			}
		}
		let failure;
		if (hooksInstalled) try {
			removeGlobalHooks(hooks, cwd);
			rmdirSync(hooks);
			done("Removed the global Git hooks", io);
		} catch (err) {
			failure = `The global Git hooks were not removed: ${err.message}`;
			log.error(failure, io);
		}
		for (const skill of skills) {
			removeAgentSkill(skill.file);
			done(`Removed the tracehub skill for ${skill.agent}`, io);
		}
		if (rules.length || login) {
			if (rules.length || readRegistryState()) await unregister(io, options);
			clearRegistryState();
			rmSync(consentFile(), { force: true });
			clearAuth();
			forgetHostTokens();
			saveHost(void 0);
			done([...rules.length ? [`Removed ${plural(rules.length, "permission rule")}`] : [], ...login ? [`signed out ${bold(login)}`] : []].join(" and "), io);
		}
		for (const file of managed) rmSync(file, {
			recursive: true,
			force: true
		});
		if (managed.length) done("Removed the managed versions and update state", io);
		stage = "The rest was kept.";
		if (hasDeny) {
			if (await ask(`Also delete your deny list? ${dim(`(${plural(readDenyList().length, "entry", "entries")}, ${tilde(denyFile())})`)}`)) {
				rmSync(denyFile());
				done("Deleted the deny list", io);
			} else skipped("Kept the deny list", io);
		}
		if (hasState) {
			const pending = pendingMarkers(readMarkers(state)).length;
			if (await ask(`Also delete this repository's trace state?${pending ? dim(` (${plural(pending, "marker")} not uploaded)`) : ""}`)) {
				rmSync(state, {
					recursive: true,
					force: true
				});
				done("Deleted this repository's trace state", io);
			} else skipped("Kept this repository's trace state", io);
		}
		try {
			rmdirSync(configDir());
		} catch {}
		if (failure) {
			cancel("Uninstalled, except for the Git hooks.", io);
			throw new Reported(failure);
		}
		outro(`Tracehub is uninstalled. ${dim("Other repositories keep their .git/tracehub;\n   delete it by hand if you like.")}`, io);
	} catch (err) {
		if (!(err instanceof Stopped)) throw err;
		cancel(`Uninstall stopped. ${stage}`, io);
	}
}
async function unregister(io, options) {
	if (currentHost().app) return;
	const stored = readAuth();
	const kept = "TraceHub still lists your consent from this machine;\nto remove it, run tracehub setup, revoke the rules and continue,\nthen uninstall again.";
	if (!stored || isExpired(stored)) {
		if (readRegistryState()?.pending === false) log.warn(`You're signed out. ${kept}`, io);
		return;
	}
	try {
		await waiting("Removing your consent from TraceHub", async (signal) => {
			const auth = await freshAuth(stored, process.env, options.fetchFn);
			await revokeRegistration(tracehubUrl(), auth.accessToken, {
				signal,
				...options.fetchFn ? { fetchFn: options.fetchFn } : {}
			});
		}, io);
		done("Removed your consent from TraceHub", io);
	} catch (err) {
		if (err instanceof Stopped) throw err;
		log.warn(`Couldn't reach TraceHub (${reason(err)}).\n${kept}`, io);
	}
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli/commands/upgrade.ts
async function cmdUpgrade(args, cwd) {
	const auto = args.flags["auto"];
	if (args.positional.length !== 1 || args.rest?.length || Object.keys(args.flags).some((flag) => flag !== "auto")) throw usageError("upgrade", args);
	if (auto !== void 0 && auto !== "on" && auto !== "off") throw new Error("--auto takes on or off, as in --auto=off; see \"tracehub upgrade --help\".");
	try {
		const built = bundle();
		if (built) {
			if (auto !== void 0) throw new Error(`This tracehub came from ${new URL(built.url).origin}; it updates when you run "tracehub upgrade".`);
			out(await upgradeBundle(built, cwd));
			return;
		}
		if (auto !== void 0) {
			const state = readUpdateState();
			if (auto === "off") state.auto = false;
			else delete state.auto;
			writeUpdateState(state);
			out(`Automatic updates are ${auto}.`);
			return;
		}
		const hooks = join(configDir(), "hooks");
		const manifest = hasGlobalHooks(hooks, cwd);
		if (!manifest) throw new Error("Nothing is set up; run \"tracehub setup\" first.");
		await withUpdateLock(async () => {
			const running = hookVersion();
			const current = currentVersion();
			const from = current && compareVersions(current, running) > 0 ? current : running;
			const { version: candidate, deprecated } = await latestVersion(from);
			if (deprecated && !candidate) throw new Error(`tracehub ${from} is deprecated; no stable replacement is available.`);
			const to = candidate ?? from;
			await installVersion(to);
			await switchVersion(to, cwd);
			const runner = managedRunner();
			const written = globalHooksVersion(hooks);
			const moved = !(!!written && compareVersions(written, running) > 0) && installGlobalHooks(hooks, cwd, process.env, runner) !== "unchanged" || current !== to;
			const ran = !manifest.runner ? `npx tracehub@${manifest.cliVersion}` : sameRunner(manifest.runner, runner) ? `tracehub ${current ?? manifest.cliVersion}` : manifest.runner.cli;
			out(deprecated ? `Moved tracehub ${from} → ${to} (${from} is deprecated)` : candidate ? `Upgraded tracehub ${from} → ${to}` : moved ? `Moved the hooks to tracehub ${to} (they ran ${ran})` : `tracehub ${to} is the latest`);
		});
	} catch (err) {
		const message = firstLine(err);
		warn(message);
		throw new Reported(message);
	}
}
var execute = promisify(execFile);
async function upgradeBundle(built, cwd, self = process.argv[1], fetchFn = fetch) {
	const file = realpathSync(self);
	const res = await fetchFn(built.url);
	if (!res.ok) throw new Error(`Couldn't download tracehub from ${built.url} (HTTP ${res.status}).`);
	const next = Buffer.from(await res.arrayBuffer());
	if (next.equals(readFileSync(file))) return `tracehub ${built.version} is the latest`;
	const temporary = `${file}.${randomUUID()}`;
	let to;
	try {
		writeFileSync(temporary, next, { mode: 493 });
		to = await execute(process.execPath, [temporary, "--version"], {
			cwd,
			timeout: 3e4
		}).then(({ stdout }) => stdout.trim(), () => "");
		if (!STABLE_VERSION.test(to)) throw new Error(`${built.url} didn't serve a tracehub that runs.`);
		renameSync(temporary, file);
	} finally {
		rmSync(temporary, { force: true });
	}
	try {
		await execute(process.execPath, [
			file,
			"hook",
			"refresh"
		], {
			cwd,
			timeout: 3e4
		});
	} catch {}
	return to === built.version ? `Updated tracehub ${to} to the newest build from ${new URL(built.url).origin}` : `Upgraded tracehub ${built.version} → ${to}`;
}
// ../../../../private/var/folders/tw/dzqjrmr94fddxdx5561_qxvm0000gn/T/tracehub-4be5677064a68aa5585bcb4e0f47f839a73616ab/src/cli.ts
var COMMAND_HANDLERS = {
	setup: cmdSetup,
	uninstall: cmdUninstall,
	upgrade: cmdUpgrade,
	providers: cmdProviders,
	context: cmdContext,
	backfill: cmdBackfill,
	preview: cmdPreview,
	retract: cmdRetract,
	show: cmdShow
};
async function main() {
	if (process.argv.length === 3 && process.argv[2] === "--version") {
		process.stdout.write(`${hookVersion()}\n`);
		return;
	}
	const args = parseArgs(process.argv.slice(2));
	const name = args.positional[0];
	if (args.flags["help"] || (name === "context" || name === "providers") && !args.positional[1]) {
		process.stdout.write(name && Object.hasOwn(COMMAND_HANDLERS, name) ? `${commandUsage(name)}\n` : usage(true));
		return;
	}
	if (name === "hook") {
		const repo = process.env["TRACEHUB_REPO"];
		if (repo) {
			process.chdir(repo);
			delete process.env["TRACEHUB_REPO"];
		}
		const status = await cmdHook(args, process.cwd());
		if (status) process.exit(status);
		return;
	}
	if (name && Object.hasOwn(COMMAND_HANDLERS, name)) {
		await COMMAND_HANDLERS[name](args, process.cwd());
		return;
	}
	process.stdout.write(usage(true));
	if (name && name !== "help") {
		process.stderr.write(`\ntracehub: unknown command "${name}"\n`);
		process.exit(1);
	}
}
main().catch((err) => {
	if (process.argv[2] === "hook") process.exit(0);
	if (err instanceof Reported) process.exit(1);
	fail(err.message);
});
export {};
