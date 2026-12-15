// node --test apps/blueprints/backend/src/security.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { isSecurityName } from "./security.ts";

test("security names are refused as unwritten: security, secrets, auth, trust of origins, data leaks", () => {
  for (const name of ["Security", "Secret handling", "Secrets stay sealed", "Auth", "Authentication", "Authorization checks", "Credentials", "Token redaction", "Trust of origins", "Origin trust", "Trusted parent", "Data leaks", "Leaking secrets", "CSP", "XSS", "SQL injection", "Privacy", "Insecure defaults", "Secured cookies", "Secured endpoints", "Securing the gate", "Origin checking", "Origin checked", "Origin verified", "Origin validated",  "Origin verify", "Origin validate", "Origin verifying", "Origin validating", "Origin validation", "Securing the relay", "Secures the frame", "Security", "Access control", "Permissions", "API keys stay server-side", "Encryption at rest", "Sandboxing", "Untrusted input", "Leaked keys", "PII stays out of logs", "Redaction", "Cookies", "Session fixation", "Vulnerabilities", "Exploitable input", "Attack surface", "Request signing", "Signature verification", "Least privilege", "CSRF", "Prompt injection", "Sanitizing outside input"]) {
    assert.equal(isSecurityName(name), true, name);
  }
});

test("names that only share letters with security words file as unwritten", () => {
  for (const name of ["Authoring docs", "Author intent", "Dependency injection", "Tokenizer counts match", "Origins of a design", "Memory leaks", "Correctness", "It is tested", "One rule lives in one place", "Trust per principle", "Stable React keys", "Origin checkouts stay untouched", "Origin checkout is read-only", "Check out origin main", "Verify origin main is green", "Origin checked out stays clean", "Checks origin main before landing", "Origin trustee", "Origin trustees sign off", "Primary keys", "Function signature", "Session state survives a reload", "Data people own", "A check fails only on what it guards", "Behavior callers rely on stays the same", "Docs say what is true now", "Follows the repo's AGENTS.md", "No backwards compatibility", "One-way doors wait for a person", "Its size fits what it does"]) {
    assert.equal(isSecurityName(name), false, name);
  }
});
