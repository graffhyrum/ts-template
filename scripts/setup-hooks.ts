export type SyncResult = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

export type SyncSpawn = (argv: readonly string[]) => SyncResult;

export type SetupHooksDeps = {
  readonly gitExists: () => Promise<boolean>;
  readonly spawnSync: SyncSpawn;
  readonly writeStderr: (text: string) => void;
};

if (import.meta.main) {
  process.exit(await main());
}

async function main(): Promise<number> {
  return setupHooks();
}

export async function setupHooks(
  deps: SetupHooksDeps = defaultDeps(),
): Promise<number> {
  if (!(await deps.gitExists())) return 0;
  const configured = deps.spawnSync([
    "git",
    "config",
    "core.hooksPath",
    ".githooks",
  ]);
  if (configured.exitCode !== 0 && configured.stderr.length > 0) {
    deps.writeStderr(configured.stderr);
  }
  return configured.exitCode;
}

function defaultDeps(): SetupHooksDeps {
  return {
    gitExists: () => gitDirExists(),
    spawnSync: configureHooksPath,
    writeStderr: (text) => {
      process.stderr.write(text);
    },
  };
}

export async function gitDirExists(path = ".git"): Promise<boolean> {
  const stat = await Bun.file(path)
    .stat()
    .catch(() => undefined);
  if (stat === undefined) return false;
  return stat.isDirectory() || stat.isFile();
}

function configureHooksPath(argv: readonly string[]): SyncResult {
  if (!isHooksConfig(argv)) {
    throw new Error(
      "setup-hooks: expected git config core.hooksPath .githooks",
    );
  }
  const result = Bun.spawnSync(
    ["git", "config", "core.hooksPath", ".githooks"],
    {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return toSyncResult(result);
}

function isHooksConfig(argv: readonly string[]): boolean {
  return (
    argv.length === 4 &&
    argv[0] === "git" &&
    argv[1] === "config" &&
    argv[2] === "core.hooksPath" &&
    argv[3] === ".githooks"
  );
}

function toSyncResult(result: {
  readonly exitCode: number | null;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
}): SyncResult {
  return {
    exitCode: result.exitCode ?? 1,
    stdout: bytesToString(result.stdout),
    stderr: bytesToString(result.stderr),
  };
}

function bytesToString(value: Buffer): string {
  return value.toString();
}
