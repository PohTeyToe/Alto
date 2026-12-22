# Kit

`apps/kit` shows the design system every new Alto app is drawn in. It keeps no copy of anything:

- **Components**: each is a file in `src/examples/`, run on the page and shown as its own code. A new piece of the kit
  (`packages/ui/src/kit`) gets a file there and a line in `src/components.tsx`.
- **Foundations**: the tokens are read from `kit.css`.
- **Rules** and **Build**: `.claude/skills/alto-app/design.md` and `SKILL.md`, as agents read them.
- **Icons**: every free Hugeicons icon, loaded when the page is opened.

See it with `pnpm app:stub kit`. Mint holds its key; it has no release yet (`pnpm app publish kit --first` is its first).
