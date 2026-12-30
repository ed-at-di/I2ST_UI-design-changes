import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { protectHtmlTextControlsFromUnityKeyboardCapture } from './unity-keyboard-boundary';

class TextArea extends EventTarget {}
class Input extends EventTarget {
  constructor(readonly type = 'text') {
    super();
  }
}
class HtmlElement extends EventTarget {
  constructor(readonly isContentEditable = false) {
    super();
  }
}
class TestKeyboardEvent extends Event {
  constructor(type: string, target: EventTarget) {
    super(type, { cancelable: true });
    Object.defineProperty(this, 'target', { value: target });
  }
}

describe('protectHtmlTextControlsFromUnityKeyboardCapture', () => {
  let windowRef: EventTarget;
  let documentRef: Document;

  beforeEach(() => {
    vi.stubGlobal('HTMLTextAreaElement', TextArea);
    vi.stubGlobal('HTMLInputElement', Input);
    vi.stubGlobal('HTMLElement', HtmlElement);
    vi.stubGlobal('KeyboardEvent', TestKeyboardEvent);
    windowRef = new EventTarget();
    documentRef = { defaultView: windowRef } as unknown as Document;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses window capture and removes the same listeners on teardown', () => {
    const add = vi.spyOn(windowRef, 'addEventListener');
    const remove = vi.spyOn(windowRef, 'removeEventListener');
    const removeBoundary = protectHtmlTextControlsFromUnityKeyboardCapture(documentRef);

    expect(add.mock.calls.map(([name, , capture]) => [name, capture])).toEqual([
      ['keydown', { capture: true }], ['keypress', { capture: true }], ['keyup', { capture: true }],
    ]);
    removeBoundary();
    expect(remove.mock.calls).toEqual(add.mock.calls);
  });

  it.each(['keydown', 'keypress', 'keyup'])('blocks Unity %s cancellation without preventing native editing', type => {
    const removeBoundary = protectHtmlTextControlsFromUnityKeyboardCapture(documentRef);
    const unityListener = vi.fn((event: Event) => event.preventDefault());
    windowRef.addEventListener(type, unityListener, true);
    const event = new TestKeyboardEvent(type, new TextArea());

    windowRef.dispatchEvent(event);

    expect(unityListener).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    removeBoundary();
    windowRef.dispatchEvent(new TestKeyboardEvent(type, new TextArea()));
    expect(unityListener).toHaveBeenCalledOnce();
  });

  it('forwards only keydown to the HTML handler and preserves its cancellation', () => {
    const onKeydown = vi.fn((event: KeyboardEvent) => event.preventDefault());
    const removeBoundary = protectHtmlTextControlsFromUnityKeyboardCapture(documentRef, onKeydown);
    const event = new TestKeyboardEvent('keydown', new TextArea());

    windowRef.dispatchEvent(event);
    windowRef.dispatchEvent(new TestKeyboardEvent('keypress', new TextArea()));
    windowRef.dispatchEvent(new TestKeyboardEvent('keyup', new TextArea()));

    expect(onKeydown).toHaveBeenCalledOnce();
    expect(onKeydown).toHaveBeenCalledWith(event);
    expect(event.defaultPrevented).toBe(true);
    removeBoundary();
  });

  it.each([new Input(), new HtmlElement(true)])('protects other editable text controls', target => {
    const removeBoundary = protectHtmlTextControlsFromUnityKeyboardCapture(documentRef);
    const unityListener = vi.fn();
    windowRef.addEventListener('keydown', unityListener, true);

    windowRef.dispatchEvent(new TestKeyboardEvent('keydown', target));

    expect(unityListener).not.toHaveBeenCalled();
    removeBoundary();
  });

  it.each([new HtmlElement(), new Input('checkbox')])('keeps canvas and non-text keyboard events available to Unity', target => {
    const removeBoundary = protectHtmlTextControlsFromUnityKeyboardCapture(documentRef);
    const unityListener = vi.fn();
    windowRef.addEventListener('keydown', unityListener, true);

    windowRef.dispatchEvent(new TestKeyboardEvent('keydown', target));

    expect(unityListener).toHaveBeenCalledOnce();
    removeBoundary();
  });
});
