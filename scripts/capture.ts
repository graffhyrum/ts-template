export const LCOV_PATH = "coverage/lcov.info";

const SOURCE_GLOB = "src/**/*.ts";
const EXTRA_GATED_FILES: ReadonlySet<string> = new Set(["config.ts"]);
const EXCLUDE_PATTERNS: readonly string[] = [
  "**/*.test.ts",
  "src/client-browser.ts",
];
const COVERAGE_TEST_ARGV: readonly string[] = [
  "bun",
  "test",
  "--coverage",
  "--coverage-reporter=lcov",
];

const sourceMatcher = new Bun.Glob(SOURCE_GLOB);
const excludeMatchers = EXCLUDE_PATTERNS.map(
  (pattern) => new Bun.Glob(pattern),
);

export type Capture = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

export type CaptureOptions = {
  readonly env?: Record<string, string | undefined>;
};

if (import.meta.main && process.argv[2] === "crap4ts") {
  await runCrap4tsStandalone();
}

async function runCrap4tsStandalone(): Promise<void> {
  await runCoverageTests("crap4ts: coverage");
  await runCrap4ts("crap4ts: score");
}

export async function runCoverageTests(label: string): Promise<void> {
  await runChecked(label, COVERAGE_TEST_ARGV, { env: { AGENT: "1" } });
}

export async function runCrap4ts(label: string): Promise<void> {
  await runChecked(label, crap4tsArgv());
}

function crap4tsArgv(): readonly string[] {
  return [
    "crap4ts",
    "-c",
    LCOV_PATH,
    "-f",
    "lcov",
    "--include",
    SOURCE_GLOB,
    "--exclude",
    `{${EXCLUDE_PATTERNS.join(",")}}`,
    "--quiet",
  ];
}

export async function runChecked(
  label: string,
  argv: readonly string[],
  options: CaptureOptions = {},
): Promise<void> {
  const result = await capture(argv, options);
  if (result.exitCode === 0) return;
  reportAndExit(label, result);
}

export async function capture(
  argv: readonly string[],
  options: CaptureOptions = {},
): Promise<Capture> {
  const proc = Bun.spawn([...argv], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...options.env },
  });
  const [stdout, stderr] = await Promise.all([
    readStream(proc.stdout),
    readStream(proc.stderr),
  ]);
  const exitCode = await proc.exited;
  return { exitCode: exitCode ?? 1, stdout, stderr };
}

async function readStream(
  stream: ReadableStream<Uint8Array> | number | null | undefined,
): Promise<string> {
  if (stream == null || typeof stream === "number") return "";
  return new Response(stream).text();
}

export function reportAndExit(label: string, result: Capture): never {
  process.stderr.write(`${label} failed (exit ${result.exitCode})\n`);
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}

export async function listEligibleSources(): Promise<readonly string[]> {
  const found: string[] = [];
  for await (const file of sourceMatcher.scan(".")) {
    const path = normalizePath(file);
    if (!isGatedFile(path)) continue;
    found.push(path);
  }
  await Promise.all(
    [...EXTRA_GATED_FILES].map(async (extra) => {
      if (await Bun.file(extra).exists()) found.push(extra);
    }),
  );
  return found;
}

export function isGatedFile(file: string): boolean {
  const path = normalizePath(file);
  if (excludeMatchers.some((matcher) => matcher.match(path))) return false;
  if (EXTRA_GATED_FILES.has(path)) return true;
  return sourceMatcher.match(path);
}

export function normalizePath(file: string): string {
  const slash = file.replaceAll("\\", "/");
  const cwd = `${process.cwd().replaceAll("\\", "/")}/`;
  const relative = slash.startsWith(cwd) ? slash.slice(cwd.length) : slash;
  if (relative.startsWith("./")) return relative.slice(2);
  return relative;
}
