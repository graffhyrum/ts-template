import { checkCoverageThreshold, runCoverageTests } from "./coverage-gate.ts";

if (import.meta.main) {
  await main();
}

async function main(): Promise<void> {
  const testOutcome = await runCoverageTests();
  if (testOutcome.kind !== "passed") {
    const exitCode = testOutcome.kind === "failed" ? testOutcome.exitCode : 130;
    process.stderr.write(`coverage: test failed (exit ${exitCode})\n`);
    if (testOutcome.stdout.length > 0) process.stdout.write(testOutcome.stdout);
    if (testOutcome.stderr.length > 0) process.stderr.write(testOutcome.stderr);
    process.exit(exitCode);
  }
  const thresholdOutcome = await checkCoverageThreshold();
  if (thresholdOutcome.kind === "failed") {
    process.stderr.write(thresholdOutcome.stderr);
    process.exit(thresholdOutcome.exitCode);
  }
  if (thresholdOutcome.kind === "cancelled") {
    process.exit(130);
  }
}
