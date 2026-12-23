import { expect, test } from "bun:test";
import { capture, runCommandStep } from "./capture.ts";

test("capture returns pre-aborted result without spawning and spawn-error for missing binary", async () => {
  const controller = new AbortController();
  controller.abort();

  const aborted = await capture(["nonexistent-binary-should-not-spawn"], {
    signal: controller.signal,
    interruptSignal: "SIGINT",
  });
  expect(aborted).toEqual({
    kind: "aborted",
    exitCode: 130,
    stdout: "",
    stderr: "",
    durationMs: 0,
  });

  const spawnError = await runCommandStep([
    "definitely-nonexistent-command-xyz-999",
  ]);
  expect(spawnError.kind).toBe("failed");
  if (spawnError.kind === "failed") {
    expect(spawnError.exitCode).toBe(127);
    expect(spawnError.stderr.length).toBeGreaterThan(0);
  }
});

test("capture forwards custom interruptSignal without SIGKILL escalation when killTimeoutMs is null", async () => {
  const controller = new AbortController();
  const readyPath = `/tmp/vet-capture-ready-${Bun.randomUUIDv7()}.flag`;
  const script = [
    'process.on("SIGINT", async () => {',
    '  process.stdout.write("cleaning\\n");',
    "  await Bun.sleep(20);",
    '  process.stdout.write("restored\\n");',
    "  process.exit(0);",
    "});",
    `await Bun.write(${JSON.stringify(readyPath)}, "ready");`,
    "await Bun.sleep(5000);",
  ].join("\n");

  try {
    const resultPromise = capture(["bun", "-e", script], {
      signal: controller.signal,
      interruptSignal: "SIGINT",
      killTimeoutMs: null,
    });

    for (let i = 0; i < 200; i += 1) {
      if (await Bun.file(readyPath).exists()) break;
      await Bun.sleep(5);
    }
    controller.abort();
    const result = await resultPromise;

    expect(result.kind).toBe("aborted");
    if (result.kind === "aborted") {
      expect(result.stdout).toContain("restored");
      expect(result.exitCode).toBe(0);
    }
  } finally {
    if (await Bun.file(readyPath).exists()) {
      await Bun.file(readyPath).delete();
    }
  }
});
