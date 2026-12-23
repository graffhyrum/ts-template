import { expect, test } from "bun:test";

test("documented vet CLI prints usage and rejects unknown flags", async () => {
  const help = await runCli(["bun", "scripts/vet.ts", "--help"]);
  expect(help.exitCode).toBe(0);
  expect(help.stdout).toBe("Usage: bun run vet [--quiet | -q] [--help | -h]\n");
  expect(help.stderr).toBe("");

  const shortHelp = await runCli(["bun", "scripts/vet.ts", "-h"]);
  expect(shortHelp.exitCode).toBe(0);
  expect(shortHelp.stdout).toBe(
    "Usage: bun run vet [--quiet | -q] [--help | -h]\n",
  );

  const bogus = await runCli(["bun", "scripts/vet.ts", "--bogus"]);
  expect(bogus.exitCode).toBe(2);
  expect(bogus.stderr).toBe(
    "unknown argument: --bogus\nUsage: bun run vet [--quiet | -q] [--help | -h]\n",
  );
});

test("documented pre-push CLI rejects an unknown hook name", async () => {
  const result = await runCli(["bun", "scripts/pre-push.ts", "not-a-hook"]);
  expect(result.exitCode).toBe(2);
  expect(result.stderr).toBe(
    "pre-push: expected hook name pre-push or pre-merge-commit\n",
  );
});

test("package.json and git hooks keep invoking documented script paths", async () => {
  const pkg = await Bun.file("package.json").json();
  expect(pkg.scripts.prepare).toBe("bun scripts/setup-hooks.ts");
  expect(pkg.scripts["test:coverage"]).toBe(
    "bun scripts/coverage-threshold.ts",
  );
  expect(pkg.scripts.crap4ts).toBe("bun scripts/crap4ts.ts");
  expect(pkg.scripts.vet).toBe("bun scripts/vet.ts");

  const preCommit = await Bun.file(".githooks/pre-commit").text();
  const prePush = await Bun.file(".githooks/pre-push").text();
  const preMerge = await Bun.file(".githooks/pre-merge-commit").text();
  expect(preCommit).toContain('["bun", "scripts/pre-commit.ts"]');
  expect(prePush).toContain('["bun", "scripts/pre-push.ts", "pre-push"]');
  expect(preMerge).toContain(
    '["bun", "scripts/pre-push.ts", "pre-merge-commit"]',
  );
});

async function runCli(argv: readonly string[]): Promise<{
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  return { exitCode: await proc.exited, stdout, stderr };
}
