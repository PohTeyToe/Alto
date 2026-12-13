// node --test apps/desktop/release-files.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { nextBuild, prunable } = require("./release-files.cjs");

const zip = (b) => `appOS-Desktop-0.0.1-b${b}.zip`;

test("the next build passes the live feed and every zip there, staged ones too", () => {
  assert.equal(nextBuild([zip(4), zip(5)], { build: 4, url: zip(4) }), 6);
  assert.equal(nextBuild([], undefined), 1);
  assert.equal(nextBuild([zip(9)], { build: 7, url: zip(7) }), 10);
});

test("a release never deletes the zip the live feed names", () => {
  // Live feed at build 4; builds 5, 6 and 7 were staged and never signed; this release is 8.
  const files = [zip(4), zip(5), zip(6), zip(7), "latest.json", "appOS-Desktop.zip"];
  const live = { build: 4, url: zip(4) };
  const build = nextBuild(files, live);
  assert.equal(build, 8);
  assert.deepEqual(prunable(files, build, live), [zip(5)]);
  assert.deepEqual(prunable(files, build, { build: 4, url: `https://feed.example/${zip(4)}` }), [zip(5)]);
});

test("old zips the live feed doesn't name go", () => {
  const files = [zip(1), zip(2), zip(3), zip(4), zip(5)];
  assert.deepEqual(prunable(files, 6, { build: 5, url: zip(5) }), [zip(1), zip(2), zip(3)]);
});
