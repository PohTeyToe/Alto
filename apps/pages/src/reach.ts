// Another of the person's pages, through a connection of its own that ends with what it was opened for.
import { alto } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { StatewireClient } from "statewire";
import type { Commands, State } from "../backend/src/host";
import { toText } from "./clip";

export async function reach<T>(actor: string, act: (state: State, commands: StatewireClient<State | undefined, Commands>["commands"]) => T | Promise<T>): Promise<T> {
  const client = new StatewireClient<State | undefined, Commands>({ transport: cloudTransport<State, Commands>(await alto.liveWorkers.open(actor)) });
  try {
    return await act(await client.until(), client.commands);
  } finally {
    client.dispose();
  }
}

/** A page as Markdown: its title, its blocks, and a sandbox page's files. */
export const readPage = (actor: string): Promise<string> =>
  reach(actor, ({ title, order, blocks, files }) =>
    [`# ${title || "Untitled"}`, toText(order.map((id) => blocks[id]!)), ...Object.entries(files ?? {}).map(([path, text]) => `File ${path}:\n${text}`)].filter(Boolean).join("\n\n"),
  );
