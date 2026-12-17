# Kit

`apps/kit` shows the design system every new appOS app is drawn in. It keeps no copy of anything:

- **Components**: each is a file in `src/examples/`, run on the page and shown as its own code. A new piece of the kit
  (`packages/appos-ui/src/kit`) gets a file there and a line in `src/components.tsx`.
- **Foundations**: the tokens are read from `kit.css`.
- **Rules** and **Build**: `.claude/skills/appos-app/design.md` and `SKILL.md`, as agents read them.
- **Icons**: every free Hugeicons icon, loaded when the page is opened.

See it with `pnpm app:stub kit`. It has no signing key yet, so it can't be published.
