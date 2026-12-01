// Property-based test for ProjectStore round-trip equivalence (task 14.2).
//
// Validates Property 25 from design.md "Correctness Properties": serializing an
// arbitrary Scene to a Project_File and reconstructing a Scene from it yields a
// Scene equivalent to the original, and every serialized document records the
// schema version. Placed next to the ProjectStore implementation so regressions
// surface early. Runs at least 100 fast-check iterations (200 here) to match
// the other property tests in this codebase.
//
// Equivalence is checked on the plain-data form (serializeScene of the original
// vs. of the round-tripped Scene): comparing the serialized documents avoids
// class-identity issues while still asserting the full authorable state — scene
// id, background, activeFormatId, primitive tree (kinds, ids, every attribute,
// hierarchy), timeline entries, and cursor — is preserved.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { RGBA, Stroke, Vec2 } from "@core/index";
import type { AnimationSpec } from "@animation/index";
import { EASING_NAMES, type EasingName } from "@animation/easing";
import { BUILTIN_FORMATS } from "@engine/index";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  Primitive,
  ShapePrimitive,
  TextPrimitive,
  Timeline,
  type ShapeKind,
  type TimelineEntry,
} from "@engine/index";
import type { Scene } from "@engine/index";
import { SCHEMA_VERSION, serialize, serializeScene, deserialize } from "./project-store";
import { isOk } from "@core/index";

const NUM_RUNS = 200;

// Feature: vivace-core, Property 25: Project round-trip equivalence with schema version

/** Bounded, finite logical coordinates (negatives and zero included). */
const coord = fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true });
const vec2Arb: fc.Arbitrary<Vec2> = fc.record({ x: coord, y: coord });

/** A color channel in 0..255 and an alpha in [0, 1], as RGBA expects. */
const channel = fc.double({ min: 0, max: 255, noNaN: true, noDefaultInfinity: true });
const alpha = fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true });
const rgbaArb: fc.Arbitrary<RGBA> = fc.record({ r: channel, g: channel, b: channel, a: alpha });

/** A stroke: a color plus a finite, non-negative width in logical units. */
const strokeArb: fc.Arbitrary<Stroke> = fc.record({
  color: rgbaArb,
  widthUnits: fc.double({ min: 0, max: 100, noNaN: true, noDefaultInfinity: true }),
});

/** An easing name drawn from the built-in set (what the spec accepts). */
const easingArb: fc.Arbitrary<EasingName> = fc.constantFrom(...EASING_NAMES);

/** The shape kinds the serializer round-trips: rect and ellipse. */
const shapeKindArb: fc.Arbitrary<ShapeKind> = fc.constantFrom("rect", "ellipse");

/** Base attributes valid for any primitive: opacity in [0,1], scale in (0,1000]. */
const baseAttrsArb = fc.record({
  position: vec2Arb,
  opacity: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
  scale: fc.double({ min: Number.MIN_VALUE, max: 1000, noNaN: true, noDefaultInfinity: true }),
  rotation: fc.double({ min: 0, max: 359.999, noNaN: true, noDefaultInfinity: true }),
});

/** A short, stable identifier for a primitive or timeline entry. */
const idArb = fc.string({ minLength: 1, maxLength: 12 }).map((s) => `id-${s}`);

// --- Leaf primitive generators (each carries explicit ids/attrs so the
//     round-trip must preserve them, not regenerate defaults). ---

const textArb: fc.Arbitrary<Primitive> = fc
  .tuple(
    idArb,
    baseAttrsArb,
    fc.record({
      text: fc.string(),
      sizeUnits: fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
      color: rgbaArb,
      fontFamily: fc.constantFrom("sans-serif", "serif", "monospace", "Inter"),
      bold: fc.boolean(),
      italic: fc.boolean(),
    }),
  )
  .map(([id, base, t]) => new TextPrimitive({ id, ...base, ...t }));

const shapeArb: fc.Arbitrary<Primitive> = fc
  .tuple(
    idArb,
    baseAttrsArb,
    fc.record({
      shape: shapeKindArb,
      size: fc.record({
        width: fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
        height: fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
      }),
      // fill and stroke are nullable; both null and present cases must round-trip.
      fill: fc.option(rgbaArb, { nil: null }),
      stroke: fc.option(strokeArb, { nil: null }),
    }),
  )
  .map(([id, base, s]) => {
    // Assign fill/stroke explicitly (not via constructor) so a generated
    // `stroke: null` survives — the constructor substitutes a default stroke for
    // a nullish argument, exactly the case deserialize must round-trip.
    const shape = new ShapePrimitive({ id, ...base, shape: s.shape, size: s.size });
    shape.fill = s.fill;
    shape.stroke = s.stroke;
    return shape;
  });

const arrowArb: fc.Arbitrary<Primitive> = fc
  .tuple(
    idArb,
    baseAttrsArb,
    fc.record({
      fromOffset: vec2Arb,
      toOffset: vec2Arb,
      stroke: strokeArb,
      headSizeUnits: fc.double({ min: 0.01, max: 10, noNaN: true, noDefaultInfinity: true }),
    }),
  )
  .map(([id, base, a]) => new ArrowPrimitive({ id, ...base, ...a }));

const codeArb: fc.Arbitrary<Primitive> = fc
  .tuple(
    idArb,
    baseAttrsArb,
    fc.record({
      source: fc.string(),
      // A mix of supported ids and an unsupported one; serialization stores the
      // language string verbatim regardless of support.
      language: fc.constantFrom("c", "cpp", "java", "python", "plaintext"),
      sizeUnits: fc.double({ min: 0.01, max: 10, noNaN: true, noDefaultInfinity: true }),
      fontFamily: fc.constantFrom("monospace", "Fira Code", "Consolas"),
    }),
  )
  .map(([id, base, c]) => new CodeBlock({ id, ...base, ...c }));

/** A leaf (non-container) primitive of an arbitrary kind. */
const leafArb: fc.Arbitrary<Primitive> = fc.oneof(textArb, shapeArb, arrowArb, codeArb);

/**
 * A container holding up to four children. Children may themselves be
 * containers down to `depth` levels, so the generated scene tree exercises
 * nested-container serialization and reconstruction.
 */
function containerArb(depth: number): fc.Arbitrary<ContainerPrimitive> {
  const childArb: fc.Arbitrary<Primitive> =
    depth <= 0 ? leafArb : fc.oneof(leafArb, containerArb(depth - 1));
  return fc
    .tuple(idArb, baseAttrsArb, fc.array(childArb, { minLength: 0, maxLength: 4 }))
    .map(([id, base, children]) => new ContainerPrimitive({ id, ...base, children }));
}

// --- Timeline generators (each AnimationSpec kind, with explicit endpoints). ---

/** A signed, finite scalar usable as a scale/rotation endpoint. */
const scalar = fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true });

const specArb: fc.Arbitrary<AnimationSpec> = fc.oneof(
  fc.record({ kind: fc.constant("fadeIn" as const), targetId: idArb, easing: easingArb }),
  fc.record({ kind: fc.constant("fadeOut" as const), targetId: idArb, easing: easingArb }),
  fc.record({ kind: fc.constant("highlight" as const), targetId: idArb, easing: easingArb }),
  fc.record({
    kind: fc.constant("move" as const),
    targetId: idArb,
    from: vec2Arb,
    to: vec2Arb,
    easing: easingArb,
  }),
  fc.record({
    kind: fc.constant("scale" as const),
    targetId: idArb,
    from: scalar,
    to: scalar,
    easing: easingArb,
  }),
  fc.record({
    kind: fc.constant("rotate" as const),
    targetId: idArb,
    fromDeg: scalar,
    toDeg: scalar,
    easing: easingArb,
  }),
);

/** A non-negative, finite duration/time in seconds. */
const seconds = fc.double({ min: 0, max: 600, noNaN: true, noDefaultInfinity: true });

const entryArb: fc.Arbitrary<TimelineEntry> = fc.record({
  id: idArb,
  spec: specArb,
  startTime: seconds,
  duration: seconds,
});

/** An active format id: a defined built-in id (what the GUI selects). */
const formatIdArb: fc.Arbitrary<string> = fc.constantFrom(...BUILTIN_FORMATS.map((f) => f.id));

/**
 * A complete, arbitrary Scene: a container root holding a nested primitive tree,
 * a timeline of entries with an authoring cursor, a cursor, an active format id,
 * a background color, and a scene id — i.e. the full authorable state.
 */
const sceneArb: fc.Arbitrary<Scene> = fc
  .record({
    id: fc.string({ minLength: 1, maxLength: 12 }).map((s) => `scene-${s}`),
    background: rgbaArb,
    activeFormatId: formatIdArb,
    root: containerArb(3),
    entries: fc.array(entryArb, { minLength: 0, maxLength: 8 }),
    cursor: seconds,
  })
  .map(({ id, background, activeFormatId, root, entries, cursor }) => {
    const timeline = new Timeline();
    timeline.entries = entries;
    timeline.cursor = cursor;
    return { id, background, activeFormatId, root, timeline };
  });

/**
 * Assert two primitive trees have the same identity, kind, and hierarchy:
 * matching ids and `type`s at every node, and — for containers — the same
 * number of children compared recursively in order. This makes the
 * "same ids, kinds, hierarchy" part of the equivalence explicit on the
 * reconstructed object graph (not only on its serialized form).
 */
function assertSameTree(original: Primitive, reconstructed: Primitive): void {
  expect(reconstructed.id).toBe(original.id);
  expect(reconstructed.type).toBe(original.type);
  if (original instanceof ContainerPrimitive) {
    expect(reconstructed).toBeInstanceOf(ContainerPrimitive);
    if (reconstructed instanceof ContainerPrimitive) {
      expect(reconstructed.children.length).toBe(original.children.length);
      for (let i = 0; i < original.children.length; i += 1) {
        assertSameTree(original.children[i], reconstructed.children[i]);
      }
    }
  }
}

describe("Property 25: Project round-trip equivalence with schema version", () => {
  // Feature: vivace-core, Property 25: Project round-trip equivalence with schema version
  // Validates: Requirements 13.5, 14.1, 14.2, 14.3, 14.5
  it("reconstructs an equivalent scene from its serialized form and records the schema version", () => {
    fc.assert(
      fc.property(sceneArb, (scene) => {
        const json = serialize(scene);

        // Every serialized document records the schema version (Req 14.5).
        const doc = JSON.parse(json) as { schemaVersion: number };
        expect(doc.schemaVersion).toBe(SCHEMA_VERSION);
        expect(serializeScene(scene).schemaVersion).toBe(SCHEMA_VERSION);

        // Deserialization succeeds and yields a reconstructed Scene (Req 14.2).
        const result = deserialize(json);
        expect(isOk(result)).toBe(true);
        if (!isOk(result)) {
          return;
        }
        const roundTripped = result.value;

        // The reconstructed object graph is the right shape: a Timeline and a
        // ContainerPrimitive root.
        expect(roundTripped.timeline).toBeInstanceOf(Timeline);
        expect(roundTripped.root).toBeInstanceOf(ContainerPrimitive);

        // Scalar scene state is preserved (id, background, active format,
        // cursor, entry count).
        expect(roundTripped.id).toBe(scene.id);
        expect(roundTripped.activeFormatId).toBe(scene.activeFormatId);
        expect(roundTripped.background).toEqual(scene.background);
        expect(roundTripped.timeline.cursor).toBe(scene.timeline.cursor);
        expect(roundTripped.timeline.entries.length).toBe(scene.timeline.entries.length);

        // Same ids, kinds, and hierarchy across the whole primitive tree.
        assertSameTree(scene.root, roundTripped.root);

        // Full round-trip equivalence (Req 14.3): re-serializing the
        // reconstructed Scene reproduces the original document byte-for-byte, so
        // every attribute, the timeline, the cursor, the active format, and the
        // background were preserved exactly. The reconstructed document again
        // records the schema version.
        const reserialized = serialize(roundTripped);
        expect(reserialized).toBe(json);
        expect(serializeScene(roundTripped).schemaVersion).toBe(SCHEMA_VERSION);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
