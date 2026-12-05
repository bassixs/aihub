import { type RefObject, useLayoutEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button, textarea, input:not([type="hidden"]), select, [tabindex]';

type Layer = 'project' | 'notch' | 'popover' | 'confirm';

// Match the visual stacking order, including dialogs rendered through portals.
const priority: Record<Layer, number> = { project: 0, notch: 1, popover: 2, confirm: 3 };

interface FocusOptions {
  layer: Layer;
  onEscape: () => void;
  returnFocus?: (opener: HTMLElement | null) => HTMLElement | null;
  identity?: string | null;
}

interface Dialog {
  element: HTMLElement;
  layer: Layer;
  opener: HTMLElement | null;
  lastFocused: HTMLElement | null;
  returnFocus: FocusOptions['returnFocus'];
  options: RefObject<FocusOptions>;
}

const dialogs = new Set<Dialog>();
let removed: Dialog[] = [];
let current: Dialog | undefined;
let pending = false;

function topDialog() {
  return [...dialogs].reduce<Dialog | undefined>(
    (top, dialog) => !top || priority[dialog.layer] >= priority[top.layer] ? dialog : top,
    undefined,
  );
}

export function hasActiveDialog() {
  return dialogs.size > 0;
}

function canFocus(element: HTMLElement | null | undefined): element is HTMLElement {
  if (!element?.isConnected || element === document.body ||
      element.matches(':disabled') || element.closest('[inert], [hidden], [aria-hidden="true"]')) {
    return false;
  }
  const { visibility, display } = getComputedStyle(element);
  return visibility === 'visible' && display !== 'none';
}

function tabbable(dialog: Dialog) {
  return [...dialog.element.querySelectorAll<HTMLElement>(FOCUSABLE)]
    .filter(element => element.tabIndex >= 0 && canFocus(element));
}

function focus(element: HTMLElement) {
  element.focus({ preventScroll: true });
}

function reconcileFocus() {
  pending = false;
  const next = topDialog();
  const previous = current;
  current = next;
  const closed = removed;
  removed = [];
  for (const dialog of dialogs) {
    if (dialog === next) dialog.element.setAttribute('aria-modal', 'true');
    else dialog.element.removeAttribute('aria-modal');
  }
  if (next === previous && (!next || next.element.contains(document.activeElement))) return;
  if (next?.element.contains(document.activeElement)) return;

  // The dialog below may also have closed in this commit, for example after deletion.
  for (const dialog of closed.sort((a, b) => priority[b.layer] - priority[a.layer])) {
    const resolve = dialog.returnFocus;
    const target = resolve ? resolve(dialog.opener) : dialog.opener;
    if (canFocus(target) && (!next || next.element.contains(target)) &&
        !closed.some(layer => layer.element.contains(target) && layer.element !== next?.element)) {
      focus(target);
      if (document.activeElement === target) return;
    }
  }
  if (next) focus(canFocus(next.lastFocused) ? next.lastFocused : tabbable(next)[0] ?? next.element);
}

function scheduleReconcile() {
  if (pending) return;
  pending = true;
  queueMicrotask(reconcileFocus);
}

function onFocusIn(event: FocusEvent) {
  const top = topDialog();
  if (!top || !(event.target instanceof HTMLElement)) return;
  if (top.element.contains(event.target)) {
    top.lastFocused = event.target;
  } else if (!pending) {
    focus(canFocus(top.lastFocused) ? top.lastFocused : tabbable(top)[0] ?? top.element);
  }
}

function onKeyDown(event: KeyboardEvent) {
  const top = topDialog();
  if (!top || event.isComposing || (event.key !== 'Escape' && event.key !== 'Tab')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.key === 'Escape') {
    if (!event.repeat) top.options.current.onEscape();
    return;
  }
  const items = tabbable(top);
  const index = items.findIndex(element => element === document.activeElement);
  const next = event.shiftKey
    ? items[index > 0 ? index - 1 : items.length - 1]
    : items[(index + 1) % items.length];
  focus(next ?? top.element);
}

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: FocusOptions,
) {
  const latest = useRef(options);
  const { identity, layer } = options;
  useLayoutEffect(() => { latest.current = options; }, [options]);
  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!active || !element) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = { element, layer, opener, lastFocused: null, returnFocus: latest.current.returnFocus, options: latest };
    element.inert = false;
    if (!dialogs.size) {
      window.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('focusin', onFocusIn);
    }
    dialogs.add(dialog);
    scheduleReconcile();
    return () => {
      dialogs.delete(dialog);
      element.removeAttribute('aria-modal');
      element.inert = true;
      removed.push(dialog);
      if (!dialogs.size) {
        window.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('focusin', onFocusIn);
      }
      scheduleReconcile();
    };
  }, [containerRef, active, identity, layer]);
}
