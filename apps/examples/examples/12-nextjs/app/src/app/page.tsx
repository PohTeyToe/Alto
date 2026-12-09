import { Greeting } from "./greeting";

// Prerendered at build time: a file in the bundle.
export default function Page() {
  return (
    <main>
      <h1>A Next.js app</h1>
      <p className="muted">An unchanged Next.js app, built into an appOS app. This page was prerendered; the button calls a route handler.</p>
      <Greeting />
    </main>
  );
}
