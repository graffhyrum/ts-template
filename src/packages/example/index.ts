import { greet as createGreeting } from "./lib/impl.ts";

export function greet(name: string): string {
  return createGreeting(name);
}
