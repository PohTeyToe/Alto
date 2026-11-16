declare module "virtual:docs-pages" {
  export const pages: {
    slug: string;
    title: string;
    group: string | null;
    html: string;
    sections: { id: string; title: string }[];
  }[];
  /** Old flat slugs → where those pages live now. */
  export const redirects: Record<string, string>;
  export const version: string;
  export const build: number | null;
}
