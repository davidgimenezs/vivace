// Property-based tests for the Scene Engine's object management and format
// selection (tasks 6.3, 6.4, 6.5).
//
// These validate three correctness properties from design.md "Correctness
// Properties", placed next to the SceneEngine implementation so regressions
// surface early:
//   - Property 6: Selecting an undefined format is rejected and inert (Req 5.7)
//   - Property 7: Primitive membership in rendered frames        (Req 6.2, 6.7)
//   - Property 8: Default attributes on add                      (Req 6.6)
// Each property runs at least 100 fast-check iterations (200 here).

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { isErr, isOk } from "@core/index";
import { BUILTIN_FORMATS } from "./format";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  DEFAULT_OPACITY,
  DEFAULT_POSITION,
  DEFAULT_ROTATION,
  DEFAULT_SCALE,
  Primitive,
  ShapePrimitive,
  TextPrimitive,
} from "./primitive";
import { SceneEngine } from "./scene-engine";

const NUM_RUNS = 200;

/** The ids of every defined built-in output format. */
const DEFINED_FORMAT_IDS = BUILTIN_FORMATS.map((fmt) => fmt.id);

describe("Property 6: Selecting an undefined format is rejected and inert", () => {
  /**
   * Any format identifier not present in the defined set. Built-in ids are
   * filtered out so the generator only ever produces undefined ids; a handful
   * of near-misses and the empty string are mixed in explicitly.
   */
  const undefinedFormatId: fc.Arbitrary<string> = fc
    .oneof(
      fc.string(),
      fc.constantFrom("", "youtube", "vertical", "square", "YOUTUBE_HD", "hd", "1080p"),
    )
    .filter((id) => !DEFINED_FORMAT_IDS.includes(id));

  /** A defined built-in id, used as the established prior active format. */
  const validPriorId: fc.Arbitrary<string> = fc.constantFrom(...DEFINED_FORMAT_IDS);

  // Feature: vivace-core, Property 6: *For any* format identifier not present in the defined format set, `setActiveFormat` returns a localized error and leaves the currently active Output_Format unchanged.
  // Validates: Requirements 5.7
  it("rejects an undefined id with a localized error and leaves the active format unchanged", () => {
    fc.assert(
      fc.property(validPriorId, undefinedFormatId, (priorId, badId) => {
        const engine = new SceneEngine();

        // Establish a known, valid prior active format.
        expect(isOk(engine.setActiveFormat(priorId))).toBe(true);
        const before = engine.activeFormat();

        // Selecting an undefined id is rejected with the localized error that
        // lists the available format ids.
        const result = engine.setActiveFormat(badId);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error.key).toBe("error.format.undefined");
          expect(result.error.params?.formatId).toBe(badId);
          const available = result.error.params?.availableIds ?? "";
          for (const id of DEFINED_FORMAT_IDS) {
            expect(available).toContain(id);
          }
        }

        // The active format is inert: unchanged from before the rejected call.
        expect(engine.activeFormat()).toEqual(before);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 7: Primitive membership in rendered frames", () => {
  /**
   * A sequence of add/remove operations. An `add` appends a uniquely labelled
   * primitive; a `remove` deletes one currently-present primitive selected by
   * `idx` (taken modulo the present count, so it is always in range).
   */
  const operationArb = fc.array(
    fc.oneof(
      fc.record({ kind: fc.constant("add" as const) }),
      fc.record({ kind: fc.constant("remove" as const), idx: fc.nat() }),
    ),
    { minLength: 0, maxLength: 40 },
  );

  /**
   * Collect the set of text labels present in a rendered display list. The
   * display list is produced by walking the primitive tree from the scene root
   * (each {@link TextPrimitive} emits one `text` draw command carrying its
   * label), matching how the engine resolves a frame's draw commands.
   */
  function renderedLabels(engine: SceneEngine): Set<string> {
    const root = engine.getScene().root;
    const commands = root.toDrawCommands(root.state());
    const labels = new Set<string>();
    for (const cmd of commands) {
      if (cmd.kind === "text") {
        labels.add(cmd.text);
      }
    }
    return labels;
  }

  // Feature: vivace-core, Property 7: *For any* sequence of add and remove operations, a Visual_Primitive appears in the rendered display list if and only if it has been added to the Scene and not subsequently removed.
  // Validates: Requirements 6.2, 6.7
  it("renders exactly the primitives that were added and not subsequently removed", () => {
    fc.assert(
      fc.property(operationArb, (operations) => {
        const engine = new SceneEngine();
        // Model of currently-present primitives: id -> unique label.
        const present = new Map<string, string>();
        let counter = 0;

        for (const op of operations) {
          if (op.kind === "add") {
            const label = `prim-${counter}`;
            counter += 1;
            const primitive = new TextPrimitive({ text: label });
            engine.addPrimitive(null, primitive);
            present.set(primitive.id, label);
          } else if (present.size > 0) {
            const ids = [...present.keys()];
            const id = ids[op.idx % ids.length];
            engine.removePrimitive(id);
            present.delete(id);
          }
        }

        const expected = new Set(present.values());
        const actual = renderedLabels(engine);

        // A primitive appears in the rendered display list iff it was added and
        // not subsequently removed (set equality captures both directions).
        expect(actual).toEqual(expected);

        // And each present primitive is still findable while removed ones are not.
        for (const id of present.keys()) {
          expect(engine.getPrimitive(id)).toBeDefined();
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 8: Default attributes on add", () => {
  /**
   * A newly constructed primitive of an arbitrary kind, created WITHOUT any
   * explicit state options so it carries the engine's default attributes
   * (Requirement 6.6). Each factory omits position/opacity/scale/rotation.
   */
  const defaultPrimitiveArb: fc.Arbitrary<Primitive> = fc.oneof(
    fc.string().map((text) => new TextPrimitive({ text })),
    fc.constantFrom("rect" as const, "ellipse" as const).map((shape) => new ShapePrimitive({ shape })),
    fc.constant(null).map(() => new ArrowPrimitive({})),
    fc.constant(null).map(() => new ContainerPrimitive({})),
    fc.record({
      source: fc.string(),
      language: fc.constantFrom("c", "cpp", "java", "python", "plaintext"),
    }).map(({ source, language }) => new CodeBlock({ source, language })),
  );

  // Feature: vivace-core, Property 8: *For any* newly added Visual_Primitive, its position equals the Logical_Unit_Space origin, its opacity equals 1.0, its scale equals 1.0, and its rotation equals 0.0 degrees.
  // Validates: Requirements 6.6
  it("initializes newly added primitives at origin with opacity 1.0, scale 1.0, rotation 0.0", () => {
    fc.assert(
      fc.property(defaultPrimitiveArb, (primitive) => {
        const engine = new SceneEngine();
        engine.addPrimitive(null, primitive);

        const added = engine.getPrimitive(primitive.id);
        expect(added).toBeDefined();
        if (added === undefined) {
          return;
        }

        // Position at the logical-space origin (0, 0).
        expect(added.position).toEqual({ x: DEFAULT_POSITION.x, y: DEFAULT_POSITION.y });
        expect(added.position).toEqual({ x: 0, y: 0 });
        // Full opacity, unit scale, zero rotation.
        expect(added.opacity).toBe(DEFAULT_OPACITY);
        expect(added.opacity).toBe(1.0);
        expect(added.scale).toBe(DEFAULT_SCALE);
        expect(added.scale).toBe(1.0);
        expect(added.rotation).toBe(DEFAULT_ROTATION);
        expect(added.rotation).toBe(0.0);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 9: Container translation preserves child offsets", () => {
  /** Bounded, finite logical coordinates (negatives and zero included). */
  const coord = fc.double({ min: -1000, max: 1000, noNaN: true });
  const vec2Arb: fc.Arbitrary<{ x: number; y: number }> = fc.record({ x: coord, y: coord });

  /** A leaf (non-container) primitive at a random logical position. */
  const leafArb: fc.Arbitrary<Primitive> = fc.oneof(
    vec2Arb.map((position) => new TextPrimitive({ text: "leaf", position })),
    fc
      .tuple(vec2Arb, fc.constantFrom("rect" as const, "ellipse" as const))
      .map(([position, shape]) => new ShapePrimitive({ shape, position })),
  );

  /**
   * A container at a random position holding up to four children. Children may
   * themselves be containers (down to `depth` levels), so the generated tree
   * exercises nested-container translation.
   */
  function containerArb(depth: number): fc.Arbitrary<ContainerPrimitive> {
    const childArb: fc.Arbitrary<Primitive> =
      depth <= 0 ? leafArb : fc.oneof(leafArb, containerArb(depth - 1));
    return fc
      .tuple(vec2Arb, fc.array(childArb, { minLength: 0, maxLength: 4 }))
      .map(([position, children]) => new ContainerPrimitive({ position, children }));
  }

  /** Every descendant of a container (children, grandchildren, ...). */
  function collectDescendants(container: ContainerPrimitive): Primitive[] {
    const out: Primitive[] = [];
    for (const child of container.children) {
      out.push(child);
      if (child instanceof ContainerPrimitive) {
        out.push(...collectDescendants(child));
      }
    }
    return out;
  }

  // Feature: vivace-core, Property 9: *For any* Container with any set of child Visual_Primitives and *any* logical translation, after moving the Container every child's logical-space offset relative to the Container is unchanged (equivalently, each child is translated by the same vector as the Container).
  // Validates: Requirements 6.4
  it("translates every descendant by the same delta, preserving each offset relative to the container", () => {
    fc.assert(
      fc.property(containerArb(3), vec2Arb, (container, target) => {
        const engine = new SceneEngine();
        engine.addPrimitive(null, container);

        const descendants = collectDescendants(container);
        // Capture, per descendant, its absolute position and its offset relative
        // to the container before the move.
        const before = new Map<string, { pos: { x: number; y: number }; offset: { x: number; y: number } }>();
        const oldContainerPos = { x: container.position.x, y: container.position.y };
        for (const d of descendants) {
          before.set(d.id, {
            pos: { x: d.position.x, y: d.position.y },
            offset: { x: d.position.x - oldContainerPos.x, y: d.position.y - oldContainerPos.y },
          });
        }

        engine.movePrimitive(container.id, target);

        // The container itself moved to the target position.
        expect(container.position.x).toBeCloseTo(target.x, 6);
        expect(container.position.y).toBeCloseTo(target.y, 6);

        const delta = { x: target.x - oldContainerPos.x, y: target.y - oldContainerPos.y };
        for (const d of descendants) {
          const prior = before.get(d.id);
          expect(prior).toBeDefined();
          if (prior === undefined) {
            return;
          }
          // Each descendant translated by the same delta as the container...
          expect(d.position.x).toBeCloseTo(prior.pos.x + delta.x, 6);
          expect(d.position.y).toBeCloseTo(prior.pos.y + delta.y, 6);
          // ...so its offset relative to the (now moved) container is unchanged.
          expect(d.position.x - container.position.x).toBeCloseTo(prior.offset.x, 6);
          expect(d.position.y - container.position.y).toBeCloseTo(prior.offset.y, 6);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 10: Invalid attribute writes are rejected and non-destructive", () => {
  /** A valid prior opacity in the inclusive range [0.0, 1.0]. */
  const validOpacity = fc.double({ min: 0, max: 1, noNaN: true });
  /** A valid prior scale in the half-open range (0.0, 1000.0]. */
  const validScale = fc.double({ min: Number.MIN_VALUE, max: 1000, noNaN: true });

  /** Opacity values outside [0.0, 1.0] (including NaN and infinities). */
  const invalidOpacity: fc.Arbitrary<number> = fc
    .oneof(
      fc.double({ min: -1e6, max: 1e6, noNaN: true }),
      fc.constantFrom(NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.0001, 1.0001, -1, 2),
    )
    .filter((v) => !(v >= 0.0 && v <= 1.0));

  /** Scale values at or below 0.0 or above 1000.0 (including NaN and infinities). */
  const invalidScale: fc.Arbitrary<number> = fc
    .oneof(
      fc.double({ min: -1e6, max: 1e6, noNaN: true }),
      fc.constantFrom(NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -0.0001, 1000.0001, 2000),
    )
    .filter((v) => !(v > 0.0 && v <= 1000.0));

  /** A freshly constructed primitive of an arbitrary kind to write attributes to. */
  const primitiveArb: fc.Arbitrary<Primitive> = fc.oneof(
    fc.string().map((text) => new TextPrimitive({ text })),
    fc.constantFrom("rect" as const, "ellipse" as const).map((shape) => new ShapePrimitive({ shape })),
    fc.constant(null).map(() => new ContainerPrimitive({})),
  );

  // Feature: vivace-core, Property 10: *For any* opacity value outside [0.0, 1.0] or scale value at or below 0.0 or above 1000.0, the set operation returns a localized error identifying the invalid attribute and the primitive retains its previous attribute value.
  // Validates: Requirements 6.8
  it("rejects out-of-range opacity/scale writes with a localized error and keeps the previous value", () => {
    fc.assert(
      fc.property(
        primitiveArb,
        validOpacity,
        validScale,
        invalidOpacity,
        invalidScale,
        (primitive, priorOpacity, priorScale, badOpacity, badScale) => {
          const engine = new SceneEngine();
          engine.addPrimitive(null, primitive);

          // Establish known, valid prior attribute values.
          expect(isOk(engine.setOpacity(primitive.id, priorOpacity))).toBe(true);
          expect(isOk(engine.setScale(primitive.id, priorScale))).toBe(true);
          expect(primitive.opacity).toBe(priorOpacity);
          expect(primitive.scale).toBe(priorScale);

          // An out-of-range opacity write is rejected with the localized error
          // naming the attribute and value, and leaves opacity (and scale) intact.
          const opacityResult = engine.setOpacity(primitive.id, badOpacity);
          expect(isErr(opacityResult)).toBe(true);
          if (isErr(opacityResult)) {
            expect(opacityResult.error.key).toBe("error.attribute.invalid");
            expect(opacityResult.error.params?.attribute).toBe("opacity");
            expect(opacityResult.error.params?.value).toBe(String(badOpacity));
          }
          expect(primitive.opacity).toBe(priorOpacity);
          expect(primitive.scale).toBe(priorScale);

          // Likewise an out-of-range scale write is rejected and non-destructive.
          const scaleResult = engine.setScale(primitive.id, badScale);
          expect(isErr(scaleResult)).toBe(true);
          if (isErr(scaleResult)) {
            expect(scaleResult.error.key).toBe("error.attribute.invalid");
            expect(scaleResult.error.params?.attribute).toBe("scale");
            expect(scaleResult.error.params?.value).toBe(String(badScale));
          }
          expect(primitive.scale).toBe(priorScale);
          expect(primitive.opacity).toBe(priorOpacity);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
