import { runPreCommitCli } from "./lib/hooks/pre-commit.ts";

if (import.meta.main) {
  process.exit(await runPreCommitCli());
}
