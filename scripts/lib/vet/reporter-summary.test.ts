import { expect, test } from "bun:test";
import type { GateEvent, GateOutcome } from "../gate/gate-plan.ts";
import { createReporter, type WritableTarget } from "./reporter.ts";
import {
  formatDuration,
  formatSummaryLine,
  resolveDisplayMode,
} from "./reporter-frame.ts";

test("formatDuration clamps non-positive values and formats ms, seconds, and minutes", () => {
  expect(formatDuration(-5)).toBe("0ms");
  expect(formatDuration(Number.NaN)).toBe("0ms");
  expect(formatDuration(42)).toBe("42ms");
  expect(formatDuration(999.6)).toBe("1.00s");
  expect(formatDuration(1240)).toBe("1.24s");
  expect(formatDuration(65000)).toBe("1m 05s");
});

test("resolveDisplayMode honors explicit mode, TTY, CI, TERM, and row budget", () => {
  expect(
    resolveDisplayMode({
      requested: "quiet",
      stream: { write: () => undefined, isTTY: true, rows: 40 },
      env: {},
      stepCount: 10,
    }),
  ).toBe("quiet");
  expect(
    resolveDisplayMode({
      stream: { write: () => undefined, isTTY: false, rows: 40 },
      env: {},
      stepCount: 10,
    }),
  ).toBe("stream");
  expect(
    resolveDisplayMode({
      stream: { write: () => undefined, isTTY: true, rows: 40 },
      env: { CI: "true" },
      stepCount: 10,
    }),
  ).toBe("stream");
  expect(
    resolveDisplayMode({
      stream: { write: () => undefined, isTTY: true, rows: 13 },
      env: {},
      stepCount: 10,
    }),
  ).toBe("tty");
});

test("formatSummaryLine reports passed, failed, and aborted counts", () => {
  expect(
    formatSummaryLine(
      {
        ok: true,
        exitCode: 0,
        totalDurationMs: 1282,
        steps: [
          { id: "fmt", label: "fmt", status: "passed", durationMs: 20 },
          { id: "lint", label: "lint", status: "passed", durationMs: 30 },
        ],
      },
      2,
    ),
  ).toBe("vet: 2/2 checks passed (1.28s)");
});

test("stream reporter emits clean append-only lines without ANSI escapes", () => {
  const errSink = createMemoryStream({ isTTY: false });
  const outSink = createMemoryStream();
  const reporter = createReporter({
    mode: "auto",
    stream: errSink.stream,
    stdout: outSink.stream,
  });
  reporter.onEvent({
    type: "gate:started",
    steps: [
      { id: "lint", label: "lint", kind: "concurrent" },
      { id: "mutate4ts", label: "mutate4ts", kind: "exclusive" },
    ],
  });
  reporter.onEvent({
    type: "step:started",
    id: "lint",
    label: "lint",
    kind: "concurrent",
  });
  reporter.onEvent({
    type: "step:finished",
    id: "lint",
    label: "lint",
    status: "passed",
    durationMs: 42,
  });
  reporter.onEvent({
    type: "step:started",
    id: "mutate4ts",
    label: "mutate4ts",
    kind: "exclusive",
  });
  reporter.onEvent({
    type: "step:finished",
    id: "mutate4ts",
    label: "mutate4ts",
    status: "passed",
    durationMs: 1240,
  });
  reporter.onEvent({
    type: "gate:finished",
    outcome: {
      ok: true,
      exitCode: 0,
      totalDurationMs: 1282,
      steps: [
        { id: "lint", label: "lint", status: "passed", durationMs: 42 },
        {
          id: "mutate4ts",
          label: "mutate4ts",
          status: "passed",
          durationMs: 1240,
        },
      ],
    },
  });
  reporter.dispose();
  const output = errSink.text();
  expect(output).not.toContain("\x1b[");
  expect(output).toBe(
    [
      "vet: running 2 checks",
      "✓ lint (42ms)",
      "▸ mutate4ts...",
      "✓ mutate4ts (1.24s)",
      "vet: 2/2 checks passed (1.28s)",
      "",
    ].join("\n"),
  );
});

test("stream reporter formats duration summaries for boundary values", () => {
  for (const [totalDurationMs, expected] of [
    [-5, "0ms"],
    [Number.NaN, "0ms"],
    [42, "42ms"],
    [999.6, "1.00s"],
    [1240, "1.24s"],
    [65000, "1m 05s"],
  ] as const) {
    const output = captureSummaryOutput(
      { ok: true, exitCode: 0, totalDurationMs, steps: [] },
      [],
    );
    expect(output).toContain(`vet: 0/0 checks passed (${expected})`);
  }
});
test("stream reporter summarizes passed, failed, and aborted outcomes", () => {
  expect(
    captureSummaryOutput(
      {
        ok: true,
        exitCode: 0,
        totalDurationMs: 1282,
        steps: [
          { id: "fmt", label: "fmt", status: "passed", durationMs: 20 },
          { id: "lint", label: "lint", status: "passed", durationMs: 30 },
        ],
      },
      [
        { id: "fmt", label: "fmt", kind: "concurrent" },
        { id: "lint", label: "lint", kind: "concurrent" },
      ],
    ),
  ).toContain("vet: 2/2 checks passed (1.28s)");
  expect(
    captureSummaryOutput(failedOutcome(), [
      { id: "lint", label: "lint", kind: "concurrent" },
    ]),
  ).toContain("vet: 1 failed, 0/1 passed (10ms)");
  expect(
    captureSummaryOutput(
      {
        ok: false,
        reason: "aborted",
        exitCode: 130,
        totalDurationMs: 500,
        steps: [{ id: "fmt", label: "fmt", status: "passed", durationMs: 20 }],
        failures: [],
      },
      [
        { id: "fmt", label: "fmt", kind: "concurrent" },
        { id: "lint", label: "lint", kind: "concurrent" },
      ],
    ),
  ).toContain("vet: aborted (1/1 passed, 500ms)");
});
function captureSummaryOutput(
  outcome: GateOutcome,
  steps: Extract<
    GateEvent,
    {
      readonly type: "gate:started";
    }
  >["steps"],
): string {
  const errSink = createMemoryStream();
  const reporter = createReporter({ mode: "stream", stream: errSink.stream });
  reporter.onEvent({ type: "gate:started", steps });
  reporter.onEvent({ type: "gate:finished", outcome });
  reporter.dispose();
  return errSink.text();
}

function createMemoryStream(
  props: {
    readonly isTTY?: boolean;
    readonly columns?: number;
    readonly rows?: number;
  } = {},
): {
  readonly stream: WritableTarget;
  readonly text: () => string;
} {
  const chunks: string[] = [];
  return {
    stream: {
      write: (chunk) => {
        chunks.push(chunk);
        return true;
      },
      isTTY: props.isTTY,
      columns: props.columns,
      rows: props.rows,
    },
    text: () => chunks.join(""),
  };
}
function failedOutcome(): GateOutcome {
  return {
    ok: false,
    reason: "step-failed",
    exitCode: 1,
    totalDurationMs: 10,
    steps: [{ id: "lint", label: "lint", status: "failed", durationMs: 10 }],
    failures: [
      {
        id: "lint",
        label: "lint",
        exitCode: 1,
        stdout: "lint stdout detail\n",
        stderr: "lint error detail\n",
      },
    ],
  };
}
