// Scene Engine: holds a Scene's state and answers structural and format
// queries about it.
//
// This module implements the object-management and output-format surface of the
// engine (task 6.2): adding, removing, and finding primitives within the scene
// tree (Requirements 6.2, 6.7), selecting/inspecting the active output
// format together with its derived layout mode and safe zone (Requirements 5.2,
// 5.7), and timeline authoring (`play`/`wait`/`totalDuration`, task 10.1). A
// scene is a single `ContainerPrimitive` root holding every primitive,
// an active format id (defaulting to `youtube_hd`, Requirement 5.6), a
// background color, and a Timeline.
//
// Attribute setters with validation and container translation (task 6.6) are
// implemented here: `setOpacity`/`setScale` reject out-of-range writes with a
// localized error while retaining the previous value (Requirements 6.5, 6.8),
// `setRotation` stores a normalized angle in `[0.0, 360.0)`, and
// `movePrimitive` translates a container's descendants by the same delta
// (Requirement 6.4). `stateAt` resolves the scene's visual state at a query
// time and emits the resolved `DisplayList` of `DrawCommand`s (task 10.5),
// rejecting out-of-range query times with a localized error. See design.md
// "Scene Engine".

import { evaluate, type AnimationSpec } from "@animation/index";
import type {
  LocalizedError,
  OutputFormat,
  PrimitiveState,
  RGBA,
  Result,
  Vec2,
} from "@core/index";
import { err, isErr, localizedError, ok } from "@core/index";
import type { DisplayList, DrawCommand } from "@render/index";
import {
  BUILTIN_FORMATS,
  DEFAULT_FORMAT_ID,
  layoutModeFor,
  safeZone,
  type LayoutMode,
  type SafeZone,
} from "./format";
import {
  CodeBlock,
  ContainerPrimitive,
  Primitive,
  scaleCommandOpacity,
  TextPrimitive,
} from "./primitive";
import { Timeline, type TimelineEntry } from "./timeline";

/**
 * The complete authorable state of an animation.
 *
 * A scene is a tree of primitives rooted at `root` (a `ContainerPrimitive`
 * holding every primitive), rendered against `background` at the format named by
 * `activeFormatId` (default `youtube_hd`, Requirement 5.6), with its animations
 * scheduled on `timeline`. See design.md "Scene Engine".
 */
export interface Scene {
  id: string;
  background: RGBA;
  /** Id of the active output format; defaults to {@link DEFAULT_FORMAT_ID}. */
  activeFormatId: string;
  /** Scene-root group; every primitive is a descendant of this container. */
  root: ContainerPrimitive;
  timeline: Timeline;
}

/** A neutral dark background used as the scene default. */
const DEFAULT_BACKGROUND: RGBA = { r: 16, g: 16, b: 16, a: 1 };

let sceneCounter = 0;

/** Generate a stable id for a new scene. */
function generateSceneId(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `scene-${cryptoObj.randomUUID()}`;
  }
  sceneCounter += 1;
  return `scene-${sceneCounter}`;
}

/**
 * Holds a {@link Scene} and answers structural and output-format queries about
 * it.
 *
 * Construct with an optional existing scene (e.g. one reconstructed from a
 * project file); otherwise a fresh empty scene is created with an empty root
 * container, the default active format, and a fresh timeline.
 */
export class SceneEngine {
  private readonly scene: Scene;

  constructor(scene?: Scene) {
    this.scene =
      scene ??
      {
        id: generateSceneId(),
        background: { ...DEFAULT_BACKGROUND },
        activeFormatId: DEFAULT_FORMAT_ID,
        root: new ContainerPrimitive(),
        timeline: new Timeline(),
      };
  }

  /** The scene this engine operates on. */
  getScene(): Scene {
    return this.scene;
  }

  // --- Primitive management (Requirements 6.2, 6.7) ---

  /**
   * Add a primitive to the scene.
   *
   * With `parentId === null` the primitive is appended to the scene root;
   * otherwise it is appended to the container with that id. The added primitive
   * is part of the tree and therefore included in subsequent rendered frames
   * until removed (Requirement 6.2). Throws if `parentId` names a primitive that
   * does not exist or is not a container.
   */
  addPrimitive(parentId: string | null, p: Primitive): void {
    if (parentId === null) {
      this.scene.root.children.push(p);
      return;
    }
    const parent = this.getPrimitive(parentId);
    if (parent === undefined) {
      throw new Error(`Parent primitive '${parentId}' does not exist.`);
    }
    if (!(parent instanceof ContainerPrimitive)) {
      throw new Error(`Parent primitive '${parentId}' is not a container.`);
    }
    parent.children.push(p);
  }

  /**
   * Remove the primitive with the given id from the scene tree.
   *
   * Once removed, the primitive (and any descendants it carried) is excluded
   * from all subsequent rendered frames (Requirement 6.7). The scene root itself
   * cannot be removed. Removing an unknown id is a no-op.
   */
  removePrimitive(id: string): void {
    if (id === this.scene.root.id) {
      return;
    }
    removeFromContainer(this.scene.root, id);
  }

  /**
   * Find the primitive with the given id anywhere in the scene tree, including
   * the scene root, or `undefined` when no primitive has that id.
   */
  getPrimitive(id: string): Primitive | undefined {
    if (id === this.scene.root.id) {
      return this.scene.root;
    }
    return findInContainer(this.scene.root, id);
  }

  // --- Attribute setters with validation and translation (Req 6.4, 6.5, 6.8) ---

  /**
   * Set the opacity of the primitive with the given id.
   *
   * Opacity must lie in the inclusive range `[0.0, 1.0]`. A value outside that
   * range (or `NaN`) is rejected: the primitive's opacity is left unchanged and
   * a localized `error.attribute.invalid` is returned naming the attribute and
   * the offending value (Requirements 6.5, 6.8). An unknown id is likewise
   * rejected with the same error (the value cannot be set), leaving the scene
   * unchanged. On success the opacity is updated and `ok` is returned.
   */
  setOpacity(id: string, opacity: number): Result<void, LocalizedError> {
    const target = this.getPrimitive(id);
    if (target === undefined || !(opacity >= 0.0 && opacity <= 1.0)) {
      return err(
        localizedError("error.attribute.invalid", {
          attribute: "opacity",
          value: String(opacity),
        }),
      );
    }
    target.opacity = opacity;
    return ok(undefined);
  }

  /**
   * Set the scale factor of the primitive with the given id.
   *
   * A user-set scale must satisfy `0.0 < scale <= 1000.0`; values at or below
   * `0.0`, above `1000.0`, or `NaN` are rejected, leaving the primitive's scale
   * unchanged and returning a localized `error.attribute.invalid` naming the
   * attribute and value (Requirements 6.5, 6.8). (A scale of exactly `0.0`
   * renders invisibly but is only reachable via animation interpolation, not
   * this setter — see design.md "Attribute ranges".) An unknown id is rejected
   * with the same error. On success the scale is updated and `ok` is returned.
   */
  setScale(id: string, scale: number): Result<void, LocalizedError> {
    const target = this.getPrimitive(id);
    if (target === undefined || !(scale > 0.0 && scale <= 1000.0)) {
      return err(
        localizedError("error.attribute.invalid", {
          attribute: "scale",
          value: String(scale),
        }),
      );
    }
    target.scale = scale;
    return ok(undefined);
  }

  /**
   * Set the rotation of the primitive with the given id, stored normalized into
   * `[0.0, 360.0)` degrees. Any finite degree value normalizes (e.g. `-90 →
   * 270`, `450 → 90`, `360 → 0`), so no rejection is needed. An unknown id is a
   * no-op; a non-finite `deg` (`NaN`/`±Infinity`) is ignored, leaving the
   * existing rotation unchanged.
   */
  setRotation(id: string, deg: number): void {
    const target = this.getPrimitive(id);
    if (target === undefined || !Number.isFinite(deg)) {
      return;
    }
    target.rotation = ((deg % 360) + 360) % 360;
  }

  /**
   * Move the primitive with the given id to the logical-space position `pos`.
   *
   * For a {@link ContainerPrimitive}, every descendant is translated by the same
   * delta `pos - oldPosition`, so each child's logical offset relative to the
   * container is preserved (Requirement 6.4). For a non-container primitive only
   * its own position is updated. An unknown id is a no-op.
   */
  movePrimitive(id: string, pos: Vec2): void {
    const target = this.getPrimitive(id);
    if (target === undefined) {
      return;
    }
    if (target instanceof ContainerPrimitive) {
      const delta: Vec2 = {
        x: pos.x - target.position.x,
        y: pos.y - target.position.y,
      };
      target.position = { x: pos.x, y: pos.y };
      translateDescendants(target, delta);
      return;
    }
    target.position = { x: pos.x, y: pos.y };
  }

  /**
   * Set the text content of the primitive with the given id.
   *
   * For a {@link TextPrimitive} the mutable `.text` field is updated in place and
   * the same instance is retained in the tree. For an immutable {@link CodeBlock}
   * (whose `source` is `readonly` and tokenized at construction) a new block is
   * built via `block.setSource(text)` — same id, re-tokenized, with the
   * transform fields (position/opacity/scale/rotation) copied across — and that
   * new instance replaces the old one in its parent container's `children`,
   * preserving its tree position. Both succeed with `ok`.
   *
   * A primitive kind with no text content ({@link ShapePrimitive},
   * {@link ArrowPrimitive}, {@link ContainerPrimitive}) and an unknown id are
   * both rejected with a localized `error.attribute.invalid` naming the
   * `text` attribute and the offending value, leaving the scene unchanged.
   */
  setText(id: string, text: string): Result<void, LocalizedError> {
    const target = this.getPrimitive(id);
    if (target instanceof TextPrimitive) {
      target.text = text;
      return ok(undefined);
    }
    if (target instanceof CodeBlock) {
      // The root is always a ContainerPrimitive, so a CodeBlock always has a
      // parent container; the replace therefore always succeeds.
      replaceInContainer(this.scene.root, id, target.setSource(text));
      return ok(undefined);
    }
    return err(
      localizedError("error.attribute.invalid", {
        attribute: "text",
        value: text,
      }),
    );
  }

  // --- Output format, layout mode, and safe zone (Requirements 5.2, 5.7) ---

  /**
   * Select the active output format by id.
   *
   * Accepts any id defined in {@link BUILTIN_FORMATS} and makes it active. An
   * undefined id is rejected: the active format is left unchanged and a
   * localized error (`error.format.undefined`) is returned listing the available
   * ids (Requirement 5.7).
   */
  setActiveFormat(formatId: string): Result<void, LocalizedError> {
    const exists = BUILTIN_FORMATS.some((fmt) => fmt.id === formatId);
    if (!exists) {
      const availableIds = BUILTIN_FORMATS.map((fmt) => fmt.id).join(", ");
      return err(
        localizedError("error.format.undefined", { formatId, availableIds }),
      );
    }
    this.scene.activeFormatId = formatId;
    return ok(undefined);
  }

  /**
   * The active {@link OutputFormat}. The scene's `activeFormatId` always names a
   * defined format (it starts at the default and `setActiveFormat` only accepts
   * defined ids), so this never fails.
   */
  activeFormat(): OutputFormat {
    const fmt = BUILTIN_FORMATS.find((f) => f.id === this.scene.activeFormatId);
    if (fmt === undefined) {
      // Unreachable in practice; guards against an externally corrupted scene.
      throw new Error(`Active format '${this.scene.activeFormatId}' is not defined.`);
    }
    return fmt;
  }

  /** The layout mode derived from the active format's orientation (Req 5.3, 5.5). */
  layoutMode(): LayoutMode {
    return layoutModeFor(this.activeFormat());
  }

  /** The safe zone (central 80%) of the active format, in pixels (Req 5.4). */
  safeZone(): SafeZone {
    return safeZone(this.activeFormat());
  }

  // --- Timeline authoring (Requirement 8) ---

  /**
   * Schedule an animation to play at the current timeline position for
   * `duration` seconds.
   *
   * The animation is placed on the timeline as an entry whose start time equals
   * the current cursor, and the cursor is advanced by `duration` (Requirements
   * 8.1, 8.3). A negative `duration` is rejected: no entry is added, the cursor
   * is left unchanged, and a localized `error.timeline.invalidDuration` is
   * returned (Requirement 8.8).
   *
   * Note (deviation from the design sketch): the design lists
   * `play(spec): Result<void, LocalizedError>`, but {@link AnimationSpec} does
   * not carry a duration, so the playable length is taken as an explicit
   * `duration` argument here.
   */
  play(spec: AnimationSpec, duration: number): Result<void, LocalizedError> {
    return this.scene.timeline.play(spec, duration);
  }

  /**
   * Advance the timeline position by `seconds` without scheduling anything
   * (Requirement 8.4). A negative `seconds` is rejected with a localized
   * `error.timeline.invalidDuration`, leaving the cursor unchanged
   * (Requirement 8.8).
   */
  wait(seconds: number): Result<void, LocalizedError> {
    return this.scene.timeline.wait(seconds);
  }

  /**
   * The total duration of the scene in seconds: the end time of the
   * latest-ending timeline entry, or 0 when the timeline has no entries
   * (Requirement 8.5).
   */
  totalDuration(): number {
    return this.scene.timeline.totalDuration();
  }

  // --- Scene-state computation (Requirements 8.6, 8.7, 9) ---

  /**
   * Resolve the scene's visual state at query time `t` (in seconds) and return
   * the corresponding {@link DisplayList} of {@link DrawCommand}s.
   *
   * A query time `t < 0` or `t > totalDuration` is rejected with a localized
   * `error.timeline.queryOutOfRange` naming the time and the scene duration; no
   * display list is produced (Requirement 8.7).
   *
   * Otherwise the resolved state is computed as a pure function of the scene and
   * `t`, independent of evaluation history (Requirement 9.5):
   * 1. Every primitive starts from a fresh snapshot of its authored base state.
   * 2. Each timeline entry is classified relative to `t` (in `startTime` order)
   *    and its contribution composed onto its target primitive's state:
   *    - completed (`t >= startTime + duration`): apply the animation's final
   *      state (`alpha = 1`, its target values);
   *    - interpolated (`startTime <= t < end`): apply
   *      `evaluate(spec, base, alpha)` where `alpha = (t - startTime) /
   *      duration` is the normalized progress;
   *    - unaffected (`t < startTime`): leave the primitive's state untouched.
   * 3. The resolved per-primitive states are converted to draw commands by
   *    walking the primitive tree (Requirement 8.6).
   *
   * For a zero-duration entry (`duration === 0`) every in-range `t` is at or
   * past its end, so it resolves to its completed state.
   */
  stateAt(t: number): Result<DisplayList, LocalizedError> {
    // Steps 1-2 (range check + base-state and contribution composition) are
    // shared with {@link resolvedStatesAt}, the single source of truth for state
    // resolution. On success, step 3 walks the tree to emit the display list.
    const resolved = this.resolvedStatesAt(t);
    if (isErr(resolved)) {
      return resolved;
    }

    // 3. Walk the tree, emitting each primitive's draw commands under its
    //    resolved state (containers fold their resolved opacity into children).
    const commands = resolveCommands(this.scene.root, resolved.value);
    return ok(commands);
  }

  /**
   * Resolve the scene's per-primitive visual state at query time `t` (in
   * seconds), returning the map from primitive id to its resolved
   * {@link PrimitiveState}.
   *
   * This performs the same range check and base-state + timeline-contribution
   * composition as {@link stateAt} (steps 1-2 of its computation) and is the
   * single source of truth both methods share: `stateAt` calls this and, on
   * success, walks the tree to emit the {@link DisplayList}. A query time
   * `t < 0` or `t > totalDuration` is rejected with the same localized
   * `error.timeline.queryOutOfRange` naming the time and the scene duration; no
   * map is produced (Requirement 8.7).
   *
   * The resolved state is a pure function of the scene and `t`, independent of
   * evaluation history (Requirement 9.5):
   * 1. Every primitive starts from a fresh snapshot of its authored base state.
   * 2. Each timeline entry is classified relative to `t` (in `startTime` order)
   *    and its contribution composed onto its target primitive's state
   *    (completed / interpolated / unaffected — see {@link contributionAt}).
   */
  resolvedStatesAt(t: number): Result<Map<string, PrimitiveState>, LocalizedError> {
    const duration = this.scene.timeline.totalDuration();
    if (t < 0 || t > duration) {
      return err(
        localizedError("error.timeline.queryOutOfRange", {
          time: String(t),
          duration: String(duration),
        }),
      );
    }

    // 1. Fresh base snapshot per primitive (keyed by id), so evaluation always
    //    restarts from authored state and never depends on prior queries.
    const baseStates = new Map<string, PrimitiveState>();
    collectBaseStates(this.scene.root, baseStates);

    // Resolved overrides accumulate on top of the base snapshots.
    const resolved = new Map<string, PrimitiveState>();
    for (const [id, state] of baseStates) {
      resolved.set(id, cloneState(state));
    }

    // 2. Classify and apply each entry in startTime order. Entries are sorted by
    //    startTime (stable on ties) so later-authored animations on the same
    //    target compose last; the base restart in step 1 keeps the outcome a
    //    pure function of t regardless.
    const entries = [...this.scene.timeline.entries].sort((a, b) => a.startTime - b.startTime);
    for (const entry of entries) {
      const base = baseStates.get(entry.spec.targetId);
      const current = resolved.get(entry.spec.targetId);
      if (base === undefined || current === undefined) {
        // The animation targets a primitive not present in the tree; nothing to
        // apply.
        continue;
      }
      const override = contributionAt(entry, base, t);
      if (override !== undefined) {
        applyOverride(current, override);
      }
    }

    return ok(resolved);
  }
}

/**
 * The attribute overrides a timeline `entry` contributes at query time `t`, or
 * `undefined` when the entry does not affect `t` (its start time is still in the
 * future).
 *
 * - completed (`t >= startTime + duration`, including any in-range `t` for a
 *   zero-duration entry): the animation's final state, evaluated at `alpha = 1`.
 * - interpolated (`startTime <= t < end`): evaluated at the normalized progress
 *   `alpha = (t - startTime) / duration`.
 * - unaffected (`t < startTime`): `undefined`.
 */
function contributionAt(
  entry: TimelineEntry,
  base: PrimitiveState,
  t: number,
): Partial<PrimitiveState> | undefined {
  const end = entry.startTime + entry.duration;
  if (t < entry.startTime) {
    return undefined;
  }
  if (t >= end) {
    return evaluate(entry.spec, base, 1);
  }
  const alpha = (t - entry.startTime) / entry.duration;
  return evaluate(entry.spec, base, alpha);
}

/** Apply an animation's partial attribute override onto a resolved state. */
function applyOverride(state: PrimitiveState, override: Partial<PrimitiveState>): void {
  if (override.position !== undefined) {
    state.position = { x: override.position.x, y: override.position.y };
  }
  if (override.opacity !== undefined) {
    state.opacity = override.opacity;
  }
  if (override.scale !== undefined) {
    state.scale = override.scale;
  }
  if (override.rotation !== undefined) {
    state.rotation = override.rotation;
  }
}

/** A deep copy of a {@link PrimitiveState} (its nested `position` included). */
function cloneState(state: PrimitiveState): PrimitiveState {
  return {
    position: { x: state.position.x, y: state.position.y },
    opacity: state.opacity,
    scale: state.scale,
    rotation: state.rotation,
  };
}

/**
 * Recursively snapshot the authored base state of every primitive in the tree
 * (including the scene root) into `out`, keyed by primitive id.
 */
function collectBaseStates(primitive: Primitive, out: Map<string, PrimitiveState>): void {
  out.set(primitive.id, primitive.state());
  if (primitive instanceof ContainerPrimitive) {
    for (const child of primitive.children) {
      collectBaseStates(child, out);
    }
  }
}

/**
 * Walk the primitive tree and emit the resolved display list, drawing each
 * primitive with its resolved state from `resolved` (falling back to its own
 * authored state if absent). Containers compose their children's resolved
 * commands and fold the container's own resolved opacity into them, matching the
 * per-primitive opacity behavior of {@link ContainerPrimitive.toDrawCommands}.
 */
function resolveCommands(
  primitive: Primitive,
  resolved: Map<string, PrimitiveState>,
): DrawCommand[] {
  const state = resolved.get(primitive.id) ?? primitive.state();
  if (primitive instanceof ContainerPrimitive) {
    const commands: DrawCommand[] = [];
    for (const child of primitive.children) {
      commands.push(...resolveCommands(child, resolved));
    }
    if (state.opacity >= 1) {
      return commands;
    }
    return commands.map((cmd) => scaleCommandOpacity(cmd, state.opacity));
  }
  return primitive.toDrawCommands(state);
}

/**
 * Recursively translate every descendant of a container by the same delta
 * vector, preserving each descendant's offset from its parent (Requirement
 * 6.4). The container's own position is set by the caller.
 */
function translateDescendants(container: ContainerPrimitive, delta: Vec2): void {
  for (const child of container.children) {
    child.position = { x: child.position.x + delta.x, y: child.position.y + delta.y };
    if (child instanceof ContainerPrimitive) {
      translateDescendants(child, delta);
    }
  }
}

/**
 * Recursively search a container's descendants for a primitive by id.
 * Returns the matching primitive or `undefined`.
 */
function findInContainer(container: ContainerPrimitive, id: string): Primitive | undefined {
  for (const child of container.children) {
    if (child.id === id) {
      return child;
    }
    if (child instanceof ContainerPrimitive) {
      const found = findInContainer(child, id);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

/**
 * Recursively find the container holding the first descendant with the given id
 * and swap that element for `replacement` at the same index, preserving the
 * node's tree position. Returns `true` once a replacement occurs so the search
 * can stop early.
 */
function replaceInContainer(
  container: ContainerPrimitive,
  id: string,
  replacement: Primitive,
): boolean {
  const index = container.children.findIndex((child) => child.id === id);
  if (index !== -1) {
    container.children[index] = replacement;
    return true;
  }
  for (const child of container.children) {
    if (child instanceof ContainerPrimitive && replaceInContainer(child, id, replacement)) {
      return true;
    }
  }
  return false;
}

/**
 * Recursively remove the first descendant with the given id from a container.
 * Returns `true` once a removal occurs so the search can stop early.
 */
function removeFromContainer(container: ContainerPrimitive, id: string): boolean {
  const index = container.children.findIndex((child) => child.id === id);
  if (index !== -1) {
    container.children.splice(index, 1);
    return true;
  }
  for (const child of container.children) {
    if (child instanceof ContainerPrimitive && removeFromContainer(child, id)) {
      return true;
    }
  }
  return false;
}
