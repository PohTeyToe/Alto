# Registry

`apps/registry` is the kit as a [shadcn registry](https://ui.shadcn.com/docs/registry): each of its pieces live, with the
command that copies it into a React project.

```sh
npx shadcn@latest add https://alto-os.com/r/accordion.json
```

It keeps no copy of anything. The pieces, their notes and how they are shown are Kit's (`apps/kit`). `registry.ts` makes
the items from the kit's source (`packages/ui/src/kit`), and `serve.ts` writes them to `/r` as the dashboard is built. A
piece brings only the modules it needs, whatever the kit's index has, and its styles need no Tailwind.

See it with `pnpm app:stub registry`. Release: `pnpm app publish registry` (Mint signs it).
