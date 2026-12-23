import { runCoverageThresholdCli } from "./lib/coverage/coverage-threshold.ts";

if (import.meta.main) {
  await runCoverageThresholdCli();
}
