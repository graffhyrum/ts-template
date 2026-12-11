import { appendMetric, durationMs } from "./hook-metrics.ts";

export type CommandOutput = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

export type CommandRunner = (argv: readonly string[]) => Promise<CommandOutput>;

type TextWriter = (text: string) => void;

export type PreCommitDeps = {
  readonly run: CommandRunner;
  readonly writeStdout: TextWriter;
  readonly writeStderr: TextWriter;
  readonly nowNs: () => number;
  readonly timestamp: () => string;
  readonly append: (record: unknown) => Promise<void>;
};

type HookOutcome = {
  readonly exitCode: number;
  readonly failedStep: string | null;
  readonly fileCount: number;
};

type PorcelainRecord = {
  readonly index: string;
  readonly worktree: string;
  readonly path: string;
};

const CODE_SUFFIXES = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
] as const;
const FMT_SUFFIXES =
  `${CODE_SUFFIXES.join(" ")} .json .jsonc .css .html .md .mdx .yml .yaml .toml`.split(
    " ",
  );

const TS_SUFFIXES = [".ts", ".tsx", ".mts", ".cts"] as const;

if (import.meta.main) {
  process.exit(await main());
}
async function main(): Promise<number> {
  return runPreCommit();
}
export async function runPreCommit(
  deps: PreCommitDeps = defaultDeps(),
): Promise<number> {
  const startedNs = deps.nowNs();
  const outcome = await executePreCommit(deps);
  await deps.append(
    preCommitRecord(deps.timestamp(), startedNs, deps.nowNs(), outcome),
  );
  return outcome.exitCode;
}
async function executePreCommit(deps: PreCommitDeps): Promise<HookOutcome> {
  const status = await deps.run(["git", "status", "--porcelain=v1"]);
  if (status.exitCode !== 0) {
    writeOutput(deps, status);
    return {
      exitCode: status.exitCode,
      failedStep: "git-status",
      fileCount: 0,
    };
  }
  const partial = partiallyStagedPaths(status.stdout);
  if (partial.length > 0) {
    deps.writeStderr(partialStageMessage(partial));
    return {
      exitCode: 1,
      failedStep: "partial-stage",
      fileCount: partial.length,
    };
  }
  const selected = await deps.run(["file-selector", "--staged"]);
  if (selected.exitCode !== 0) {
    writeOutput(deps, selected);
    return {
      exitCode: selected.exitCode,
      failedStep: "file-selector",
      fileCount: 0,
    };
  }
  const files = listPaths(selected.stdout);
  if (files.length === 0) {
    return { exitCode: 0, failedStep: null, fileCount: 0 };
  }
  return runChecks(deps, files);
}
async function runChecks(
  deps: PreCommitDeps,
  files: readonly string[],
): Promise<HookOutcome> {
  const formattable = fmtPaths(files);
  if (formattable.length > 0) {
    const fmt = await runStep(deps, "fmt", fmtArgv(formattable));
    if (fmt !== undefined) return withCount(fmt, files.length);
  }
  const code = codePaths(files);
  const lint = await runCodeStep(deps, "lint", code, lintArgv);
  if (lint !== undefined) return withCount(lint, files.length);
  const sources = tsPaths(code);
  const stepdown = await runCodeStep(deps, "stepdown", sources, stepdownArgv);
  if (stepdown !== undefined) return withCount(stepdown, files.length);
  const rules = await runCodeStep(
    deps,
    "rule-validator",
    code,
    ruleValidatorArgv,
  );
  if (rules !== undefined) return withCount(rules, files.length);
  return { exitCode: 0, failedStep: null, fileCount: files.length };
}
async function runCodeStep(
  deps: PreCommitDeps,
  step: string,
  files: readonly string[],
  argvFor: (paths: readonly string[]) => readonly string[],
): Promise<HookOutcome | undefined> {
  if (files.length === 0) return undefined;
  return runStep(deps, step, argvFor(files));
}
async function runStep(
  deps: PreCommitDeps,
  step: string,
  argv: readonly string[],
): Promise<HookOutcome | undefined> {
  const result = await deps.run(argv);
  if (result.exitCode === 0) return undefined;
  writeOutput(deps, result);
  return { exitCode: result.exitCode, failedStep: step, fileCount: 0 };
}
function withCount(outcome: HookOutcome, fileCount: number): HookOutcome {
  return {
    exitCode: outcome.exitCode,
    failedStep: outcome.failedStep,
    fileCount,
  };
}
function writeOutput(deps: PreCommitDeps, result: CommandOutput): void {
  if (result.stdout.length > 0) deps.writeStdout(result.stdout);
  if (result.stderr.length > 0) deps.writeStderr(result.stderr);
}
function preCommitRecord(
  timestamp: string,
  startedNs: number,
  endedNs: number,
  outcome: HookOutcome,
) {
  return {
    timestamp,
    hook: "pre-commit",
    durationMs: durationMs(startedNs, endedNs),
    fileCount: outcome.fileCount,
    exitCode: outcome.exitCode,
    failedStep: outcome.failedStep,
  };
}
function partiallyStagedPaths(porcelain: string): string[] {
  const paths: string[] = [];
  for (const line of porcelain.split("\n")) {
    const record = porcelainRecord(line.replaceAll("\r", ""));
    if (record === undefined) continue;
    if (!isPartialStage(record)) continue;
    paths.push(record.path);
  }
  return paths;
}
function porcelainRecord(line: string): PorcelainRecord | undefined {
  if (line.length < 4) return undefined;
  const index = line.charAt(0);
  const worktree = line.charAt(1);
  const rest = line.charAt(2) === " " ? line.slice(3) : line.slice(2);
  return { index, worktree, path: displayPath(rest) };
}
function displayPath(rest: string): string {
  const arrow = " -> ";
  const arrowAt = rest.lastIndexOf(arrow);
  const raw = arrowAt === -1 ? rest : rest.slice(arrowAt + arrow.length);
  return unquote(raw);
}

function unquote(path: string): string {
  if (path.length < 2) return path;
  if (!path.startsWith('"') || !path.endsWith('"')) return path;
  const inner = path.slice(1, -1);
  return inner.replaceAll("\\\\", "\\").replaceAll('\\"', '"');
}

function isPartialStage(record: PorcelainRecord): boolean {
  const staged =
    record.index !== " " && record.index !== "?" && record.index !== "!";
  return staged && record.worktree !== " ";
}

function partialStageMessage(paths: readonly string[]): string {
  const lines = paths.map((path) => `  ${path}`).join("\n");
  return `pre-commit: staged files also have unstaged edits:\n${lines}\nStage or discard the worktree edits so the commit matches the index.\n`;
}

function listPaths(stdout: string): string[] {
  const paths: string[] = [];
  for (const line of stdout.split("\n")) {
    const path = line.replaceAll("\r", "");
    if (path.length === 0) continue;
    paths.push(path);
  }
  return paths;
}

function fmtPaths(files: readonly string[]): string[] {
  return files.filter((file) => hasSuffix(file, FMT_SUFFIXES));
}
function fmtArgv(files: readonly string[]): string[] {
  return ["bun", "fmt", "--no-script", "--check", ...files];
}
function lintArgv(files: readonly string[]): string[] {
  return ["oxlint", "--type-aware", ...files];
}
function stepdownArgv(files: readonly string[]): string[] {
  return ["stepdown-rule", "analyze", ...filesFlag(files)];
}
function ruleValidatorArgv(files: readonly string[]): string[] {
  return ["rule-validator", ...filesFlag(files)];
}

function filesFlag(files: readonly string[]): string[] {
  const argv: string[] = [];
  for (const file of files) {
    argv.push("--files", file);
  }
  return argv;
}

function codePaths(files: readonly string[]): string[] {
  return files.filter((file) => hasSuffix(file, CODE_SUFFIXES));
}
function tsPaths(files: readonly string[]): string[] {
  return files.filter((file) => hasSuffix(file, TS_SUFFIXES));
}

function hasSuffix(file: string, suffixes: readonly string[]): boolean {
  return suffixes.some((suffix) => file.endsWith(suffix));
}

function defaultDeps(): PreCommitDeps {
  return {
    run: runCommand,
    writeStdout: (text) => {
      process.stdout.write(text);
    },
    writeStderr: (text) => {
      process.stderr.write(text);
    },
    nowNs: () => Bun.nanoseconds(),
    timestamp: () => new Date().toISOString(),
    append: (record) => appendMetric(record),
  };
}

async function runCommand(argv: readonly string[]): Promise<CommandOutput> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: commandEnv(),
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  return { exitCode: await proc.exited, stdout, stderr };
}

function commandEnv(): Record<string, string | undefined> {
  const localBin = `${process.cwd()}/node_modules/.bin`;
  const separator = process.platform === "win32" ? ";" : ":";
  const current = process.env.PATH ?? "";
  if (current.split(separator).includes(localBin)) {
    return { ...process.env };
  }
  const path =
    current.length > 0 ? `${localBin}${separator}${current}` : localBin;
  return { ...process.env, PATH: path };
}
