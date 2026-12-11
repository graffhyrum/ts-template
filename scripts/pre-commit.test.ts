import { expect, test } from "bun:test";
import {
  runPreCommit,
  type CommandOutput,
  type PreCommitDeps,
} from "./pre-commit.ts";

test("runPreCommit rejects a staged file that also has unstaged edits", async () => {
  const harness = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(0, "MM src/store.ts\nAM src/new.ts\nM  src/clean.ts\n"),
    },
  ]);
  const code = await runPreCommit(harness.deps);
  expect(code).toBe(1);
  expect(harness.stderr.join("")).toContain("src/store.ts");
  expect(harness.stderr.join("")).toContain("src/new.ts");
  expect(harness.stderr.join("")).not.toContain("src/clean.ts");
  expect(harness.calls).toHaveLength(1);
  expect(harness.records[0]).toMatchObject({
    hook: "pre-commit",
    exitCode: 1,
    failedStep: "partial-stage",
    fileCount: 2,
  });
});

test("runPreCommit exits 0 and skips checks when file-selector selects nothing", async () => {
  const harness = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(0, " M README.md\n?? notes.txt\n"),
    },
    {
      match: (argv) => argv[0] === "file-selector",
      result: output(0, ""),
    },
  ]);
  const code = await runPreCommit(harness.deps);
  expect(code).toBe(0);
  expect(harness.calls.map((argv) => argv[0])).toEqual([
    "git",
    "file-selector",
  ]);
  expect(harness.records[0]).toMatchObject({
    hook: "pre-commit",
    exitCode: 0,
    failedStep: null,
    fileCount: 0,
    durationMs: 3,
  });
});

test("runPreCommit runs fmt, oxlint, stepdown, and rule-validator on staged files", async () => {
  const harness = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(0, 'M  src/store.ts\nA  "docs/note.md"\n'),
    },
    {
      match: (argv) => argv[0] === "file-selector",
      result: output(0, "src/store.ts\ndocs/note.md\n"),
    },
    { match: (argv) => argv[0] === "bun", result: output(0, "") },
    { match: (argv) => argv[0] === "oxlint", result: output(0, "") },
    { match: (argv) => argv[0] === "stepdown-rule", result: output(0, "") },
    { match: (argv) => argv[0] === "rule-validator", result: output(0, "") },
  ]);
  const code = await runPreCommit(harness.deps);
  expect(code).toBe(0);
  expect(harness.calls[2]).toEqual([
    "bun",
    "fmt",
    "--no-script",
    "--check",
    "src/store.ts",
    "docs/note.md",
  ]);
  expect(harness.calls[3]).toEqual(["oxlint", "--type-aware", "src/store.ts"]);
  expect(harness.calls[4]).toEqual([
    "stepdown-rule",
    "analyze",
    "--files",
    "src/store.ts",
  ]);
  expect(harness.calls[5]).toEqual([
    "rule-validator",
    "--files",
    "src/store.ts",
  ]);
  expect(harness.records[0]).toMatchObject({
    failedStep: null,
    fileCount: 2,
    exitCode: 0,
  });
});

test("runPreCommit does not pass files bun fmt cannot parse", async () => {
  const harness = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(0, "M  bun.lock\nA  .gitignore\nM  src/store.ts\n"),
    },
    {
      match: (argv) => argv[0] === "file-selector",
      result: output(0, "bun.lock\n.gitignore\nsrc/store.ts\n"),
    },
    { match: (argv) => argv[0] === "bun", result: output(0, "") },
    { match: (argv) => argv[0] === "oxlint", result: output(0, "") },
    { match: (argv) => argv[0] === "stepdown-rule", result: output(0, "") },
    { match: (argv) => argv[0] === "rule-validator", result: output(0, "") },
  ]);
  expect(await runPreCommit(harness.deps)).toBe(0);
  expect(harness.calls[2]).toEqual([
    "bun",
    "fmt",
    "--no-script",
    "--check",
    "src/store.ts",
  ]);
});

test("runPreCommit stops at the first failing check and records that step", async () => {
  const harness = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(0, "M  src/store.ts\n"),
    },
    {
      match: (argv) => argv[0] === "file-selector",
      result: output(0, "src/store.ts\n"),
    },
    { match: (argv) => argv[0] === "bun", result: output(0, "") },
    {
      match: (argv) => argv[0] === "oxlint",
      result: output(1, "", "lint failed\n"),
    },
  ]);
  const code = await runPreCommit(harness.deps);
  expect(code).toBe(1);
  expect(harness.stderr).toEqual(["lint failed\n"]);
  expect(harness.calls.map((argv) => argv[0])).toEqual([
    "git",
    "file-selector",
    "bun",
    "oxlint",
  ]);
  expect(harness.records[0]).toMatchObject({
    failedStep: "lint",
    exitCode: 1,
    fileCount: 1,
  });
});

test("runPreCommit reports file-selector and git status failures", async () => {
  const selector = createHarness([
    { match: (argv) => argv[0] === "git", result: output(0, "") },
    {
      match: (argv) => argv[0] === "file-selector",
      result: output(2, "", "not a git repository\n"),
    },
  ]);
  expect(await runPreCommit(selector.deps)).toBe(2);
  expect(selector.records[0]).toMatchObject({ failedStep: "file-selector" });

  const status = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(128, "", "fatal: not a git repository\n"),
    },
  ]);
  expect(await runPreCommit(status.deps)).toBe(128);
  expect(status.records[0]).toMatchObject({
    failedStep: "git-status",
    fileCount: 0,
  });
  expect(status.stderr.join("")).toContain("not a git repository");
});

test("partially staged renames use the new path", async () => {
  const harness = createHarness([
    {
      match: (argv) => argv[0] === "git",
      result: output(0, 'RM "old name.ts" -> "new name.ts"\n'),
    },
  ]);
  expect(await runPreCommit(harness.deps)).toBe(1);
  expect(harness.stderr.join("")).toContain("new name.ts");
  expect(harness.stderr.join("")).not.toContain("old name.ts");
});

type Scripted = {
  readonly match: (argv: readonly string[]) => boolean;
  readonly result: CommandOutput;
};

function createHarness(script: readonly Scripted[]): {
  readonly deps: PreCommitDeps;
  readonly calls: string[][];
  readonly records: unknown[];
  readonly stdout: string[];
  readonly stderr: string[];
} {
  const calls: string[][] = [];
  const records: unknown[] = [];
  const stdout: string[] = [];
  const stderr: string[] = [];
  const deps: PreCommitDeps = {
    run: async (argv) => {
      calls.push([...argv]);
      const found = script.find((step) => step.match(argv));
      if (found === undefined) return output(97, "", "unexpected command\n");
      return found.result;
    },
    writeStdout: (text) => {
      stdout.push(text);
    },
    writeStderr: (text) => {
      stderr.push(text);
    },
    nowNs: sequenced(1_000_000, 4_000_000),
    timestamp: () => "2026-12-11T00:00:00.000Z",
    append: async (record) => {
      records.push(record);
    },
  };
  return { deps, calls, records, stdout, stderr };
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

function output(exitCode: number, stdout = "", stderr = ""): CommandOutput {
  return { exitCode, stdout, stderr };
}
