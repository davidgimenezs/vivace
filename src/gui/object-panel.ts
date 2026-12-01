// Object panel: add, select, and remove visual primitives (Requirement 13.1).
//
// Lists every primitive in the scene tree, lets the user add a primitive of any
// kind, select one to edit, and remove the current selection. All mutations go
// through the {@link GuiController}, which funnels them into the SceneEngine, so
// the panel keeps no scene state of its own — it renders from the engine's tree
// on each {@link ObjectPanel.refresh}. Every label is resolved through the
// localization service (Requirement 3.5).

import { ContainerPrimitive, Primitive } from "@engine/index";
import { type GuiController, PRIMITIVE_KINDS, type PrimitiveKind } from "./controller";
import { clear, el, option } from "./dom";
import { primitiveLabel } from "./primitive-factory";

/** A panel for adding, selecting, and removing primitives. */
export class ObjectPanel {
  /** The panel's root element, mounted by the GUI. */
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly kindSelect: HTMLSelectElement;
  private readonly removeButton: HTMLButtonElement;
  private readonly heading: HTMLElement;
  private readonly addButton: HTMLButtonElement;

  constructor(private readonly controller: GuiController) {
    this.heading = el("h2", { class: "vv-panel__title" });
    this.kindSelect = el("select", { class: "vv-object__kind" });
    this.addButton = el("button", { class: "vv-object__add", type: "button" });
    this.removeButton = el("button", { class: "vv-object__remove", type: "button" });
    this.list = el("ul", { class: "vv-object__list" });

    this.addButton.addEventListener("click", () => {
      this.controller.addPrimitive(this.kindSelect.value as PrimitiveKind);
    });
    this.removeButton.addEventListener("click", () => {
      this.controller.removeSelected();
    });

    this.root = el("section", { class: "vv-panel vv-panel--objects" }, [
      this.heading,
      el("div", { class: "vv-object__controls" }, [this.kindSelect, this.addButton, this.removeButton]),
      this.list,
    ]);

    this.refresh();
  }

  /** Re-resolve labels and rebuild the object list from the engine's tree. */
  refresh(): void {
    const t = this.controller.t.bind(this.controller);
    this.heading.textContent = t("gui.panel.objects");
    this.addButton.textContent = t("gui.action.add");
    this.removeButton.textContent = t("gui.action.remove");
    this.removeButton.disabled = this.controller.selectedId() === null;

    this.refreshKindOptions();
    this.refreshList();
  }

  /** (Re)populate the add-kind dropdown, preserving the current choice. */
  private refreshKindOptions(): void {
    const previous = this.kindSelect.value;
    clear(this.kindSelect);
    for (const kind of PRIMITIVE_KINDS) {
      this.kindSelect.append(option(kind, this.kindLabel(kind), kind === previous));
    }
    if (previous === "") {
      this.kindSelect.value = PRIMITIVE_KINDS[0];
    }
  }

  /** Rebuild the selectable list of primitives currently in the scene. */
  private refreshList(): void {
    clear(this.list);
    const selectedId = this.controller.selectedId();
    const root = this.controller.engine.getScene().root;

    // Skip the scene root itself; list its descendants with indentation by depth.
    for (const { primitive, depth } of flatten(root, 0)) {
      const item = el("li", {
        class: primitive.id === selectedId ? "vv-object__item vv-object__item--selected" : "vv-object__item",
      });
      const button = el("button", {
        class: "vv-object__select",
        type: "button",
        text: `${"\u00a0\u00a0".repeat(depth)}${primitiveLabel(primitive)}`,
      });
      button.dataset.id = primitive.id;
      button.addEventListener("click", () => this.controller.select(primitive.id));
      item.append(button);
      this.list.append(item);
    }
  }

  /** A localized label for an add-kind option, falling back to the kind id. */
  private kindLabel(kind: PrimitiveKind): string {
    // No dedicated kind keys exist in the bundle; surface the engine kind id
    // directly (stable, language-neutral) so we never show a raw missing-key.
    return kind;
  }
}

/** Pre-order flatten a container's descendants with their nesting depth. */
function flatten(
  container: ContainerPrimitive,
  depth: number,
): Array<{ primitive: Primitive; depth: number }> {
  const out: Array<{ primitive: Primitive; depth: number }> = [];
  for (const child of container.children) {
    out.push({ primitive: child, depth });
    if (child instanceof ContainerPrimitive) {
      out.push(...flatten(child, depth + 1));
    }
  }
  return out;
}
