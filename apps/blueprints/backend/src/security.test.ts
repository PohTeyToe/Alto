// node --test apps/blueprints/backend/src/security.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { isSecurityName } from "./security.ts";

test("security names are refused as unwritten: security, secrets, auth, trust of origins, data leaks", () => {
  for (const name of ["Security", "Secret handling", "Secrets stay sealed", "Auth", "Authentication", "Authorization checks", "Credentials", "Token redaction", "Trust of origins", "Origin trust", "Trusted parent", "Data leaks", "Leaking secrets", "CSP", "XSS", "SQL injection", "Privacy"]) {
    assert.equal(isSecurityName(name), true, name);
  }
});

test("names that only share letters with security words file as unwritten", () => {
  for (const name of ["Authoring docs", "Author intent", "Dependency injection", "Tokenizer counts match", "Origins of a design", "Memory leaks", "Correctness", "It is tested", "One rule lives in one place", "Trust per principle"]) {
    assert.equal(isSecurityName(name), false, name);
  }
});
