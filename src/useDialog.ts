import { useEffect, useRef } from "react";

// DOM order matches the visible stack, including action dialogs nested in records.
function topDialog() {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[aria-modal="true"]'),
  ).at(-1);
}
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLElement>(null);
  // Capture before React applies an input's autoFocus during the commit.
  const previousFocus = useRef(document.activeElement as HTMLElement | null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    const previous = previousFocus.current;
    if (!dialog) return;
    const focusable = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
        ),
      ).filter(
        (el) => el.getClientRects().length > 0 && !el.closest("[hidden]"),
      );
    const focusFirst = () => (focusable()[0] || dialog).focus();
    if (topDialog() === dialog && !dialog.contains(document.activeElement))
      focusFirst();
    // A dropdown menu's search box lives outside the dialog (it floats above
    // it) and handles its own keys and focus.
    const inMenu = (target: EventTarget | null) =>
      !!(target as Element | null)?.closest?.(".select-menu");
    const keydown = (event: KeyboardEvent) => {
      if (topDialog() !== dialog || inMenu(event.target)) return;
      if (event.key === "Escape") {
        // An open dropdown menu closes first; the dialog stays.
        if (
          (event.target as Element | null)?.closest?.(
            '[role="combobox"][aria-expanded="true"]',
          )
        )
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      }
      if (event.key === "Tab") {
        const items = focusable(),
          first = items[0],
          last = items.at(-1);
        if (!first) {
          event.preventDefault();
          dialog.focus();
        } else if (
          event.shiftKey &&
          (document.activeElement === first ||
            !dialog.contains(document.activeElement))
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !dialog.contains(document.activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (
        topDialog() === dialog &&
        !dialog.contains(event.target as Node) &&
        !inMenu(event.target)
      )
        focusFirst();
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", focusin);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focusin);
      queueMicrotask(() => {
        const top = topDialog();
        if (previous?.isConnected && (!top || top.contains(previous)))
          previous.focus();
      });
    };
  }, []);
  return ref;
}
