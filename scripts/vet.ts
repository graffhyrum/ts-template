import { runChecked, runCoverageTests, runCrap4ts } from "./capture.ts";
import { checkCoverageThreshold } from "./coverage-threshold.ts";

type Step = {
  readonly label: string;
  readonly argv: readonly string[];
};

const steps = [
  { label: "fmt", argv: ["bun", "run", "fmt:check"] },
  { label: "audit", argv: ["bun", "audit"] },
  { label: "typecheck", argv: ["bun", "run", "typecheck"] },
  { label: "lint", argv: ["bun", "run", "lint"] },
  { label: "rule-validator", argv: ["bun", "run", "rule-validator"] },
  { label: "stepdown", argv: ["bun", "run", "stepdown"] },
  { label: "mutate4ts", argv: ["bun", "run", "mutate4ts"] },
] as const satisfies readonly Step[];

await runGate(steps);

async function runGate(gateSteps: readonly Step[]): Promise<void> {
  for (const step of gateSteps) {
    await runStep(step);
  }
  await runCoveragePipeline();
  process.exit(0);
}

async function runStep(step: Step): Promise<void> {
  await runChecked(`vet: step "${step.label}"`, step.argv);
}

async function runCoveragePipeline(): Promise<void> {
  await runCoverageTests('vet: step "test"');
  await Promise.all([
    checkCoverageThreshold(),
    runCrap4ts('vet: step "crap4ts"'),
  ]);
}
