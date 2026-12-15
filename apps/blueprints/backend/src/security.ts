// Security hunches go under the philosophy's line "It is efficient and secure" when it has one, never under
// "not in the philosophy". Reviewers kept filing them with restsOn "Security" though a prompt line said not to, so
// filing refuses it (reviews.ts hunchesOf). Pure.

/** The line security falls under, in the owner's engineering philosophy. */
export const SECURE_LINE = "It is efficient and secure";

/**
 * Whether an unwritten hunch's own name for its principle is security: security, secrets, auth, credentials, keys,
 * trust of origins and untrusted input, data leaks, permissions, encryption, sandboxing, attacks and the like, as whole
 * words or phrases, so "Authoring docs", "Dependency injection", "Tokenizer counts", "Origins of a design", "Memory
 * leaks" or "Stable React keys" aren't.
 */
const SECURITY = new RegExp(
  [
    String.raw`\b(?:in)?secur(?:e|es|ed|ely|ing|ity|ities)\b`,
    String.raw`\bsecrets?\b`,
    String.raw`\bauth(?:n|z|entication|enticat\w*|ori[sz]ation|ori[sz]ed)?\b`,
    String.raw`\bcredentials?\b`,
    String.raw`\bpasswords?\b`,
    String.raw`\btokens?\b`,
    String.raw`\b(?:api|secret|private|signing|session|encryption|access) keys?\b`,
    String.raw`\b(?:un)?trust(?:ed|worthy)?(?: of)? (?:origins?|input|data|content|parents?|frames?|senders?|code)\b`,
    String.raw`\buntrusted\b`,
    String.raw`\b(?:check(?:s|ed|ing)?|verif(?:y|ies|ied|ying)|validat(?:e|es|ed|ing)) (?:the )?origins?\b`,
    String.raw`\borigin (?:checks?|checked|checking|validat(?:e|es|ed|ing|ion)|verif(?:y|ies|ied|ying|ication)|trust|trusted)\b`,
    String.raw`\b(?:data|secret|token|key|credential)s? (?:leaks?|leakage|exposure)\b`,
    String.raw`\bleak(?:s|ed|ing)? (?:of )?(?:data|secrets?|tokens?|keys?|credentials?|passwords?|pii)\b`,
    String.raw`\bprivacy\b`,
    String.raw`\bpii\b`,
    String.raw`\bredact(?:s|ed|ion|ing)?\b`,
    String.raw`\b(?:csp|xss|csrf|ssrf|cors)\b`,
    String.raw`\b(?:sql|command|shell|script|html|header|code|prompt|input) injection\b`,
    String.raw`\bsanitiz(?:e|es|ed|ing|ation)\b`,
    String.raw`\baccess control\b`,
    String.raw`\bpermissions?\b`,
    String.raw`\b(?:least )?privileges?\b`,
    String.raw`\b(?:en|de)?crypt(?:s|ed|ion|ing|ography|ographic)?\b`,
    String.raw`\bsandbox(?:es|ed|ing)?\b`,
    String.raw`\bcookies?\b`,
    String.raw`\bsession (?:hijack\w*|fixation|tokens?|cookies?)\b`,
    String.raw`\bvulnerab\w*`,
    String.raw`\bexploit\w*`,
    String.raw`\battack\w*`,
    String.raw`\bsigning\b`,
    String.raw`\bsignatures? (?:checks?|verification|verified)\b`,
    String.raw`\bsigned (?:requests?|urls?|tokens?|cookies?|payloads?)\b`,
  ].join("|"),
  "i",
);

export const isSecurityName = (restsOn: string): boolean => SECURITY.test(restsOn);
