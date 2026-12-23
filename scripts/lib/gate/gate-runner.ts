import { EXIT_CODES } from "../status/exit-status.ts";
import {
  validateStepGraph,
  type ConcurrentStep,
  type ExclusiveStep,
  type GateEvent,
  type GateOutcome,
  type GateStep,
} from "./gate-plan.ts";
import {
  markUnstartedSkipped,
  runConcurrentPhase,
  runExclusivePhase,
  type PhaseContext,
} from "./gate-phases.ts";
import type { FailedStep, StepReport } from "./step-result.ts";

export type RunGateOptions = {
  readonly signal?: AbortSignal;
  readonly onEvent?: (event: GateEvent) => void;
  readonly nowNs?: () => number;
};

export async function runGate<
  TConcurrentId extends string,
  TExclusiveId extends string,
>(
  steps: readonly GateStep<TConcurrentId, TExclusiveId>[],
  options: RunGateOptions = {},
): Promise<GateOutcome> {
  const emit = options.onEvent ?? noopEvent;
  const nowNs = options.nowNs ?? defaultNowNs;

  const validation = validateStepGraph(steps);
  if (!validation.ok) {
    const invalidOutcome: GateOutcome = {
      ok: false,
      reason: "invalid-plan",
      exitCode: EXIT_CODES.invalidPlan,
      totalDurationMs: 0,
      steps: [],
      failures: [],
      planError: validation.error,
    };
    emit({ type: "gate:finished", outcome: invalidOutcome });
    return invalidOutcome;
  }

  const gateStartNs = nowNs();
  emit({
    type: "gate:started",
    steps: steps.map(({ id, label, kind }) => ({ id, label, kind })),
  });

  const ctx: PhaseContext = {
    externalSignal: options.signal,
    nowNs,
    emit,
    reportsById: new Map<string, StepReport>(),
    failures: [],
  };

  const concurrentSteps = steps.filter(isConcurrentStep);
  const exclusiveSteps = steps.filter(isExclusiveStep);

  await runConcurrentPhase(concurrentSteps, ctx);
  markUnstartedSkipped(concurrentSteps, ctx);

  if (ctx.failures.length === 0 && !(options.signal?.aborted ?? false)) {
    await runExclusivePhase(exclusiveSteps, ctx);
  } else {
    markUnstartedSkipped(exclusiveSteps, ctx);
  }

  const orderedReports = collectOrderedReports(steps, ctx.reportsById);
  const totalDurationMs = nsToMs(nowNs() - gateStartNs);
  const outcome = buildGateOutcome({
    steps: orderedReports,
    failures: ctx.failures,
    aborted: options.signal?.aborted ?? false,
    totalDurationMs,
  });
  emit({ type: "gate:finished", outcome });
  return outcome;
}

function collectOrderedReports(
  steps: readonly GateStep[],
  reportsById: ReadonlyMap<string, StepReport>,
): StepReport[] {
  const reports: StepReport[] = [];
  for (const step of steps) {
    const report = reportsById.get(step.id);
    if (report !== undefined) reports.push(report);
  }
  return reports;
}

function buildGateOutcome(input: {
  readonly steps: readonly StepReport[];
  readonly failures: readonly FailedStep[];
  readonly aborted: boolean;
  readonly totalDurationMs: number;
}): GateOutcome {
  if (input.aborted) {
    return {
      ok: false,
      reason: "aborted",
      exitCode: EXIT_CODES.aborted,
      totalDurationMs: input.totalDurationMs,
      steps: input.steps,
      failures: input.failures,
    };
  }
  const [firstFailure, ...restFailures] = input.failures;
  if (firstFailure !== undefined) {
    return {
      ok: false,
      reason: "step-failed",
      exitCode: firstFailure.exitCode,
      totalDurationMs: input.totalDurationMs,
      steps: input.steps,
      failures: [firstFailure, ...restFailures],
    };
  }
  return {
    ok: true,
    exitCode: 0,
    totalDurationMs: input.totalDurationMs,
    steps: input.steps,
  };
}

function isConcurrentStep<
  TConcurrentId extends string,
  TExclusiveId extends string,
>(
  step: GateStep<TConcurrentId, TExclusiveId>,
): step is ConcurrentStep<TConcurrentId> {
  return step.kind === "concurrent";
}

function isExclusiveStep<
  TConcurrentId extends string,
  TExclusiveId extends string,
>(
  step: GateStep<TConcurrentId, TExclusiveId>,
): step is ExclusiveStep<TExclusiveId> {
  return step.kind === "exclusive";
}

function defaultNowNs(): number {
  return Bun.nanoseconds();
}

function nsToMs(ns: number): number {
  return ns <= 0 ? 0 : ns / 1_000_000;
}

function noopEvent(): void {}
