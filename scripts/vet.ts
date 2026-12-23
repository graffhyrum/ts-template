import { runVetCli } from "./lib/vet/vet.ts";

if (import.meta.main) {
  await runVetCli();
}
