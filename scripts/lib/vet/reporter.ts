import type { GateEvent, GateOutcome } from "../gate/gate-plan.ts";
import type { StepRowState } from "../gate/step-result.ts";
import {
  formatDuration,
  formatSummaryLine,
  formatTtyFrame,
  nextSpinnerIndex,
  resolveDisplayMode,
  statusGlyph,
  writeFailures,
} from "./reporter-frame.ts";

export type ReporterMode = "quiet" | "tty" | "stream";

export type WritableTarget = {
  readonly write: (chunk: string) => unknown;
  readonly isTTY?: boolean;
  readonly columns?: number;
  readonly rows?: number;
};

export type ReporterOptions = {
  readonly mode?: ReporterMode | "auto";
  readonly stream?: WritableTarget;
  readonly stdout?: { readonly write: (chunk: string) => unknown };
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly nowNs?: () => number;
  readonly tickIntervalMs?: number;
};

export type Reporter = {
  readonly onEvent: (event: GateEvent) => void;
  readonly dispose: () => void;
};

const CURSOR_HIDE = "\x1b[?25l";
const CURSOR_SHOW = "\x1b[?25h";

export function createReporter(options: ReporterOptions = {}): Reporter {
  const stream = options.stream ?? process.stderr;
  const stdout = options.stdout ?? process.stdout;
  const env = options.env ?? process.env;
  const nowNs = options.nowNs ?? defaultNowNs;
  const tickIntervalMs = options.tickIntervalMs ?? 100;
  const useColor = !(env.NO_COLOR !== undefined && env.NO_COLOR !== "");

  let resolvedMode: ReporterMode =
    options.mode !== undefined && options.mode !== "auto"
      ? options.mode
      : "quiet";
  let gateStartedAtNs = nowNs();
  let rows: StepRowState[] = [];
  let rowsById = new Map<string, StepRowState>();
  let renderedLineCount = 0;
  let spinnerIndex = 0;
  let cursorHidden = false;
  let disposed = false;
  let ticker: ReturnType<typeof setInterval> | undefined;

  const stopTicker = () => {
    if (ticker === undefined) return;
    clearInterval(ticker);
    ticker = undefined;
  };

  const restoreCursor = () => {
    if (!cursorHidden) return;
    stream.write(CURSOR_SHOW);
    cursorHidden = false;
  };

  const renderTty = (finalSummary?: string) => {
    const currentNs = nowNs();
    const maxWidth = Math.max(20, (stream.columns ?? 80) - 1);
    const frame = formatTtyFrame({
      rows,
      gateStartedAtNs,
      currentNs,
      spinnerIndex,
      maxWidth,
      useColor,
      renderedLineCount,
      finalSummary,
    });
    stream.write(frame.output);
    renderedLineCount = frame.lineCount;
  };

  const handleStart = (
    event: Extract<GateEvent, { readonly type: "gate:started" }>,
  ) => {
    resolvedMode = resolveDisplayMode({
      requested: options.mode,
      stream,
      env,
      stepCount: event.steps.length,
    });
    gateStartedAtNs = nowNs();
    rows = event.steps.map((step) => ({ ...step, status: "pending" }));
    rowsById = new Map(rows.map((row) => [row.id, row]));

    if (resolvedMode === "tty") {
      stream.write(CURSOR_HIDE);
      cursorHidden = true;
      renderTty();
      ticker = setInterval(() => {
        spinnerIndex = nextSpinnerIndex(spinnerIndex);
        renderTty();
      }, tickIntervalMs);
      return;
    }

    if (resolvedMode === "stream") {
      stream.write(`vet: running ${event.steps.length} checks\n`);
    }
  };

  const handleFinished = (outcome: GateOutcome) => {
    stopTicker();

    if (!outcome.ok && outcome.reason === "invalid-plan") {
      restoreCursor();
      stream.write(`vet: invalid plan: ${outcome.planError}\n`);
      return;
    }

    const summaryLine = formatSummaryLine(outcome, rows.length);

    if (resolvedMode === "tty") {
      renderTty(summaryLine);
      restoreCursor();
      writeFailures(outcome, stream, stdout);
      return;
    }

    if (resolvedMode === "stream") {
      stream.write(`${summaryLine}\n`);
      writeFailures(outcome, stream, stdout);
      return;
    }

    if (!outcome.ok) {
      writeFailures(outcome, stream, stdout);
    }
  };

  return {
    onEvent: (event) => {
      if (disposed) return;

      switch (event.type) {
        case "gate:started":
          handleStart(event);
          return;

        case "step:started": {
          const row = rowsById.get(event.id);
          if (row !== undefined) {
            row.status = "running";
            row.startedAtNs = nowNs();
          }
          if (resolvedMode === "tty") {
            renderTty();
          } else if (resolvedMode === "stream" && event.kind === "exclusive") {
            stream.write(`▸ ${event.label}...\n`);
          }
          return;
        }

        case "step:finished": {
          const row = rowsById.get(event.id);
          if (row !== undefined) {
            row.status = event.status;
            row.durationMs = event.durationMs;
          }
          if (resolvedMode === "tty") {
            renderTty();
          } else if (resolvedMode === "stream") {
            stream.write(
              `${statusGlyph(event.status)} ${event.label} (${formatDuration(event.durationMs)})\n`,
            );
          }
          return;
        }

        case "step:skipped": {
          const row = rowsById.get(event.id);
          if (row !== undefined) {
            row.status = "skipped";
            row.durationMs = 0;
          }
          if (resolvedMode === "tty") {
            renderTty();
          } else if (resolvedMode === "stream") {
            stream.write(
              `${statusGlyph("skipped")} ${event.label} (skipped)\n`,
            );
          }
          return;
        }

        case "gate:finished":
          handleFinished(event.outcome);
          return;

        default: {
          const unreachable: never = event;
          return unreachable;
        }
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      stopTicker();
      restoreCursor();
    },
  };
}

function defaultNowNs(): number {
  return Bun.nanoseconds();
}
