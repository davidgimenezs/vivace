// The controller contract the Authoring GUI panels depend on.
//
// Panels (object, properties, timeline, format selector, header) are built as
// small modules that talk to the rest of the GUI exclusively through this
// interface. Keeping the contract in its own module avoids a circular import
// between the panels and the `AuthoringGui` class that implements it.
//
// Every mutating method funnels through the injected `SceneEngine` — the same
// API project loading uses — so a GUI-authored scene and a project-loaded scene
// construct identical engine objects (Requirement 13.5). The controller holds
// only view state (the current selection and the preview playhead); it never
// keeps a parallel copy of the scene model.

import type { AnimationSpec } from "@animation/index";
import type { SceneEngine } from "@engine/index";
import type { LocalizationService } from "@l10n/index";

/** The visual-primitive kinds the object panel can add. */
export type PrimitiveKind = "text" | "shape" | "arrow" | "container" | "code";

/** Every addable primitive kind, in the order the object panel offers them. */
export const PRIMITIVE_KINDS: readonly PrimitiveKind[] = [
  "text",
  "shape",
  "arrow",
  "container",
  "code",
];

/** The animation kinds the timeline panel can schedule. */
export type AnimationKind = AnimationSpec["kind"];

/** Every schedulable animation kind, in the order the timeline panel offers them. */
export const ANIMATION_KINDS: readonly AnimationKind[] = [
  "fadeIn",
  "fadeOut",
  "move",
  "scale",
  "rotate",
  "highlight",
];

/**
 * The operations the GUI exposes to its panels.
 *
 * Mutators apply their change through the {@link SceneEngine}, record any
 * resulting localized error for display, and refresh the affected panels and
 * the live preview. Read accessors expose the engine, the localization service,
 * the current selection/playhead, and the localized text of the last error.
 */
export interface GuiController {
  /** The scene engine every mutation funnels through (Requirement 13.5). */
  readonly engine: SceneEngine;
  /** The localization service all displayed text is resolved through (Req 3.5). */
  readonly localization: LocalizationService;

  /** Resolve a text key to the active locale (shorthand for `localization.t`). */
  t(key: string, params?: Record<string, string>): string;

  /** The id of the currently selected primitive, or `null` when none is selected. */
  selectedId(): string | null;
  /** Select a primitive by id (or clear the selection with `null`) and refresh. */
  select(id: string | null): void;

  /** Add a new primitive of `kind` to the scene root and select it. */
  addPrimitive(kind: PrimitiveKind): void;
  /** Remove the currently selected primitive, if any, and clear the selection. */
  removeSelected(): void;

  /** Set the selected primitive's opacity through the validating setter. */
  setOpacity(value: number): void;
  /** Set the selected primitive's scale through the validating setter. */
  setScale(value: number): void;
  /** Set the selected primitive's rotation (normalized into [0, 360)). */
  setRotation(value: number): void;
  /** Move the selected primitive to a logical-space position. */
  setPosition(x: number, y: number): void;

  /**
   * Set the selected primitive's text content through the engine's validating
   * `setText`. Applies to a TextPrimitive (edited in place) or a CodeBlock
   * (replaced by a re-tokenized block with the same id); other kinds reject with
   * a localized error. A no-op when nothing is selected.
   */
  setText(text: string): void;

  /** Schedule an animation at the current authoring cursor for `duration` seconds. */
  addAnimation(spec: AnimationSpec, duration: number): void;
  /** Advance the authoring cursor by `seconds` without scheduling an entry. */
  addWait(seconds: number): void;

  /** The preview playhead position, in seconds (Requirement 12.1). */
  cursor(): number;
  /** Set the preview playhead (clamped to the scene duration) and re-render. */
  setCursor(t: number): void;

  /** Select the active output format by id through the validating setter. */
  setFormat(id: string): void;

  /** Switch the active locale and re-render all visible text (Requirement 3.4). */
  setLocale(locale: string): void;

  /**
   * The last error's localized message, or `null` when the most recent
   * operation succeeded. Panels surface this to the user (Requirements 6.8, 13.2).
   */
  currentErrorText(): string | null;

  /** Rebuild the dynamic panels and re-render the live preview. */
  refresh(): void;
}
