declare module "virtual:store-apps" {
  /** An app the App Store lists (./store-apps.ts). */
  const apps: { name: string; description: string; icon?: string }[];
  export default apps;
}
