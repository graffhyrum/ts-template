import { expect, test } from "bun:test";
import { validateStepGraph } from "../gate/gate-plan.ts";
import { parseVetArgs, VET_STEPS } from "./vet.ts";

test("parseVetArgs parses run, quiet, help, and rejects unknown flags", () => {
  expect(parseVetArgs([])).toEqual({ kind: "run", quiet: false });
  expect(parseVetArgs(["--quiet"])).toEqual({ kind: "run", quiet: true });
  expect(parseVetArgs(["-q"])).toEqual({ kind: "run", quiet: true });
  expect(parseVetArgs(["--help"])).toEqual({ kind: "help" });
  expect(parseVetArgs(["-h"])).toEqual({ kind: "help" });
  expect(parseVetArgs(["--quiet", "-h"])).toEqual({ kind: "help" });
  expect(parseVetArgs(["--bogus"])).toEqual({
    kind: "error",
    message: "unknown argument: --bogus",
  });
});

test("VET_STEPS defines a valid DAG with expected dependencies and exclusive mutate4ts tail", () => {
  expect(validateStepGraph(VET_STEPS)).toEqual({ ok: true });
  expect(VET_STEPS.map((step) => step.id)).toEqual([
    "fmt",
    "audit",
    "typecheck",
    "lint",
    "lint:boundaries",
    "stepdown",
    "test",
    "coverage-threshold",
    "crap4ts",
    "mutate4ts",
  ]);

  const byId = new Map(VET_STEPS.map((step) => [step.id, step]));
  const coverage = byId.get("coverage-threshold");
  const crap4ts = byId.get("crap4ts");
  const mutate4ts = byId.get("mutate4ts");

  expect(coverage?.kind).toBe("concurrent");
  if (coverage?.kind === "concurrent") {
    expect(coverage.after).toEqual(["test"]);
  }
  expect(crap4ts?.kind).toBe("concurrent");
  if (crap4ts?.kind === "concurrent") {
    expect(crap4ts.after).toEqual(["test"]);
  }
  expect(mutate4ts?.kind).toBe("exclusive");
});
