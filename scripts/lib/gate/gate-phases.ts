import { EXIT_CODES } from "../status/exit-status.ts";
import type {
  ConcurrentStep,
  ExclusiveStep,
  GateEvent,
  GateStep,
} from "./gate-plan.ts";
import {
  toFailedStep,
  toStepReport,
  type FailedStep,
  type StepOutcome,
  type StepReport,
  type StepResult,
} from "./step-result.ts";

export type PhaseContext = {
  readonly externalSignal: AbortSignal | undefined;
  readonly nowNs: () => number;
  readonly emit: (event: GateEvent) => void;
  readonly reportsById: Map<string, StepReport>;
  readonly failures: FailedStep[];
};

export async function runConcurrentPhase<TConcurrentId extends string>(
  concurrentSteps: readonly ConcurrentStep<TConcurrentId>[],
  ctx: PhaseContext,
): Promise<void> {
  if (concurrentSteps.length === 0) return;

  const phaseController = new AbortController();
  const onExternalAbort = () => {
    phaseController.abort();
  };

  if (ctx.externalSignal?.aborted) {
    phaseController.abort();
  } else {
    ctx.externalSignal?.addEventListener("abort", onExternalAbort, {
      once: true,
    });
  }

  const completed = new Set<string>();
  const started = new Set<string>();
  const inFlight = new Set<Promise<void>>();
  let stopScheduling = phaseController.signal.aborted;

  const scheduleReady = () => {
    if (stopScheduling || phaseController.signal.aborted) return;
    for (const step of concurrentSteps) {
      if (started.has(step.id)) continue;
      if (!step.after.every((dep) => completed.has(dep))) continue;

      started.add(step.id);
      ctx.emit({
        type: "step:started",
        id: step.id,
        label: step.label,
        kind: "concurrent",
      });

      const task = runSingleStep(step, phaseController.signal, ctx.nowNs)
        .then((result) => {
          recordStepResult(ctx, result);
          if (result.status === "failed") {
            stopScheduling = true;
            phaseController.abort();
          } else if (result.status === "passed") {
            completed.add(step.id);
            scheduleReady();
          } else {
            stopScheduling = true;
          }
        })
        .finally(() => {
          inFlight.delete(task);
        });

      inFlight.add(task);
    }
  };

  scheduleReady();
  while (inFlight.size > 0) {
    await Promise.allSettled(inFlight);
  }

  ctx.externalSignal?.removeEventListener("abort", onExternalAbort);
}

export async function runExclusivePhase<TExclusiveId extends string>(
  exclusiveSteps: readonly ExclusiveStep<TExclusiveId>[],
  ctx: PhaseContext,
): Promise<void> {
  const fallbackController = new AbortController();
  const signal = ctx.externalSignal ?? fallbackController.signal;
  let halted = false;

  for (const step of exclusiveSteps) {
    if (halted || signal.aborted) {
      markStepSkipped(ctx, step);
      continue;
    }
    ctx.emit({
      type: "step:started",
      id: step.id,
      label: step.label,
      kind: "exclusive",
    });

    const result = await runSingleStep(step, signal, ctx.nowNs);
    recordStepResult(ctx, result);
    if (result.status !== "passed") {
      halted = true;
    }
  }
}

export function markUnstartedSkipped(
  steps: readonly GateStep[],
  ctx: PhaseContext,
): void {
  for (const step of steps) {
    if (!ctx.reportsById.has(step.id)) {
      markStepSkipped(ctx, step);
    }
  }
}

async function runSingleStep(
  step: GateStep,
  signal: AbortSignal,
  nowNs: () => number,
): Promise<StepResult> {
  const startNs = nowNs();
  let outcome: StepOutcome;
  try {
    outcome = await step.run(signal);
  } catch (err) {
    outcome = {
      kind: "failed",
      exitCode: EXIT_CODES.unexpectedError,
      stdout: "",
      stderr: `${err instanceof Error ? err.message : String(err)}\n`,
    };
  }
  const durationMs = nsToMs(nowNs() - startNs);

  switch (outcome.kind) {
    case "passed":
      return { id: step.id, label: step.label, status: "passed", durationMs };
    case "cancelled":
      return {
        id: step.id,
        label: step.label,
        status: "cancelled",
        durationMs,
      };
    case "failed":
      return {
        id: step.id,
        label: step.label,
        status: "failed",
        durationMs,
        exitCode: outcome.exitCode,
        stdout: outcome.stdout,
        stderr: outcome.stderr,
      };
    default:
      return outcome satisfies never;
  }
}

function recordStepResult(ctx: PhaseContext, result: StepResult): void {
  ctx.reportsById.set(result.id, toStepReport(result));
  ctx.emit({
    type: "step:finished",
    id: result.id,
    label: result.label,
    status: result.status,
    durationMs: result.durationMs,
  });
  const failure = toFailedStep(result);
  if (failure !== undefined) {
    ctx.failures.push(failure);
  }
}

function markStepSkipped(ctx: PhaseContext, step: GateStep): void {
  ctx.reportsById.set(step.id, {
    id: step.id,
    label: step.label,
    status: "skipped",
    durationMs: 0,
  });
  ctx.emit({ type: "step:skipped", id: step.id, label: step.label });
}

function nsToMs(ns: number): number {
  return ns <= 0 ? 0 : ns / 1_000_000;
}
