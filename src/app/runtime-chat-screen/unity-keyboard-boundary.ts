function isHtmlTextControl(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(target.type);
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

/**
 * Unity captures keys before they reach HTML controls. Stop propagation, not
 * native editing, and explicitly run the HTML keydown handler at this boundary.
 */
export function protectHtmlTextControlsFromUnityKeyboardCapture(
  documentRef: Document = document,
  onKeydown?: (event: KeyboardEvent) => void,
): () => void {
  const stopUnityKeyboardCapture = (event: Event) => {
    if (!(event instanceof KeyboardEvent) || !isHtmlTextControl(event.target)) return;
    event.stopImmediatePropagation();
    if (event.type === 'keydown') onKeydown?.(event);
  };
  const events = ['keydown', 'keypress', 'keyup'] as const;
  const windowRef = documentRef.defaultView;
  if (!windowRef) throw new Error('Unity keyboard protection requires a browser window.');
  for (const eventName of events) windowRef.addEventListener(eventName, stopUnityKeyboardCapture, { capture: true });
  return () => {
    for (const eventName of events) windowRef.removeEventListener(eventName, stopUnityKeyboardCapture, { capture: true });
  };
}
