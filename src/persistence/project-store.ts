// ProjectStore: versioned, round-trippable serialization of a Scene.
//
// This module implements project persistence (task 14.1, Requirements 13.5,
// 14.1, 14.2, 14.4, 14.5). It maps the full authorable state of a Scene — its
// primitive tree (each node's kind, attributes, and children), its timeline
// entries and authoring cursor, the active output-format id, the background,
// and the scene id — to a plain JSON document tagged with a {@link
// SCHEMA_VERSION}, and reconstructs an identical object graph from that
// document.
//
// Design intent (see design.md "Persistence (ProjectStore)" and Property 25):
// - Serialization is a total, reversible mapping over authorable scene state,
//   so `deserialize(serialize(scene))` yields a Scene equivalent to the
//   original (round-trip equivalence, Requirement 14.3).
// - Every serialized document records the schema version (Requirement 14.5).
// - `deserialize` never throws: malformed or unparseable input returns a
//   localized `error.project.malformed` naming the file (Requirement 14.4) and
//   constructs nothing, so any existing scene is left untouched. Reconstruction
//   builds a brand-new Scene; it never mutates external state.
// - Object lookups during reconstruction read only known schema fields, and a
//   JSON reviver strips prototype-pollution keys (`__proto__`, `constructor`,
//   `prototype`) defensively.

import type { AnimationSpec, EasingName } from "@animation/index";
import { EASING_NAMES } from "@animation/index";
import type { LocalizedError, RGBA, Result, Stroke, Vec2 } from "@core/index";
import { err, localizedError, ok } from "@core/index";
import type { Scene, ShapeKind, TimelineEntry } from "@engine/index";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  Primitive,
  ShapePrimitive,
  TextPrimitive,
  Timeline,
} from "@engine/index";

/**
 * The schema version recorded in every serialized {@link ProjectFile}
 * (Requirement 14.5). `deserialize` only accepts documents whose
 * `schemaVersion` matches this value; a future format change bumps this
 * constant and adds migration handling.
 */
export const SCHEMA_VERSION = 1;

/** Fields shared by every serialized primitive (its identity and base state). */
interface SerializedBase {
  id: string;
  position: Vec2;
  opacity: number;
  scale: number;
  rotation: number;
}

/**
 * A primitive serialized to plain JSON data, discriminated by `type` exactly as
 * the in-memory primitive hierarchy is. Containers carry their children
 * recursively; every other kind carries its own attributes.
 */
export type SerializedPrimitive =
  | (SerializedBase & {
      type: "text";
      text: string;
      sizeUnits: number;
      color: RGBA;
      fontFamily: string;
      bold: boolean;
      italic: boolean;
    })
  | (SerializedBase & {
      type: "shape";
      shape: ShapeKind;
      size: { width: number; height: number };
      fill: RGBA | null;
      stroke: Stroke | null;
    })
  | (SerializedBase & {
      type: "arrow";
      fromOffset: Vec2;
      toOffset: Vec2;
      stroke: Stroke;
      headSizeUnits: number;
    })
  | (SerializedBase & { type: "container"; children: SerializedPrimitive[] })
  | (SerializedBase & {
      type: "code";
      source: string;
      language: string;
      sizeUnits: number;
      fontFamily: string;
    });

/** A scene serialized to plain JSON data: its full authorable state. */
export interface SerializedScene {
  id: string;
  background: RGBA;
  activeFormatId: string;
  /** The scene-root group; always a container. */
  root: SerializedPrimitive;
  timeline: TimelineEntry[];
  cursor: number;
}

/** The top-level persisted document: a schema version plus the serialized scene. */
export interface ProjectFile {
  schemaVersion: number;
  scene: SerializedScene;
}

// --- Serialization (Scene -> plain data / JSON) ---

function serializeVec2(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

function serializeRGBA(c: RGBA): RGBA {
  return { r: c.r, g: c.g, b: c.b, a: c.a };
}

function serializeStroke(s: Stroke): Stroke {
  return { color: serializeRGBA(s.color), widthUnits: s.widthUnits };
}

/** Serialize a self-contained animation spec, copying only its declared fields. */
function serializeSpec(spec: AnimationSpec): AnimationSpec {
  switch (spec.kind) {
    case "fadeIn":
    case "fadeOut":
    case "highlight":
      return { kind: spec.kind, targetId: spec.targetId, easing: spec.easing };
    case "move":
      return {
        kind: "move",
        targetId: spec.targetId,
        from: serializeVec2(spec.from),
        to: serializeVec2(spec.to),
        easing: spec.easing,
      };
    case "scale":
      return {
        kind: "scale",
        targetId: spec.targetId,
        from: spec.from,
        to: spec.to,
        easing: spec.easing,
      };
    case "rotate":
      return {
        kind: "rotate",
        targetId: spec.targetId,
        fromDeg: spec.fromDeg,
        toDeg: spec.toDeg,
        easing: spec.easing,
      };
  }
}

function serializeEntry(entry: TimelineEntry): TimelineEntry {
  return {
    id: entry.id,
    spec: serializeSpec(entry.spec),
    startTime: entry.startTime,
    duration: entry.duration,
  };
}

/** Serialize a primitive (and, for containers, its descendants) to plain data. */
function serializePrimitive(p: Primitive): SerializedPrimitive {
  const base: SerializedBase = {
    id: p.id,
    position: serializeVec2(p.position),
    opacity: p.opacity,
    scale: p.scale,
    rotation: p.rotation,
  };

  if (p instanceof TextPrimitive) {
    return {
      ...base,
      type: "text",
      text: p.text,
      sizeUnits: p.sizeUnits,
      color: serializeRGBA(p.color),
      fontFamily: p.fontFamily,
      bold: p.bold,
      italic: p.italic,
    };
  }
  if (p instanceof ShapePrimitive) {
    return {
      ...base,
      type: "shape",
      shape: p.shape,
      size: { width: p.size.width, height: p.size.height },
      fill: p.fill ? serializeRGBA(p.fill) : null,
      stroke: p.stroke ? serializeStroke(p.stroke) : null,
    };
  }
  if (p instanceof ArrowPrimitive) {
    return {
      ...base,
      type: "arrow",
      fromOffset: serializeVec2(p.fromOffset),
      toOffset: serializeVec2(p.toOffset),
      stroke: serializeStroke(p.stroke),
      headSizeUnits: p.headSizeUnits,
    };
  }
  if (p instanceof CodeBlock) {
    return {
      ...base,
      type: "code",
      source: p.source,
      language: p.language,
      sizeUnits: p.sizeUnits,
      fontFamily: p.fontFamily,
    };
  }
  if (p instanceof ContainerPrimitive) {
    return {
      ...base,
      type: "container",
      children: p.children.map(serializePrimitive),
    };
  }
  // Unreachable for engine-built scenes: every primitive in a scene tree is one
  // of the concrete kinds above.
  throw new Error(`Cannot serialize unknown primitive kind '${p.type}'.`);
}

/** Map a {@link Scene} to its {@link ProjectFile} (schema version + scene data). */
export function serializeScene(scene: Scene): ProjectFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    scene: {
      id: scene.id,
      background: serializeRGBA(scene.background),
      activeFormatId: scene.activeFormatId,
      root: serializePrimitive(scene.root),
      timeline: scene.timeline.entries.map(serializeEntry),
      cursor: scene.timeline.cursor,
    },
  };
}

/** Serialize a {@link Scene} to a JSON string (Requirement 14.1). */
export function serialize(scene: Scene): string {
  return JSON.stringify(serializeScene(scene));
}

// --- Deserialization (JSON -> Scene), total and non-throwing ---

/**
 * Internal sentinel thrown by the validation helpers when input does not match
 * the expected schema. Caught at the public boundary and converted to a
 * localized `error.project.malformed`, so `deserialize` never throws.
 */
class MalformedProjectError extends Error {}

/** Reject the current input as malformed. */
function fail(): never {
  throw new MalformedProjectError();
}

/** Keys stripped from parsed JSON to guard against prototype pollution. */
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** JSON reviver that drops prototype-pollution keys from every parsed object. */
function safeReviver(key: string, value: unknown): unknown {
  return DANGEROUS_KEYS.has(key) ? undefined : value;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function reqRecord(v: unknown): Record<string, unknown> {
  if (!isRecord(v)) {
    fail();
  }
  return v;
}

function reqString(v: unknown): string {
  if (typeof v !== "string") {
    fail();
  }
  return v;
}

function reqFiniteNumber(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    fail();
  }
  return v;
}

function reqBoolean(v: unknown): boolean {
  if (typeof v !== "boolean") {
    fail();
  }
  return v;
}

function reqVec2(v: unknown): Vec2 {
  const o = reqRecord(v);
  return { x: reqFiniteNumber(o.x), y: reqFiniteNumber(o.y) };
}

function reqRGBA(v: unknown): RGBA {
  const o = reqRecord(v);
  return {
    r: reqFiniteNumber(o.r),
    g: reqFiniteNumber(o.g),
    b: reqFiniteNumber(o.b),
    a: reqFiniteNumber(o.a),
  };
}

function reqStroke(v: unknown): Stroke {
  const o = reqRecord(v);
  return { color: reqRGBA(o.color), widthUnits: reqFiniteNumber(o.widthUnits) };
}

function optRGBA(v: unknown): RGBA | null {
  return v === null ? null : reqRGBA(v);
}

function optStroke(v: unknown): Stroke | null {
  return v === null ? null : reqStroke(v);
}

function reqEasing(v: unknown): EasingName {
  const s = reqString(v);
  if (!(EASING_NAMES as readonly string[]).includes(s)) {
    fail();
  }
  return s as EasingName;
}

function reqShapeKind(v: unknown): ShapeKind {
  const s = reqString(v);
  if (s !== "rect" && s !== "ellipse") {
    fail();
  }
  return s;
}

function deserializeSpec(v: unknown): AnimationSpec {
  const o = reqRecord(v);
  const kind = reqString(o.kind);
  const targetId = reqString(o.targetId);
  const easing = reqEasing(o.easing);
  switch (kind) {
    case "fadeIn":
      return { kind: "fadeIn", targetId, easing };
    case "fadeOut":
      return { kind: "fadeOut", targetId, easing };
    case "highlight":
      return { kind: "highlight", targetId, easing };
    case "move":
      return { kind: "move", targetId, from: reqVec2(o.from), to: reqVec2(o.to), easing };
    case "scale":
      return {
        kind: "scale",
        targetId,
        from: reqFiniteNumber(o.from),
        to: reqFiniteNumber(o.to),
        easing,
      };
    case "rotate":
      return {
        kind: "rotate",
        targetId,
        fromDeg: reqFiniteNumber(o.fromDeg),
        toDeg: reqFiniteNumber(o.toDeg),
        easing,
      };
    default:
      return fail();
  }
}

function deserializeEntry(v: unknown): TimelineEntry {
  const o = reqRecord(v);
  return {
    id: reqString(o.id),
    spec: deserializeSpec(o.spec),
    startTime: reqFiniteNumber(o.startTime),
    duration: reqFiniteNumber(o.duration),
  };
}

/** Reconstruct a primitive (and, for containers, its descendants) from plain data. */
function deserializePrimitive(v: unknown): Primitive {
  const o = reqRecord(v);
  const base = {
    id: reqString(o.id),
    position: reqVec2(o.position),
    opacity: reqFiniteNumber(o.opacity),
    scale: reqFiniteNumber(o.scale),
    rotation: reqFiniteNumber(o.rotation),
  };
  const type = reqString(o.type);

  switch (type) {
    case "text":
      return new TextPrimitive({
        ...base,
        text: reqString(o.text),
        sizeUnits: reqFiniteNumber(o.sizeUnits),
        color: reqRGBA(o.color),
        fontFamily: reqString(o.fontFamily),
        bold: reqBoolean(o.bold),
        italic: reqBoolean(o.italic),
      });
    case "shape": {
      const size = reqRecord(o.size);
      const shape = new ShapePrimitive({
        ...base,
        shape: reqShapeKind(o.shape),
        size: { width: reqFiniteNumber(size.width), height: reqFiniteNumber(size.height) },
      });
      // Assign the nullable fields explicitly: the constructor substitutes a
      // default stroke for a nullish argument, which would lose a serialized
      // `stroke: null` and break round-trip equivalence.
      shape.fill = optRGBA(o.fill);
      shape.stroke = optStroke(o.stroke);
      return shape;
    }
    case "arrow":
      return new ArrowPrimitive({
        ...base,
        fromOffset: reqVec2(o.fromOffset),
        toOffset: reqVec2(o.toOffset),
        stroke: reqStroke(o.stroke),
        headSizeUnits: reqFiniteNumber(o.headSizeUnits),
      });
    case "code":
      return new CodeBlock({
        ...base,
        source: reqString(o.source),
        language: reqString(o.language),
        sizeUnits: reqFiniteNumber(o.sizeUnits),
        fontFamily: reqString(o.fontFamily),
      });
    case "container": {
      if (!Array.isArray(o.children)) {
        fail();
      }
      return new ContainerPrimitive({
        ...base,
        children: o.children.map(deserializePrimitive),
      });
    }
    default:
      return fail();
  }
}

/**
 * Reconstruct a {@link Scene} from a JSON string produced by {@link serialize}
 * (Requirement 14.2).
 *
 * On success the returned Scene is an independent object graph equivalent to the
 * serialized one: same scene id, background, active format id, primitive tree
 * (kinds, ids, attributes, hierarchy), timeline entries, and authoring cursor
 * (Requirement 14.3).
 *
 * If the input cannot be parsed, has an unrecognized schema version, or does not
 * match the expected shape, a localized `error.project.malformed` naming
 * `fileName` is returned and no scene is constructed, so any current scene is
 * left unchanged (Requirement 14.4). `fileName` labels the project in the error
 * message and defaults to `"project"`.
 */
export function deserialize(
  json: string,
  fileName = "project",
): Result<Scene, LocalizedError> {
  try {
    const root = reqRecord(JSON.parse(json, safeReviver));
    if (reqFiniteNumber(root.schemaVersion) !== SCHEMA_VERSION) {
      fail();
    }

    const sceneObj = reqRecord(root.scene);
    const rootPrimitive = deserializePrimitive(sceneObj.root);
    if (!(rootPrimitive instanceof ContainerPrimitive)) {
      fail();
    }
    if (!Array.isArray(sceneObj.timeline)) {
      fail();
    }

    const timeline = new Timeline();
    timeline.entries = sceneObj.timeline.map(deserializeEntry);
    timeline.cursor = reqFiniteNumber(sceneObj.cursor);

    const scene: Scene = {
      id: reqString(sceneObj.id),
      background: reqRGBA(sceneObj.background),
      activeFormatId: reqString(sceneObj.activeFormatId),
      root: rootPrimitive,
      timeline,
    };
    return ok(scene);
  } catch {
    // Any parse/validation failure (including the internal MalformedProjectError)
    // surfaces as a single localized error; nothing external is mutated.
    return err(localizedError("error.project.malformed", { file: fileName }));
  }
}

/**
 * Persists scenes to, and reconstructs them from, the versioned project file
 * format. A thin object wrapper over {@link serialize} / {@link deserialize}
 * matching the design's `ProjectStore` surface.
 */
export class ProjectStore {
  /** Serialize a {@link Scene} to a JSON project string (Requirement 14.1). */
  serialize(scene: Scene): string {
    return serialize(scene);
  }

  /**
   * Reconstruct a {@link Scene} from a JSON project string, or return a
   * localized error naming `fileName` if the input is malformed
   * (Requirements 14.2, 14.4).
   */
  deserialize(json: string, fileName = "project"): Result<Scene, LocalizedError> {
    return deserialize(json, fileName);
  }
}
