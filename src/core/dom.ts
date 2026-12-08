export function clamp(number: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, number));
}

/**
 * Replaces all children of `parent` with `nodes`.
 *
 * Stands in for `Element.replaceChildren`, which needs Chromium 86; webOS 6
 * (Chromium 79) and Jellyfin Media Player (Chromium 83) lack it.
 */
export function replaceChildNodes(parent: Element, ...nodes: Node[]): void {
  parent.textContent = '';
  parent.append(...nodes);
}
