import { expect, test } from "bun:test";
import {
  parseHookName,
  runFullVet,
  type CommandOutput,
  type FullVetDeps,
} from "./pre-push.ts";

test("parseHookName defaults to pre-push and accepts pre-merge-commit", () => {
  expect(parseHookName([])).toBe("pre-push");
  expect(parseHookName(["pre-push"])).toBe("pre-push");
  expect(parseHookName(["pre-merge-commit"])).toBe("pre-merge-commit");
  expect(parseHookName(["pre-commit"])).toBeUndefined();
});

test("runFullVet records a passing vet run", async () => {
  const harness = createHarness(output(0, "ok\n", ""));
  const code = await runFullVet({ ...harness.deps, hook: "pre-push" });
  expect(code).toBe(0);
  expect(harness.calls).toEqual([["bun", "run", "vet"]]);
  expect(harness.stdout).toEqual([]);
  expect(harness.records[0]).toEqual({
    timestamp: "2026-12-11T00:00:00.000Z",
    hook: "pre-push",
    durationMs: 3,
    exitCode: 0,
  });
});

test("runFullVet forwards output and records a failing pre-merge-commit", async () => {
  const harness = createHarness(output(1, "stdout\n", "stderr\n"));
  const code = await runFullVet({
    ...harness.deps,
    hook: "pre-merge-commit",
  });
  expect(code).toBe(1);
  expect(harness.stdout).toEqual(["stdout\n"]);
  expect(harness.stderr).toEqual(["stderr\n"]);
  expect(harness.records[0]).toMatchObject({
    hook: "pre-merge-commit",
    exitCode: 1,
    durationMs: 3,
  });
});

function createHarness(result: CommandOutput): {
  readonly deps: Omit<FullVetDeps, "hook">;
  readonly calls: string[][];
  readonly records: unknown[];
  readonly stdout: string[];
  readonly stderr: string[];
} {
  const calls: string[][] = [];
  const records: unknown[] = [];
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    calls,
    records,
    stdout,
    stderr,
    deps: {
      run: async (argv) => {
        calls.push([...argv]);
        return result;
      },
      writeStdout: (text) => {
        stdout.push(text);
      },
      writeStderr: (text) => {
        stderr.push(text);
      },
      nowNs: sequenced(2_000_000, 5_000_000),
      timestamp: () => "2026-12-11T00:00:00.000Z",
      append: async (record) => {
        records.push(record);
      },
    },
  };
}

function sequenced(first: number, second: number): () => number {
  const values = [first, second];
  let index = 0;
  return () => {
    const value = values[index] ?? second;
    index += 1;
    return value;
  };
}

function output(
  exitCode: number,
  stdout: string,
  stderr: string,
): CommandOutput {
  return { exitCode, stdout, stderr };
}
