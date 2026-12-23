import { expect, test } from "bun:test";
import type { StepOutcome } from "./step-result.ts";
import type { GateStep } from "./gate-plan.ts";
import { runGate } from "./gate-runner.ts";

test("runGate handles pre-aborted signal without starting any steps", async () => {
  const controller = new AbortController();
  controller.abort();
  let started = false;

  const steps: readonly GateStep<"lint", "mutate4ts">[] = [
    {
      kind: "concurrent",
      id: "lint",
      label: "lint",
      after: [],
      run: async () => {
        started = true;
        return { kind: "passed" };
      },
    },
    {
      kind: "exclusive",
      id: "mutate4ts",
      label: "mutate4ts",
      run: async () => {
        started = true;
        return { kind: "passed" };
      },
    },
  ];

  const outcome = await runGate(steps, { signal: controller.signal });

  expect(started).toBe(false);
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) {
    expect(outcome.reason).toBe("aborted");
    expect(outcome.exitCode).toBe(130);
  }
  expect(outcome.steps.map((s) => s.status)).toEqual(["skipped", "skipped"]);
});

test("runGate awaits exclusive step restore completion on abort before returning", async () => {
  const controller = new AbortController();
  let restored = false;
  let secondExclusiveRan = false;

  const steps: readonly GateStep<"lint", "mutate4ts" | "after-mutate">[] = [
    { kind: "concurrent", id: "lint", label: "lint", after: [], run: passStep },
    {
      kind: "exclusive",
      id: "mutate4ts",
      label: "mutate4ts",
      run: (signal) =>
        new Promise<StepOutcome>((resolve) => {
          signal.addEventListener(
            "abort",
            async () => {
              await Bun.sleep(15);
              restored = true;
              resolve({ kind: "cancelled", stdout: "", stderr: "" });
            },
            { once: true },
          );
          controller.abort();
        }),
    },
    {
      kind: "exclusive",
      id: "after-mutate",
      label: "after-mutate",
      run: async () => {
        secondExclusiveRan = true;
        return { kind: "passed" };
      },
    },
  ];

  const outcome = await runGate(steps, { signal: controller.signal });

  expect(restored).toBe(true);
  expect(secondExclusiveRan).toBe(false);
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) {
    expect(outcome.reason).toBe("aborted");
  }
  expect(outcome.steps.map((s) => [s.id, s.status])).toEqual([
    ["lint", "passed"],
    ["mutate4ts", "cancelled"],
    ["after-mutate", "skipped"],
  ]);
});

test("runGate converts unexpected step rejection into failed step outcome", async () => {
  const steps: readonly GateStep<"boom", never>[] = [
    {
      kind: "concurrent",
      id: "boom",
      label: "boom",
      after: [],
      run: async () => {
        throw new Error("unexpected boom");
      },
    },
  ];

  const outcome = await runGate(steps);
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) {
    expect(outcome.reason).toBe("step-failed");
    expect(outcome.failures[0]?.stderr).toContain("unexpected boom");
  }
});

async function passStep(): Promise<StepOutcome> {
  return { kind: "passed" };
}
