import { appendMetric, durationMs } from "../metrics/hook-metrics.ts";

export type CommandOutput = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

export type HookName = "pre-push" | "pre-merge-commit";

export type FullVetDeps = {
  readonly hook: HookName;
  readonly run: (argv: readonly string[]) => Promise<CommandOutput>;
  readonly writeStdout: (text: string) => void;
  readonly writeStderr: (text: string) => void;
  readonly nowNs: () => number;
  readonly timestamp: () => string;
  readonly append: (record: unknown) => Promise<void>;
};

if (import.meta.main) {
  process.exit(await runPrePushCli());
}

export async function runPrePushCli(
  argv: readonly string[] = process.argv.slice(2),
): Promise<number> {
  const hook = parseHookName(argv);
  if (hook === undefined) {
    process.stderr.write(
      "pre-push: expected hook name pre-push or pre-merge-commit\n",
    );
    return 2;
  }
  return runFullVet({ ...defaultDeps(), hook });
}

export function parseHookName(argv: readonly string[]): HookName | undefined {
  const name = argv[0];
  if (name === undefined || name === "pre-push") return "pre-push";
  if (name === "pre-merge-commit") return "pre-merge-commit";
  return undefined;
}

export async function runFullVet(deps: FullVetDeps): Promise<number> {
  const startedNs = deps.nowNs();
  const result = await deps.run(["bun", "run", "vet"]);
  if (result.exitCode !== 0) writeOutput(deps, result);
  await deps.append({
    timestamp: deps.timestamp(),
    hook: deps.hook,
    durationMs: durationMs(startedNs, deps.nowNs()),
    exitCode: result.exitCode,
  });
  return result.exitCode;
}

function writeOutput(deps: FullVetDeps, result: CommandOutput): void {
  if (result.stdout.length > 0) deps.writeStdout(result.stdout);
  if (result.stderr.length > 0) deps.writeStderr(result.stderr);
}

function defaultDeps(): Omit<FullVetDeps, "hook"> {
  return {
    run: runVet,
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

async function runVet(argv: readonly string[]): Promise<CommandOutput> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  return { exitCode: await proc.exited, stdout: "", stderr: "" };
}
