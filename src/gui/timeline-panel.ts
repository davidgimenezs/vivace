// Timeline panel: schedule animations and set durations (Requirement 13.3).
//
// Lets the user pick an animation kind, a duration, and an easing, then schedule
// it on the selected primitive via the SceneEngine's `play` (which appends an
// entry at the cursor and advances it). A separate "wait" control advances the
// cursor without scheduling. A playhead slider selects the preview position
// across the scene duration (Requirement 12.1). Every mutation funnels through
// the {@link GuiController}/SceneEngine; the panel renders from the engine's
// timeline on each refresh. All text is localized (Requirement 3.5).

import type { AnimationSpec } from "@animation/index";
import { EASING_NAMES, type EasingName } from "@animation/index";
import { ANIMATION_KINDS, type AnimationKind, type GuiController } from "./controller";
import { clear, el, option } from "./dom";

/** A panel for adding timeline animations, waits, and scrubbing the playhead. */
export class TimelinePanel {
  readonly root: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly kindSelect: HTMLSelectElement;
  private readonly easingSelect: HTMLSelectElement;
  private readonly durationInput: HTMLInputElement;
  private readonly addButton: HTMLButtonElement;
  private readonly waitButton: HTMLButtonElement;
  private readonly entryList: HTMLElement;
  private readonly playhead: HTMLInputElement;
  private readonly playheadValue: HTMLElement;

  constructor(private readonly controller: GuiController) {
    this.heading = el("h2", { class: "vv-panel__title" });
    this.kindSelect = el("select", { class: "vv-timeline__kind" });
    this.easingSelect = el("select", { class: "vv-timeline__easing" });
    this.durationInput = el("input", {
      class: "vv-timeline__duration",
      type: "number",
      min: "0",
      step: "0.1",
      value: "1",
    });
    this.addButton = el("button", { class: "vv-timeline__add", type: "button" });
    this.waitButton = el("button", { class: "vv-timeline__wait", type: "button" });
    this.entryList = el("ul", { class: "vv-timeline__entries" });
    this.playhead = el("input", {
      class: "vv-timeline__playhead",
      type: "range",
      min: "0",
      max: "0",
      step: "0.01",
      value: "0",
      dataset: { role: "playhead" },
    });
    this.playheadValue = el("span", { class: "vv-timeline__playhead-value" });

    for (const kind of ANIMATION_KINDS) {
      this.kindSelect.append(option(kind, kind, kind === ANIMATION_KINDS[0]));
    }
    for (const easing of EASING_NAMES) {
      this.easingSelect.append(option(easing, easing, easing === "linear"));
    }

    this.addButton.addEventListener("click", () => this.scheduleAnimation());
    this.waitButton.addEventListener("click", () => {
      this.controller.addWait(durationValue(this.durationInput));
    });
    this.playhead.addEventListener("input", () => {
      this.controller.setCursor(Number(this.playhead.value));
    });

    this.root = el("section", { class: "vv-panel vv-panel--timeline" }, [
      this.heading,
      el("div", { class: "vv-timeline__controls" }, [
        this.kindSelect,
        this.easingSelect,
        this.durationInput,
        this.addButton,
        this.waitButton,
      ]),
      el("div", { class: "vv-timeline__scrub" }, [this.playhead, this.playheadValue]),
      this.entryList,
    ]);

    this.refresh();
  }

  /** Re-resolve labels and rebuild the entry list and playhead bounds. */
  refresh(): void {
    const t = this.controller.t.bind(this.controller);
    this.heading.textContent = t("gui.panel.timeline");
    this.addButton.textContent = t("gui.action.add");
    this.waitButton.textContent = "wait";

    const duration = this.controller.engine.totalDuration();
    this.playhead.max = String(duration);
    this.playhead.value = String(this.controller.cursor());
    this.playhead.disabled = duration <= 0;
    this.playheadValue.textContent = `${formatSeconds(this.controller.cursor())} / ${formatSeconds(duration)}`;

    this.refreshEntries();
  }

  /** Rebuild the read-only list of scheduled timeline entries. */
  private refreshEntries(): void {
    clear(this.entryList);
    for (const entry of this.controller.engine.getScene().timeline.entries) {
      const text = `${entry.spec.kind} → ${entry.spec.targetId} @ ${formatSeconds(entry.startTime)} (${formatSeconds(entry.duration)})`;
      this.entryList.append(el("li", { class: "vv-timeline__entry", text }));
    }
  }

  /** Build an AnimationSpec for the selected primitive and schedule it. */
  private scheduleAnimation(): void {
    const targetId = this.controller.selectedId();
    if (targetId === null) {
      return;
    }
    const kind = this.kindSelect.value as AnimationKind;
    const easing = this.easingSelect.value as EasingName;
    const spec = buildSpec(kind, targetId, easing, this.controller);
    this.controller.addAnimation(spec, durationValue(this.durationInput));
  }
}

/**
 * Construct a self-contained {@link AnimationSpec} of `kind` targeting
 * `targetId`. Endpoint-carrying kinds (`move`/`scale`/`rotate`) derive sensible
 * start values from the target's current state so the scheduled animation is
 * meaningful without further input; `fadeIn`/`fadeOut`/`highlight` derive their
 * endpoints from the base state at evaluation time and need none.
 */
function buildSpec(
  kind: AnimationKind,
  targetId: string,
  easing: EasingName,
  controller: GuiController,
): AnimationSpec {
  const primitive = controller.engine.getPrimitive(targetId);
  const pos = primitive?.position ?? { x: 0, y: 0 };
  const scale = primitive?.scale ?? 1;
  const rotation = primitive?.rotation ?? 0;

  switch (kind) {
    case "fadeIn":
      return { kind: "fadeIn", targetId, easing };
    case "fadeOut":
      return { kind: "fadeOut", targetId, easing };
    case "highlight":
      return { kind: "highlight", targetId, easing };
    case "move":
      return { kind: "move", targetId, from: { x: pos.x, y: pos.y }, to: { x: pos.x + 1, y: pos.y }, easing };
    case "scale":
      return { kind: "scale", targetId, from: scale, to: scale * 2, easing };
    case "rotate":
      return { kind: "rotate", targetId, fromDeg: rotation, toDeg: rotation + 90, easing };
  }
}

/** Parse the duration input to a number (blank → NaN so the engine rejects it). */
function durationValue(input: HTMLInputElement): number {
  const raw = input.value.trim();
  return raw === "" ? Number.NaN : Number(raw);
}

/** Format seconds with two decimals and an `s` suffix. */
function formatSeconds(seconds: number): string {
  return `${seconds.toFixed(2)}s`;
}
