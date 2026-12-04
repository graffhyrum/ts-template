import {
  isGatedFile,
  LCOV_PATH,
  listEligibleSources,
  normalizePath,
  runCoverageTests,
} from "./capture.ts";

// Green baseline for this sample: every gated file is fully covered.
const FUNCTION_THRESHOLD = 100;
const LINE_THRESHOLD = 100;

if (import.meta.main) {
  await main();
}

async function main(): Promise<void> {
  await runCoverageTests("coverage: test");
  await checkCoverageThreshold();
}

export async function checkCoverageThreshold(): Promise<void> {
  const lcovFile = Bun.file(LCOV_PATH);
  if (!(await lcovFile.exists())) {
    process.stderr.write(
      `coverage threshold failed: ${LCOV_PATH} is missing\n`,
    );
    process.exit(1);
  }
  const lcovText = await lcovFile.text();
  const sources = await listEligibleSources();
  reportCoverage(evaluateCoverage(lcovText, sources));
}

function reportCoverage(failures: readonly string[]): void {
  if (failures.length === 0) return;
  process.stderr.write("coverage threshold failed\n");
  for (const failure of failures) process.stderr.write(`${failure}\n`);
  process.exit(1);
}

export function evaluateCoverage(
  lcovText: string,
  sources: readonly string[],
): string[] {
  const gatedSources = sources.map(normalizePath).filter(isGatedFile);
  if (gatedSources.length === 0) return ["no eligible source files"];
  const records = parseLcov(lcovText);
  const missing = missingRecords(records, gatedSources);
  const low = records
    .filter((file) => isGatedFile(normalizePath(file.path)))
    .flatMap(failureForFile);
  return [...missing, ...low];
}

function missingRecords(
  files: readonly FileCoverage[],
  sources: readonly string[],
): string[] {
  const covered = coveredPaths(files);
  return sources.filter((source) => !covered.has(source)).map(missingMessage);
}

function coveredPaths(files: readonly FileCoverage[]): ReadonlySet<string> {
  return new Set(files.map((file) => normalizePath(file.path)));
}

function missingMessage(source: string): string {
  return `${source}: no coverage record`;
}

function failureForFile(file: FileCoverage): string[] {
  const path = normalizePath(file.path);
  const functions = percent(file.functionsHit, file.functionsFound);
  const lines = percent(file.linesHit, file.linesFound);
  if (functions >= FUNCTION_THRESHOLD && lines >= LINE_THRESHOLD) return [];
  return [
    `${path}: ${functions.toFixed(1)}% functions (threshold ${FUNCTION_THRESHOLD}%), ${lines.toFixed(1)}% lines (threshold ${LINE_THRESHOLD}%)`,
  ];
}

function percent(hit: number, found: number): number {
  if (found === 0) return 100;
  return (hit / found) * 100;
}

type FileCoverage = {
  readonly path: string;
  readonly functionsFound: number;
  readonly functionsHit: number;
  readonly linesFound: number;
  readonly linesHit: number;
};

function parseLcov(text: string): readonly FileCoverage[] {
  return text.split("end_of_record").flatMap(parseRecord);
}

function parseRecord(record: string): readonly FileCoverage[] {
  const path = readField(record, "SF:");
  if (path === undefined) return [];
  return [
    {
      path,
      functionsFound: readCount(record, "FNF:"),
      functionsHit: readCount(record, "FNH:"),
      linesFound: readCount(record, "LF:"),
      linesHit: readCount(record, "LH:"),
    },
  ];
}

function readCount(record: string, prefix: string): number {
  const raw = readField(record, prefix);
  if (raw === undefined) return 0;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) return 0;
  return value;
}

function readField(record: string, prefix: string): string | undefined {
  for (const line of record.split("\n")) {
    if (line.startsWith(prefix)) return line.slice(prefix.length).trim();
  }
  return undefined;
}
