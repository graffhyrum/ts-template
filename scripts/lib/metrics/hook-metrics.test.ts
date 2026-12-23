import { expect, test } from "bun:test";
import { appendMetric, durationMs } from "./hook-metrics.ts";

test("durationMs rounds elapsed nanoseconds and clamps a backwards clock to zero", () => {
  expect(durationMs(0, 1_500_000)).toBe(2);
  expect(durationMs(5, 5)).toBe(0);
  expect(durationMs(10, 4)).toBe(0);
});

test("appendMetric writes a pre-commit JSONL record and keeps earlier lines", async () => {
  const path = `/tmp/vet-metrics-${Bun.randomUUIDv7()}.jsonl`;
  try {
    await appendMetric(
      {
        timestamp: "2026-12-11T00:00:00.000Z",
        hook: "pre-commit",
        durationMs: 12,
        fileCount: 2,
        exitCode: 0,
        failedStep: null,
      },
      path,
    );
    await appendMetric(
      {
        timestamp: "2026-12-11T00:00:01.000Z",
        hook: "pre-push",
        durationMs: 40,
        exitCode: 1,
      },
      path,
    );
    const lines = (await Bun.file(path).text()).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      timestamp: "2026-12-11T00:00:00.000Z",
      hook: "pre-commit",
      durationMs: 12,
      fileCount: 2,
      exitCode: 0,
      failedStep: null,
    });
    expect(JSON.parse(lines[1] ?? "")).toEqual({
      timestamp: "2026-12-11T00:00:01.000Z",
      hook: "pre-push",
      durationMs: 40,
      exitCode: 1,
    });
  } finally {
    await Bun.file(path).delete();
  }
});

test("appendMetric preserves a file that does not end in a newline", async () => {
  const path = `/tmp/vet-metrics-${Bun.randomUUIDv7()}.jsonl`;
  try {
    await Bun.write(
      path,
      '{"timestamp":"t","hook":"pre-merge-commit","durationMs":1,"exitCode":0}',
    );
    await appendMetric(
      {
        timestamp: "t2",
        hook: "pre-merge-commit",
        durationMs: 2,
        exitCode: 0,
      },
      path,
    );
    const lines = (await Bun.file(path).text()).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[1] ?? "")).toEqual({
      timestamp: "t2",
      hook: "pre-merge-commit",
      durationMs: 2,
      exitCode: 0,
    });
  } finally {
    await Bun.file(path).delete();
  }
});

test("appendMetric rejects a record that is not a hook metric", async () => {
  const path = `/tmp/vet-metrics-${Bun.randomUUIDv7()}.jsonl`;
  let message = "";
  try {
    await appendMetric({ hook: "nope" }, path);
  } catch (err) {
    message = err instanceof Error ? err.message : String(err);
  }
  expect(message.startsWith("vet metrics:")).toBe(true);
  expect(await Bun.file(path).exists()).toBe(false);
});
