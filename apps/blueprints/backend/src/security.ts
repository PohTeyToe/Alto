// Security hunches go under the philosophy's line "It is efficient and secure" when it has one, never under
// "not in the philosophy". Reviewers kept filing them with restsOn "Security" though a prompt line said not to, so
// filing refuses it (reviews.ts hunchesOf). Pure.

/** The line security falls under, in the owner's engineering philosophy. */
export const SECURE_LINE = "It is efficient and secure";

/**
 * Whether an unwritten hunch's own name for its principle is security: security, secrets, auth, credentials, trust of
 * origins, data leaks and the like, as whole words, so "Authoring docs", "Dependency injection", "Tokenizer counts" or
 * "Origins of a design" aren't.
 */
const SECURITY = new RegExp(
  [
    String.raw`\bsecur(?:e|ity)\b`,
    String.raw`\bsecrets?\b`,
    String.raw`\bauth(?:n|z|entication|enticat\w*|ori[sz]ation|ori[sz]ed)?\b`,
    String.raw`\bcredentials?\b`,
    String.raw`\bpasswords?\b`,
    String.raw`\btokens?\b`,
    String.raw`\b(?:trust(?:ed)?(?: of)? origins?|origin trust|trusted (?:parent|frame|sender)s?)\b`,
    String.raw`\b(?:data|secret|token|key)s? (?:leaks?|leakage|exposure)\b`,
    String.raw`\bleak(?:s|ing)? (?:of )?(?:data|secrets?|tokens?|keys?|credentials?)\b`,
    String.raw`\bprivacy\b`,
    String.raw`\b(?:csp|xss|csrf|ssrf)\b`,
    String.raw`\b(?:sql|command|script|html|prompt) injection\b`,
  ].join("|"),
  "i",
);

export const isSecurityName = (restsOn: string): boolean => SECURITY.test(restsOn);
