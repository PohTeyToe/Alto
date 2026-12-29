/**
 * What `table` has under a name that comes from outside (a file, an app, an agent, an address), never what every object
 * has: a file may be called "constructor".
 */
export const fromTable = <T>(table: Readonly<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);
