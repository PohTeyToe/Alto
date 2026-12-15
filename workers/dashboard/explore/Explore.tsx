/** Signed in and let into Home (worker.ts landingPage sets <html data-signed-in>); never set by the dev server. */
const member = document.documentElement.hasAttribute("data-signed-in");

export function Explore() {
  return (
    <main>
      <h1>appOS</h1>
      <p>The new landing page goes here.</p>
      {member ? <a href="/">Open appOS</a> : <a href={`/api/auth/login?return=${encodeURIComponent("/")}`}>Sign in</a>}
    </main>
  );
}
