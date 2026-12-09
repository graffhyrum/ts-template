import { runCoverageTests, runCrap4ts } from "./coverage-gate.ts";

if (import.meta.main) {
  await main();
}

async function main(): Promise<void> {
  const testOutcome = await runCoverageTests();
  reportFailure("crap4ts: coverage", testOutcome);
  const crapOutcome = await runCrap4ts();
  reportFailure("crap4ts: score", crapOutcome);
}

function reportFailure(
  label: string,
  outcome: Awaited<ReturnType<typeof runCrap4ts>>,
): void {
  if (outcome.kind === "passed") return;
  const exitCode = outcome.kind === "failed" ? outcome.exitCode : 130;
  process.stderr.write(`${label} failed (exit ${exitCode})\n`);
  if (outcome.stdout.length > 0) process.stdout.write(outcome.stdout);
  if (outcome.stderr.length > 0) process.stderr.write(outcome.stderr);
  process.exit(exitCode);
}
