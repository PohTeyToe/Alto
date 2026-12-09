"use client";

import { useState } from "react";

export function Greeting() {
  const [greeting, setGreeting] = useState<string>();
  async function greet(form: FormData) {
    const res = await fetch(`/api/hello?name=${encodeURIComponent(String(form.get("name")))}`);
    setGreeting(res.ok ? ((await res.json()) as { greeting: string }).greeting : `The route answered ${res.status}.`);
  }
  return (
    <>
      <form action={greet} className="row">
        <input name="name" defaultValue="appOS" aria-label="Name" />
        <button className="primary">Greet</button>
      </form>
      {greeting && <p className="card">{greeting}</p>}
    </>
  );
}
