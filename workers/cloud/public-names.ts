// Which handles may be someone's public name: name.alto.town, what others read as who an app is by. A handle on this
// list still works as a handle for whoever has it from before (their files' addresses keep opening); nobody takes one
// anew, and nobody publishes under one.

/** Mail, DNS and certificate names, which other software gives a meaning on any domain (and mx1, ns2, …: isKeptBack). */
const NETWORK =
  "abuse postmaster hostmaster webmaster mailer-daemon noreply no-reply mail email webmail imap pop pop3 autoconfig autodiscover " +
  "wpad isatap localhost broadcasthost local whois ftp sftp ssh vpn proxy gateway cdn origin edge web ssl tls cert certs ca pki " +
  "ocsp crl dkim dmarc spf mta-sts openpgpkey";

/** Words that read as the platform speaking, or as a page of it. */
const PLATFORM =
  "town mint store stores app apps system admin administrator root sysadmin staff team teams support help helpdesk service services " +
  "customer-service security secure trust safety trust-safety report reports phishing moderator moderators mod settings account " +
  "accounts login signin signup sign-in sign-up auth oauth sso password verify verification billing pay payment payments invoice " +
  "refund wallet legal privacy terms tos contact info sales press news blog jobs careers about status api docs developer developers " +
  "dev staging prod production beta test demo example examples dashboard console internal publisher publishers everyone anonymous " +
  "unknown null undefined files home new explore desktop agents agentbase well-known";

/** Well-known names someone would be taken for: nobody has one, alone or with a word of GENERIC beside it. */
const KNOWN =
  "adobe airbnb airtable alibaba amazon amex android anthropic apple asana atlassian aws azure binance bitbucket chase chatgpt chrome " +
  "claude cloudflare codex coinbase cursor databricks datadog deepmind discord disney docusign dropbox ebay facebook fedex figma firefox " +
  "gemini github gitlab gmail google hubspot ibm icloud instagram intercom intuit jira kraken linear linkedin mastercard meta metamask " +
  "microsoft mozilla netflix netlify nike notion nvidia openai oracle outlook paypal perplexity pinterest reddit revolut robinhood " +
  "salesforce samsung shopify signal slack snapchat sony spotify square stripe supabase telegram tesla tiktok trello twilio twitch " +
  "twitter uber venmo vercel visa whatsapp wise wordpress yahoo youtube zoom";
const GENERIC = "ai app apps account accounts admin billing cloud dev get help hq inc io join labs login mint my os pay payments security staff store studio support team the try";

/**
 * Alto's name and its maker's, and the marks only Alto gives, on the publisher line
 * (workers/dashboard/src/lib/publisher.ts publisherLabel): no public name is one of them or has one as a part,
 * whatever its hyphens (app-os-team, aui-apps).
 */
const BRANDS = "alto appos assistantui aui official verified";

/**
 * A name as an eye may take it: 0 for o, 1, i and l alike, rn for m and vv for w. (Letters of other scripts can't be in
 * a handle at all: handles.ts HANDLE_RE.)
 */
const fold = (name: string): string => name.replaceAll("0", "o").replace(/[1i]/g, "l").replaceAll("rn", "m").replaceAll("vv", "w");

/** `name` with its hyphens dropped, as an eye may take it (fold): two names with the same one are taken for each other. */
export const plainName = (name: string): string => fold(name.replaceAll("-", ""));

/** The names in a list, space separated, each as plainName has it. */
export const namesOf = (list: string): Set<string> => new Set(list.split(/\s+/).filter(Boolean).map(plainName));

const RESERVED = namesOf(`${NETWORK} ${PLATFORM}`);
const KNOWN_WORDS = namesOf(KNOWN);
const GENERIC_WORDS = namesOf(GENERIC);
const BRAND_WORDS = namesOf(BRANDS);

const generic = `(?:${[...GENERIC_WORDS].join("|")})*`;
/** A well-known name or a brand of ours with only generic words around it, joined up (stripe, str1pe, stripesupport, altoteam). */
const KNOWN_ALONE = new RegExp(`^${generic}(?:${[...KNOWN_WORDS, ...BRAND_WORDS].join("|")})${generic}$`);

/**
 * Whether `name` reads as a brand of ours: with its hyphens dropped it holds one anywhere (apposteam, myappos,
 * app-os-team). A brand short enough to sit inside ordinary words (alto, aui: dalton, gaius) counts only as a run of
 * whole hyphen-separated parts (alto-sax), with only generic words around it (KNOWN_ALONE), or, for Alto's own, with a
 * number after it (alto2, alto365x).
 */
function brandIn(name: string): boolean {
  const joined = plainName(name);
  if ([...BRAND_WORDS].some((b) => b.length > 4 && joined.includes(b))) return true;
  const parts = name.split("-");
  for (let i = 0; i < parts.length; i++) {
    let run = "";
    for (let j = i; j < parts.length; j++) if (BRAND_WORDS.has(fold((run += parts[j]))) || /^a[l1i]t[o0]\d/.test(run)) return true;
  }
  return false;
}

/** Whether `name` (a handle: a to z, 0 to 9, hyphens) is kept back: nobody takes it anew or publishes under it. */
export function isKeptBack(name: string): boolean {
  const joined = name.replaceAll("-", "");
  return RESERVED.has(fold(joined)) || /^(mx|ns|dns|smtp|www)\d*$/.test(joined) || brandIn(name) || KNOWN_ALONE.test(fold(joined));
}
