/**
 * A text field is any element with the textarea value and selection
 * API: a `<textarea>`, a text `<input>`, or a custom element such as a
 * markdown area. The emoji elements depend only on these members.
 *
 * Nothing here touches `document` or `window` at import time, so the
 * module stays safe to import in Node.
 */

export interface TextField extends HTMLElement {
    value:string;
    selectionStart:number|null;
    selectionEnd:number|null;
    setSelectionRange (start:number, end:number):void;
    setRangeText (
        replacement:string,
        start:number,
        end:number,
        selectionMode?:SelectionMode,
    ):void;
}

/**
 * True when el has the textarea selection API: a string `value`,
 * numeric `selectionStart` and `selectionEnd`, and `setSelectionRange`
 * and `setRangeText` functions.
 */
export function isTextField (el:Element|null|undefined):el is TextField {
    if (!el) return false
    const rec = el as unknown as Record<string, unknown>
    return (
        typeof rec.value === 'string' &&
        typeof rec.selectionStart === 'number' &&
        typeof rec.selectionEnd === 'number' &&
        typeof rec.setSelectionRange === 'function' &&
        typeof rec.setRangeText === 'function'
    )
}

/**
 * Resolve to el once it passes `isTextField`. An undefined custom
 * element is awaited with `customElements.whenDefined()` and checked
 * again after it upgrades. Anything that never passes resolves null.
 */
export async function whenTextField (
    el:Element|null|undefined,
):Promise<TextField|null> {
    if (!el) return null
    if (isTextField(el)) return el
    if (!el.localName.includes('-') || el.matches(':defined')) return null
    await customElements.whenDefined(el.localName)
    // a disconnected element is not upgraded by define()
    customElements.upgrade(el)
    return isTextField(el) ? el : null
}

/**
 * Replace `start..end` of the field's value with text, as one edit the
 * browser (or the field) can undo. Fires exactly one `input` event and
 * leaves the caret after the inserted text.
 *
 * `execCommand('insertText')` makes the field fire its own trusted
 * `input` event. When it is refused, or leaves the value untouched,
 * `setRangeText()` plus a synthetic `input` event does the edit
 * instead. When the command edits the value but not as expected, the
 * field owns that edit, and a fallback would insert the text twice.
 */
export function insertText (
    field:TextField,
    text:string,
    start:number,
    end:number,
):void {
    const before = field.value
    field.focus({ preventScroll:true })
    field.setSelectionRange(start, end)

    let ok = false
    try {
        ok = document.execCommand('insertText', false, text)
    } catch {
        ok = false
    }
    if (ok && field.value !== before) return

    field.setRangeText(text, start, end, 'end')
    field.dispatchEvent(new InputEvent('input', {
        bubbles:true,
        inputType:'insertText',
        data:text,
    }))
}
