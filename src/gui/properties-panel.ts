// Properties panel: edit the selected primitive's transform (Requirement 13.2).
//
// Exposes controls for position (x/y), opacity, scale, and rotation of the
// currently selected primitive. Each control calls the corresponding SceneEngine
// VALIDATING setter through the {@link GuiController}. When a setter rejects a
// value (opacity outside [0,1], scale outside (0,1000]), the engine keeps the
// previous value; this panel then surfaces the localized error text and resets
// the input to the primitive's retained value, so the displayed state never
// diverges from the engine (Requirements 6.8, 13.2). All labels and the error
// message are resolved through the localization service (Requirement 3.5).

import type { Primitive } from "@engine/index";
import { CodeBlock, TextPrimitive } from "@engine/index";
import type { GuiController } from "./controller";
import { el } from "./dom";

/** A panel for editing the selected primitive's position/opacity/scale/rotation. */
export class PropertiesPanel {
  readonly root: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly body: HTMLElement;
  private readonly error: HTMLElement;
  private readonly empty: HTMLElement;

  private readonly posXLabel: HTMLElement;
  private readonly posYLabel: HTMLElement;
  private readonly posX: HTMLInputElement;
  private readonly posY: HTMLInputElement;
  private readonly opacityLabel: HTMLElement;
  private readonly opacity: HTMLInputElement;
  private readonly scaleLabel: HTMLElement;
  private readonly scale: HTMLInputElement;
  private readonly rotationLabel: HTMLElement;
  private readonly rotation: HTMLInputElement;
  private readonly textLabel: HTMLElement;
  private readonly text: HTMLInputElement;
  private readonly textRow: HTMLElement;

  constructor(private readonly controller: GuiController) {
    this.heading = el("h2", { class: "vv-panel__title" });
    this.empty = el("p", { class: "vv-properties__empty" });
    this.error = el("p", { class: "vv-properties__error", dataset: { role: "error" } });

    this.posX = el("input", { class: "vv-prop__input", type: "number", step: "0.1", dataset: { field: "posX" } });
    this.posY = el("input", { class: "vv-prop__input", type: "number", step: "0.1", dataset: { field: "posY" } });
    this.opacity = el("input", { class: "vv-prop__input", type: "number", step: "0.05", min: "0", max: "1", dataset: { field: "opacity" } });
    this.scale = el("input", { class: "vv-prop__input", type: "number", step: "0.1", min: "0", max: "1000", dataset: { field: "scale" } });
    this.rotation = el("input", { class: "vv-prop__input", type: "number", step: "1", dataset: { field: "rotation" } });
    this.text = el("input", { class: "vv-prop__input vv-prop__input--text", type: "text", dataset: { field: "text" } });

    this.posXLabel = el("span", { class: "vv-prop__label" });
    this.posYLabel = el("span", { class: "vv-prop__label" });
    this.opacityLabel = el("span", { class: "vv-prop__label" });
    this.scaleLabel = el("span", { class: "vv-prop__label" });
    this.rotationLabel = el("span", { class: "vv-prop__label" });
    this.textLabel = el("span", { class: "vv-prop__label" });

    // Commit position on either axis change.
    const commitPosition = (): void => {
      this.controller.setPosition(numberOf(this.posX), numberOf(this.posY));
    };
    this.posX.addEventListener("change", commitPosition);
    this.posY.addEventListener("change", commitPosition);
    this.opacity.addEventListener("change", () => this.controller.setOpacity(numberOf(this.opacity)));
    this.scale.addEventListener("change", () => this.controller.setScale(numberOf(this.scale)));
    this.rotation.addEventListener("change", () => this.controller.setRotation(numberOf(this.rotation)));
    this.text.addEventListener("change", () => this.controller.setText(this.text.value));

    this.textRow = this.row(this.textLabel, this.text);

    this.body = el("div", { class: "vv-properties__body" }, [
      this.textRow,
      this.field(this.posXLabel, this.posX, "x"),
      this.field(this.posYLabel, this.posY, "y"),
      this.row(this.opacityLabel, this.opacity),
      this.row(this.scaleLabel, this.scale),
      this.row(this.rotationLabel, this.rotation),
    ]);

    this.root = el("section", { class: "vv-panel vv-panel--properties" }, [
      this.heading,
      this.empty,
      this.body,
      this.error,
    ]);

    this.refresh();
  }

  /** Re-resolve labels and reflect the selected primitive's current values. */
  refresh(): void {
    const t = this.controller.t.bind(this.controller);
    this.heading.textContent = t("gui.panel.properties");
    this.posXLabel.textContent = `${t("gui.property.position")} x`;
    this.posYLabel.textContent = `${t("gui.property.position")} y`;
    this.opacityLabel.textContent = t("gui.property.opacity");
    this.scaleLabel.textContent = t("gui.property.scale");
    this.rotationLabel.textContent = t("gui.property.rotation");
    this.textLabel.textContent = t("gui.property.text");

    const primitive = this.selectedPrimitive();
    const hasSelection = primitive !== undefined;
    this.body.style.display = hasSelection ? "" : "none";
    this.empty.style.display = hasSelection ? "none" : "";
    this.empty.textContent = hasSelection ? "" : t("gui.panel.properties");

    if (primitive !== undefined) {
      this.posX.value = String(primitive.position.x);
      this.posY.value = String(primitive.position.y);
      this.opacity.value = String(primitive.opacity);
      this.scale.value = String(primitive.scale);
      this.rotation.value = String(primitive.rotation);
    }

    // The text field shows only for primitives that carry editable text content
    // (TextPrimitive / CodeBlock); on refresh its value is reset to the
    // primitive's current text/source so a rejected or external change stays in
    // sync with the engine.
    const textContent = textContentOf(primitive);
    const showText = textContent !== null;
    this.textRow.style.display = showText ? "" : "none";
    if (textContent !== null) {
      this.text.value = textContent;
    }

    // Surface the last operation's localized error (if any). The engine retains
    // the previous value on rejection, and the inputs were just reset to it.
    const errorText = this.controller.currentErrorText();
    this.error.textContent = errorText ?? "";
    this.error.style.display = errorText ? "" : "none";
  }

  /** The selected primitive, or `undefined` when none is selected. */
  private selectedPrimitive(): Primitive | undefined {
    const id = this.controller.selectedId();
    return id === null ? undefined : this.controller.engine.getPrimitive(id);
  }

  /** A labelled control row. */
  private row(label: HTMLElement, input: HTMLElement): HTMLElement {
    return el("label", { class: "vv-prop" }, [label, input]);
  }

  /** A labelled control row tagged with a position-axis dataset for tests. */
  private field(label: HTMLElement, input: HTMLElement, axis: string): HTMLElement {
    return el("label", { class: "vv-prop", dataset: { axis } }, [label, input]);
  }
}

/** Parse an input's value to a number, treating blank/invalid as NaN. */
function numberOf(input: HTMLInputElement): number {
  const raw = input.value.trim();
  if (raw === "") return Number.NaN;
  return Number(raw);
}

/**
 * The editable text content of a primitive — a {@link TextPrimitive}'s `text` or
 * a {@link CodeBlock}'s `source` — or `null` for kinds that carry no text (so
 * the text field stays hidden).
 */
function textContentOf(primitive: Primitive | undefined): string | null {
  if (primitive instanceof TextPrimitive) {
    return primitive.text;
  }
  if (primitive instanceof CodeBlock) {
    return primitive.source;
  }
  return null;
}
