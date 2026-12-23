import { setupHooks } from "./lib/hooks/setup-hooks.ts";

if (import.meta.main) {
  process.exit(await setupHooks());
}
