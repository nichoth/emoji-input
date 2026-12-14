/**
 * A minimal text field for tests: a contenteditable custom element
 * whose `value` is its text content and which implements the textarea
 * selection API. It stands in for a markdown area without depending
 * on one.
 *
 * Like a textarea, it keeps its selection while it does not have
 * focus, and puts it back in the document when it gets focus again.
 */
export class FixtureField extends HTMLElement {
    private start = 0
    private end = 0

    connectedCallback ():void {
        this.contentEditable = 'plaintext-only'
        this.setAttribute('role', 'textbox')
        this.style.whiteSpace = 'pre-wrap'
        this.addEventListener('focus', this.onFocus)
    }

    disconnectedCallback ():void {
        this.removeEventListener('focus', this.onFocus)
    }

    get value ():string {
        return this.textContent ?? ''
    }

    set value (v:string) {
        this.textContent = v
        this.start = this.end = v.length
    }

    get selectionStart ():number {
        this.readSelection()
        return this.start
    }

    get selectionEnd ():number {
        this.readSelection()
        return this.end
    }

    setSelectionRange (start:number, end:number):void {
        const n = this.value.length
        this.start = Math.min(start, n)
        this.end = Math.min(Math.max(end, this.start), n)
        if (document.activeElement === this) this.writeSelection()
    }

    setRangeText (
        text:string,
        start:number,
        end:number,
        _mode?:SelectionMode,
    ):void {
        const v = this.value
        this.value = v.slice(0, start) + text + v.slice(end)
        const caret = start + text.length
        this.setSelectionRange(caret, caret)
    }

    private onFocus = ():void => {
        this.writeSelection()
    }

    /** Copy the document selection, if it is inside this element. */
    private readSelection ():void {
        if (document.activeElement !== this) return
        const sel = document.getSelection()
        if (!sel?.rangeCount) return
        const range = sel.getRangeAt(0)
        if (!this.contains(range.startContainer)) return
        this.start = this.offsetOf(range.startContainer, range.startOffset)
        this.end = this.offsetOf(range.endContainer, range.endOffset)
    }

    private writeSelection ():void {
        const range = document.createRange()
        range.setStart(...this.pointAt(this.start))
        range.setEnd(...this.pointAt(this.end))
        const sel = document.getSelection()
        sel?.removeAllRanges()
        sel?.addRange(range)
    }

    private offsetOf (node:Node, offset:number):number {
        const r = document.createRange()
        r.setStart(this, 0)
        r.setEnd(node, offset)
        return r.toString().length
    }

    private pointAt (offset:number):[Node, number] {
        const walk = document.createTreeWalker(this, NodeFilter.SHOW_TEXT)
        let left = offset
        let last:Text|null = null
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            last = n as Text
            if (left <= last.length) return [last, left]
            left -= last.length
        }
        return last ? [last, last.length] : [this, 0]
    }
}

/** Define FixtureField, or a fresh subclass, under tag. */
export function defineFixtureField (tag:string):void {
    if (customElements.get(tag)) return
    customElements.define(tag, class extends FixtureField {})
}
