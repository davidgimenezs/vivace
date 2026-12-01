// Tiny DOM construction helpers for the Authoring GUI.
//
// The GUI is built with plain TypeScript + DOM APIs (no UI framework is
// installed). These helpers keep panel code declarative without pulling in a
// dependency: `el` creates an element with common props and children, and
// `option` builds a `<select>` option. They perform no I/O and create only
// detached nodes, so they are safe to use under jsdom in tests.

/** Common properties accepted by {@link el}. */
export interface ElProps {
  /** CSS class name. */
  class?: string;
  /** Text content (sets `textContent`). */
  text?: string;
  /** `title` attribute (tooltip). */
  title?: string;
  /** Input `type` (for `<input>`). */
  type?: string;
  /** Input/select `value`. */
  value?: string;
  /** Input `min`. */
  min?: string;
  /** Input `max`. */
  max?: string;
  /** Input `step`. */
  step?: string;
  /** Whether a control is disabled. */
  disabled?: boolean;
  /** `data-*` attributes, keyed without the `data-` prefix. */
  dataset?: Record<string, string>;
}

/**
 * Create an element of `tag`, apply `props`, and append `children` (strings
 * become text nodes). Returns the concrete element type for the tag so callers
 * keep full typing (e.g. an `HTMLInputElement` for `"input"`).
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  children: ReadonlyArray<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class !== undefined) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.title !== undefined) node.title = props.title;

  // Input/select-flavored props. Casting is safe: these are no-ops on elements
  // that don't have the property, and callers only pass them for inputs/selects.
  const inputLike = node as unknown as HTMLInputElement;
  if (props.type !== undefined) inputLike.type = props.type;
  if (props.value !== undefined) inputLike.value = props.value;
  if (props.min !== undefined) inputLike.min = props.min;
  if (props.max !== undefined) inputLike.max = props.max;
  if (props.step !== undefined) inputLike.step = props.step;
  if (props.disabled !== undefined) inputLike.disabled = props.disabled;

  if (props.dataset !== undefined) {
    for (const [key, value] of Object.entries(props.dataset)) {
      node.dataset[key] = value;
    }
  }

  for (const child of children) {
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/** Build an `<option>` with the given value/label, optionally pre-selected. */
export function option(value: string, label: string, selected: boolean): HTMLOptionElement {
  const opt = document.createElement("option");
  opt.value = value;
  opt.textContent = label;
  opt.selected = selected;
  return opt;
}

/** Remove all children of `node`. */
export function clear(node: HTMLElement): void {
  node.replaceChildren();
}
