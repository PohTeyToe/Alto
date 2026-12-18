// The Alto CLI's config folder on this machine, where the app keys are (keys/): ~/.config/alto, or ~/.config/appos, its
// name before the Alto rename, while that is there and the new one isn't (the CLI's next command moves it).
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function configDir() {
  const home = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return existsSync(join(home, "alto")) || !existsSync(join(home, "appos")) ? join(home, "alto") : join(home, "appos");
}
