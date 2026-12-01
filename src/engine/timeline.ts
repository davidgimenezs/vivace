// Timeline: the ordered, time-indexed schedule of animations within a Scene.
//
// This module implements timeline authoring/scheduling (task 10.1): appending
// played animations as time-indexed entries, advancing the authoring `cursor`
// for both plays and waits, computing the scene's total duration, and rejecting
// negative durations without mutating the timeline (Requirements 8.1-8.5, 8.8).
// `stateAt` display-list computation lives on the Scene Engine and is added by
// task 10.5. See design.md "Timeline".

import type { AnimationSpec } from "@animation/index";
import { err, localizedError, ok, type LocalizedError, type Result } from "@core/index";

/**
 * A single scheduled animation on the {@link Timeline}.
 *
 * Carries a stable `id`, the self-contained animation `spec` (its target id,
 * start/target values, and easing — which is what makes scene-state evaluation
 * order- and history-independent), the seconds-valued `startTime` (>= 0,
 * Requirement 8.1), and `duration` (>= 0; > 0 for a scheduled animation).
 */
export interface TimelineEntry {
  id: string;
  /** Self-contained animation: target id, start/target values, easing (Req 9). */
  spec: AnimationSpec;
  /** Seconds from scene start, >= 0 (Requirement 8.1). */
  startTime: number;
  /** Duration in seconds, > 0 for scheduled animations (Requirement 8.1). */
  duration: number;
}

let entryCounter = 0;

/** Generate a stable, scene-unique id for a new timeline entry. */
function generateEntryId(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `entry-${cryptoObj.randomUUID()}`;
  }
  entryCounter += 1;
  return `entry-${entryCounter}`;
}

/**
 * The schedule of animations for a scene.
 *
 * `cursor` is the current authoring position in seconds, initialized to 0 for a
 * scene with no scheduled entries (Requirement 8.2). Entries are kept in
 * authoring order, each anchored at the cursor position at the time it was
 * played.
 */
export class Timeline {
  /** Scheduled entries in authoring order. */
  entries: TimelineEntry[];
  /** Current authoring position, in seconds (Requirement 8.2). */
  cursor: number;

  constructor() {
    this.entries = [];
    this.cursor = 0;
  }

  /**
   * Schedule an animation to play at the current cursor for `duration` seconds.
   *
   * Appends a {@link TimelineEntry} whose `startTime` equals the current cursor,
   * then advances the cursor by `duration` (Requirements 8.1, 8.3). A negative
   * `duration` is rejected: no entry is added, the cursor is left unchanged, and
   * a localized `error.timeline.invalidDuration` is returned (Requirement 8.8).
   */
  play(spec: AnimationSpec, duration: number): Result<void, LocalizedError> {
    if (duration < 0) {
      return err(localizedError("error.timeline.invalidDuration", { duration: String(duration) }));
    }
    this.entries.push({
      id: generateEntryId(),
      spec,
      startTime: this.cursor,
      duration,
    });
    this.cursor += duration;
    return ok(undefined);
  }

  /**
   * Advance the authoring cursor by `seconds` without scheduling anything.
   *
   * Adds no entry to the timeline (Requirement 8.4). A negative `seconds` is
   * rejected: the cursor is left unchanged and a localized
   * `error.timeline.invalidDuration` is returned (Requirement 8.8).
   */
  wait(seconds: number): Result<void, LocalizedError> {
    if (seconds < 0) {
      return err(localizedError("error.timeline.invalidDuration", { duration: String(seconds) }));
    }
    this.cursor += seconds;
    return ok(undefined);
  }

  /**
   * The total duration of the scene in seconds: the end time of the
   * latest-ending entry (`max(startTime + duration)`), or 0 when the timeline
   * has no entries (Requirement 8.5).
   */
  totalDuration(): number {
    let total = 0;
    for (const entry of this.entries) {
      const end = entry.startTime + entry.duration;
      if (end > total) {
        total = end;
      }
    }
    return total;
  }
}
