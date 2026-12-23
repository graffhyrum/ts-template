import { runPrePushCli } from "./lib/hooks/pre-push.ts";

if (import.meta.main) {
  process.exit(await runPrePushCli());
}
