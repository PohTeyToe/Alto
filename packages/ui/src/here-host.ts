// Who has a file open, for its Statewire host: each page says so as it attaches (alto-ui/here), as context and not as a
// command, so nothing of it is kept and it goes when the page does.

/** A page the file is open in: its own name for itself, its person (as LiveWorker.profiles() names them), and whether they can change the file. */
export type OpenIn = { id: string; user: string; write: boolean };
type Attach = { caller: { auth?: string | null } };

export class Here {
  readonly #tell: (here: OpenIn[]) => void;
  readonly #pages = new Map<object, OpenIn>();
  #soon: ReturnType<typeof setTimeout> | undefined;

  /** `tell` puts the list in the host's state: a moment later, once for all that came or went together. */
  constructor(tell: (here: OpenIn[]) => void) {
    this.#tell = tell;
  }
  #changed() {
    this.#soon ??= setTimeout(() => {
      this.#soon = undefined;
      this.#tell([...this.#pages.values()]);
    }, 0);
  }
  /** For the host's `contextChanged`. */
  came(said: Readonly<Record<string, unknown>>, attach: Attach, write: boolean) {
    const taken = [...this.#pages.values()].some((page) => page.id === said.tab);
    const id = this.#pages.get(attach)?.id ?? (typeof said.tab === "string" && /^[\w-]{1,64}$/.test(said.tab) && !taken ? said.tab : crypto.randomUUID());
    this.#pages.set(attach, { id, user: attach.caller.auth ?? "", write });
    this.#changed();
  }
  /** For its `detached`. */
  left(attach: Attach) {
    if (this.#pages.delete(attach)) this.#changed();
  }
}
