import { expect, test } from "bun:test";
import { greet } from "../index.ts";

test("greet returns a greeting through the package entry point", () => {
  expect(greet("Ada")).toBe("Hello, Ada!");
});
