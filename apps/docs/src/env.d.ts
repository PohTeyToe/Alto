declare module "virtual:docs-pages" {
  export const pages: { slug: string; title: string; html: string; sections: { id: string; title: string }[] }[];
  export const version: string;
  export const build: number | null;
}
