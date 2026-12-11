import { type } from "arktype";

export const VET_METRICS_PATH = ".vet-metrics.jsonl";

const preCommitMetric = type({
  timestamp: "string",
  hook: "'pre-commit'",
  durationMs: "number.integer>=0",
  fileCount: "number.integer>=0",
  exitCode: "number.integer",
  failedStep: "string | null",
});

const fullVetMetric = type({
  timestamp: "string",
  hook: "'pre-push' | 'pre-merge-commit'",
  durationMs: "number.integer>=0",
  exitCode: "number.integer",
});

const metricRecord = preCommitMetric.or(fullVetMetric);

export type MetricRecord = typeof metricRecord.infer;

export async function appendMetric(
  value: unknown,
  path = VET_METRICS_PATH,
): Promise<void> {
  const record = parseMetric(value);
  const line = `${serializeMetric(record)}\n`;
  const existing = await existingText(path);
  const body =
    existing.length === 0 || existing.endsWith("\n")
      ? existing
      : `${existing}\n`;
  await Bun.write(path, `${body}${line}`);
}

export function durationMs(startedNs: number, endedNs: number): number {
  const delta = endedNs - startedNs;
  if (delta <= 0) return 0;
  return Math.round(delta / 1_000_000);
}

function parseMetric(value: unknown): MetricRecord {
  const parsed = metricRecord(value);
  if (parsed instanceof type.errors) {
    throw new Error(`vet metrics: ${parsed.summary}`);
  }
  return parsed;
}

function serializeMetric(record: MetricRecord): string {
  if (record.hook === "pre-commit") {
    return JSON.stringify({
      timestamp: record.timestamp,
      hook: record.hook,
      durationMs: record.durationMs,
      fileCount: record.fileCount,
      exitCode: record.exitCode,
      failedStep: record.failedStep,
    });
  }
  return JSON.stringify({
    timestamp: record.timestamp,
    hook: record.hook,
    durationMs: record.durationMs,
    exitCode: record.exitCode,
  });
}

async function existingText(path: string): Promise<string> {
  const file = Bun.file(path);
  if (!(await file.exists())) return "";
  return file.text();
}
