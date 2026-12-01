import { describe, it, expect } from "vitest";
import fc from "fast-check";

// Scaffold smoke test: verifies the Vitest runner and the fast-check
// property-based testing dependency are wired up correctly. Replaced/expanded
// by real tests in subsequent tasks.
describe("scaffold", () => {
  it("runs unit tests with Vitest", () => {
    expect(1 + 1).toBe(2);
  });

  it("runs property-based tests with fast-check", () => {
    // Feature: vivace-core, scaffold smoke property: addition is commutative.
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        return a + b === b + a;
      }),
      { numRuns: 100 },
    );
  });
});
