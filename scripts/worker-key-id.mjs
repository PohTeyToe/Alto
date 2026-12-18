// The key id scripts/worker-key.mjs gives a fresh key. Accounts takes kids
// matching [A-Za-z0-9._-]{8,64}, so anything outside that set becomes "-",
// and the name is cut to leave room for the date and a random tail.

export function keyId(client) {
  const tail = `-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
  const name = client
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .slice(0, 64 - tail.length);
  return `${name}${tail}`;
}
