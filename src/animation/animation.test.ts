import { describe, it, expect } from "vitest";
import type { PrimitiveState } from "@core/index";
import {
  evaluate,
  HIGHLIGHT_EMPHASIS,
  type AnimationSpec,
} from "@animation/animation";

// A base state with a non-default value for each attribute so tests can detect
// which attributes an animation overrides and which it leaves untouched.
const base: PrimitiveState = {
  position: { x: 3, y: -2 },
  opacity: 0.8,
  scale: 1.5,
  rotation: 45,
};

describe("evaluate — fadeIn", () => {
  const spec: AnimationSpec = { kind: "fadeIn", targetId: "a", easing: "linear" };

  it("animates opacity from 0 at alpha=0 (Req 9.2)", () => {
    expect(evaluate(spec, base, 0)).toEqual({ opacity: 0 });
  });

  it("animates opacity to base.opacity at alpha=1 (Req 9.3)", () => {
    expect(evaluate(spec, base, 1)).toEqual({ opacity: base.opacity });
  });

  it("eased-lerps opacity strictly between (Req 9.4)", () => {
    expect(evaluate(spec, base, 0.5).opacity).toBeCloseTo(0.4);
  });

  it("overrides only opacity, leaving other attributes untouched (Req 9.2, 9.3)", () => {
    const out = evaluate(spec, base, 0.5);
    expect(Object.keys(out)).toEqual(["opacity"]);
  });
});

describe("evaluate — fadeOut", () => {
  const spec: AnimationSpec = { kind: "fadeOut", targetId: "a", easing: "linear" };

  it("starts at base.opacity and ends at 0", () => {
    expect(evaluate(spec, base, 0)).toEqual({ opacity: base.opacity });
    expect(evaluate(spec, base, 1)).toEqual({ opacity: 0 });
  });

  it("eased-lerps opacity strictly between", () => {
    expect(evaluate(spec, base, 0.5).opacity).toBeCloseTo(0.4);
  });
});

describe("evaluate — move", () => {
  const spec: AnimationSpec = {
    kind: "move",
    targetId: "a",
    from: { x: 0, y: 0 },
    to: { x: 10, y: -4 },
    easing: "linear",
  };

  it("returns the start position at alpha=0 (Req 9.2)", () => {
    expect(evaluate(spec, base, 0)).toEqual({ position: { x: 0, y: 0 } });
  });

  it("returns the target position at alpha=1 (Req 9.3)", () => {
    expect(evaluate(spec, base, 1)).toEqual({ position: { x: 10, y: -4 } });
  });

  it("interpolates each axis independently (Req 9.4)", () => {
    const out = evaluate(spec, base, 0.5);
    expect(out.position?.x).toBeCloseTo(5);
    expect(out.position?.y).toBeCloseTo(-2);
  });

  it("overrides only position", () => {
    expect(Object.keys(evaluate(spec, base, 0.3))).toEqual(["position"]);
  });
});

describe("evaluate — scale", () => {
  const spec: AnimationSpec = {
    kind: "scale",
    targetId: "a",
    from: 1,
    to: 3,
    easing: "linear",
  };

  it("moves scale from `from` to `to` across alpha", () => {
    expect(evaluate(spec, base, 0)).toEqual({ scale: 1 });
    expect(evaluate(spec, base, 1)).toEqual({ scale: 3 });
    expect(evaluate(spec, base, 0.5).scale).toBeCloseTo(2);
  });
});

describe("evaluate — rotate", () => {
  const spec: AnimationSpec = {
    kind: "rotate",
    targetId: "a",
    fromDeg: 0,
    toDeg: 90,
    easing: "linear",
  };

  it("moves rotation from `fromDeg` to `toDeg` across alpha", () => {
    expect(evaluate(spec, base, 0)).toEqual({ rotation: 0 });
    expect(evaluate(spec, base, 1)).toEqual({ rotation: 90 });
    expect(evaluate(spec, base, 0.5).rotation).toBeCloseTo(45);
  });
});

describe("evaluate — highlight", () => {
  const spec: AnimationSpec = { kind: "highlight", targetId: "a", easing: "linear" };

  it("returns the base scale at both endpoints (Req 9.1)", () => {
    expect(evaluate(spec, base, 0)).toEqual({ scale: base.scale });
    expect(evaluate(spec, base, 1)).toEqual({ scale: base.scale });
  });

  it("peaks at the midpoint with the configured emphasis", () => {
    const out = evaluate(spec, base, 0.5);
    expect(out.scale).toBeCloseTo(base.scale * (1 + HIGHLIGHT_EMPHASIS));
  });

  it("overrides only scale", () => {
    expect(Object.keys(evaluate(spec, base, 0.5))).toEqual(["scale"]);
  });
});

describe("evaluate — easing application", () => {
  it("applies the named easing function to progress (Req 9.4)", () => {
    // easeIn(t) = t*t, so at alpha=0.5 the eased progress is 0.25.
    const spec: AnimationSpec = {
      kind: "scale",
      targetId: "a",
      from: 0,
      to: 1,
      easing: "easeIn",
    };
    expect(evaluate(spec, base, 0.5).scale).toBeCloseTo(0.25);
  });

  it("hits exact endpoints regardless of easing (normalized f(0)=0, f(1)=1)", () => {
    const spec: AnimationSpec = {
      kind: "scale",
      targetId: "a",
      from: 2,
      to: 8,
      easing: "easeInOut",
    };
    expect(evaluate(spec, base, 0).scale).toBe(2);
    expect(evaluate(spec, base, 1).scale).toBe(8);
  });
});

describe("evaluate — determinism (Req 9.5)", () => {
  it("produces equal results for repeated evaluations at the same alpha", () => {
    const spec: AnimationSpec = {
      kind: "move",
      targetId: "a",
      from: { x: 1, y: 2 },
      to: { x: 9, y: -3 },
      easing: "easeOut",
    };
    const first = evaluate(spec, base, 0.37);
    const again = evaluate(spec, base, 0.37);
    expect(again).toEqual(first);
  });
});
