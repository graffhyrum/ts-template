import { expect, test } from "bun:test";
import {
  gitDirExists,
  setupHooks,
  type SetupHooksDeps,
  type SyncResult,
} from "./setup-hooks.ts";

test("setupHooks skips git config when .git is absent", async () => {
  let configured = false;
  const code = await setupHooks(
    deps({
      gitExists: async () => false,
      spawnSync: () => {
        configured = true;
        return ok();
      },
    }),
  );
  expect(code).toBe(0);
  expect(configured).toBe(false);
});

test("setupHooks sets core.hooksPath when .git exists", async () => {
  const calls: string[][] = [];
  const code = await setupHooks(
    deps({
      gitExists: async () => true,
      spawnSync: (argv) => {
        calls.push([...argv]);
        return ok();
      },
    }),
  );
  expect(code).toBe(0);
  expect(calls).toEqual([["git", "config", "core.hooksPath", ".githooks"]]);
});

test("setupHooks returns the git config failure and writes stderr", async () => {
  const stderr: string[] = [];
  const code = await setupHooks(
    deps({
      gitExists: async () => true,
      spawnSync: () => ({ exitCode: 4, stdout: "", stderr: "boom\n" }),
      writeStderr: (text) => {
        stderr.push(text);
      },
    }),
  );
  expect(code).toBe(4);
  expect(stderr).toEqual(["boom\n"]);
});

test("gitDirExists accepts a directory or a gitdir file and rejects a missing path", async () => {
  expect(await gitDirExists(".")).toBe(true);
  expect(await gitDirExists(`/tmp/missing-git-${Bun.randomUUIDv7()}`)).toBe(
    false,
  );
  const filePath = `/tmp/git-file-${Bun.randomUUIDv7()}`;
  await Bun.write(filePath, "gitdir: /tmp/example\n");
  try {
    expect(await gitDirExists(filePath)).toBe(true);
  } finally {
    await Bun.file(filePath).delete();
  }
});

test("setup-hooks configures hooks with Bun.spawnSync and the hook files invoke bun", async () => {
  const wrapper = await Bun.file("scripts/setup-hooks.ts").text();
  expect(wrapper).toContain('from "./lib/hooks/setup-hooks.ts"');
  const source = await Bun.file("scripts/lib/hooks/setup-hooks.ts").text();
  expect(source).toContain('["git", "config", "core.hooksPath", ".githooks"]');
  expect(source).toContain("Bun.spawnSync");
  const preCommit = await Bun.file(".githooks/pre-commit").text();
  const prePush = await Bun.file(".githooks/pre-push").text();
  const preMerge = await Bun.file(".githooks/pre-merge-commit").text();
  expect(preCommit).toContain('["bun", "scripts/pre-commit.ts"]');
  expect(prePush).toContain('["bun", "scripts/pre-push.ts", "pre-push"]');
  expect(preMerge).toContain(
    '["bun", "scripts/pre-push.ts", "pre-merge-commit"]',
  );
});

function deps(overrides: Partial<SetupHooksDeps>): SetupHooksDeps {
  return {
    gitExists: async () => false,
    spawnSync: () => ok(),
    writeStderr: () => undefined,
    ...overrides,
  };
}

function ok(): SyncResult {
  return { exitCode: 0, stdout: "", stderr: "" };
}
