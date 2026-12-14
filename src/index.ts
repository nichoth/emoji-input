/**
 * <emoji-input>
 *
 * Wrap a text field: a <textarea>, an <input>, or any element with the
 * textarea selection API. When the user types `:` followed by
 * two or more characters, a popover opens at the caret with matching
 * emoji. Arrow keys move, Enter/Tab insert, Escape closes.
 *
 * No shadow DOM. The list is a plain child element with class
 * `emoji-search-list`; import `index.css` alongside the component
 * and use `--emoji-search-*` custom properties for theming.
 *
 *   <emoji-input>
 *     <textarea></textarea>
 *   </emoji-input>
 *
 * Or attach to a field that lives elsewhere:
 *
 *   const el = document.querySelector('emoji-input')
 *   el.attach(document.querySelector('#chat'))
 *
 * Pass your own data (e.g. from `unicode-emoji-json` or `emojibase-data`)
 * via `el.emojis = [{ emoji: '🍕', name: 'pizza', keywords: ['food'] }]`.
 */

import { DEFAULT_EMOJIS, type EmojiEntry } from './data.js'
import { search } from './search.js'
import { placePopover, type AnchorRect } from './placement.js'
import {
    isTextField,
    whenTextField,
    insertText,
    type TextField,
} from './text-field.js'
export { EmojiPicker } from './picker.js'
export { EmojiButton } from './button.js'
export { DEFAULT_EMOJIS, type EmojiEntry } from './data.js'
export { isTextField, type TextField } from './text-field.js'
export type EmojiSelectDetail = {
    emoji:EmojiEntry;
    query:string;
}

const TRIGGER = /:([a-z0-9_+-]*)$/i

// ---------------------------------------------------------------------
// Caret position (mirror-div technique)
// ---------------------------------------------------------------------

const MIRROR_PROPS = [
    'boxSizing', 'width', 'height',
    'overflowX', 'overflowY',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'borderStyle',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize',
    'fontSizeAdjust', 'lineHeight', 'fontFamily',
    'textAlign', 'textTransform', 'textIndent', 'textDecoration',
    'letterSpacing', 'wordSpacing', 'tabSize', 'whiteSpace',
    'wordWrap', 'wordBreak',
] as const

const Base = typeof HTMLElement !== 'undefined' ?
    HTMLElement :
    class {} as unknown as typeof HTMLElement

// ---------------------------------------------------------------------
// Element
// ---------------------------------------------------------------------

export class EmojiInput extends Base {
    static TAG = 'emoji-input'

    static define (tag = EmojiInput.TAG):void {
        if (typeof window === 'undefined' || !window.customElements) return
        if (!customElements.get(tag)) {
            customElements.define(tag, EmojiInput)
        }
    }

    constructor () {
        super()
        const defaults:{
            emojis:EmojiEntry[];
            minChars:number;
            maxResults:number;
        } = {
            emojis:DEFAULT_EMOJIS,
            minChars:2,
            maxResults:8,
        }
        for (const prop of
            ['emojis', 'minChars', 'maxResults'] as const
        ) {
            if (Object.prototype.hasOwnProperty.call(this, prop)) {
                defaults[prop] = (this as any)[prop]
                delete (this as any)[prop]
            }
        }
        this.emojis = defaults.emojis
        this.minChars = defaults.minChars
        this.maxResults = defaults.maxResults
    }

    static render (uid:string):string {
        return `<div class="emoji-search-list"
            popover="manual"
            role="listbox"
            aria-label="Emoji suggestions"
            id="${uid}-list"
        ></div>`
    }

    private hydrate ():void {
        this.list.addEventListener('pointerdown', ev => ev.preventDefault())
        this.list.addEventListener('click', ev => {
            const row = (ev.target as HTMLElement)
                .closest<HTMLElement>('.emoji-search-item')
            if (!row) return
            this.index = Number(row.dataset.index)
            this.commit()
        })
        this.list.addEventListener('pointermove', ev => {
            const row = (ev.target as HTMLElement)
                .closest<HTMLElement>(
                    '.emoji-search-item'
                )
            if (!row) return
            const i = Number(row.dataset.index)
            if (i !== this.index) {
                this.index = i
                this.paintSelection()
            }
        })
    }

    declare emojis:EmojiEntry[]
    declare minChars:number
    declare maxResults:number

    private field:TextField|null = null
    private list!:HTMLElement
    private results:EmojiEntry[] = []
    private index = 0
    private query = ''
    private range:{ start:number; end:number }|null = null
    private observer:MutationObserver|null = null
    // bumped on every connect and disconnect, so a field that upgrades
    // after this element has moved on is not attached
    private lookup = 0
    private awaited = new WeakSet<Element>()

    private uid = `emoji-search-${Math.random().toString(36).slice(2, 8)}`

    connectedCallback ():void {
        const root = this.getRootNode() as Document|ShadowRoot
        if (!this.list) {
            const existing = this.querySelector<HTMLElement>(
                '.emoji-search-list'
            )
            if (existing) {
                this.list = existing
                this.uid = existing.id.replace(/-list$/, '')
                    || this.uid
            } else {
                const wrapper = document.createElement('div')
                wrapper.innerHTML = EmojiInput.render(this.uid)
                this.list = wrapper
                    .firstElementChild as HTMLElement
            }
            this.hydrate()
        }
        if (!this.list.isConnected) this.append(this.list)

        this.lookup++
        const forId = this.getAttribute('for')
        if (forId) {
            this.attachWhenReady(root.getElementById(forId))
        } else {
            this.attachSlotted()
            this.observer = new MutationObserver(() => {
                if (!this.field) this.attachSlotted()
            })
            this.observer.observe(this, { childList:true, subtree:true })
        }
    }

    disconnectedCallback ():void {
        this.lookup++
        this.detach()
        this.observer?.disconnect()
    }

    /** Hook up a text field: a textarea, an input, or any element with
     * the textarea selection API. */
    attach (field:TextField):void {
        this.detach()
        this.field = field
        field.addEventListener('input', this.onInput)
        // capture phase, so a prevented key reaches the field's own
        // handlers already marked defaultPrevented
        field.addEventListener('keydown', this.onKeydown, true)
        field.addEventListener('blur', this.close)
        field.addEventListener('scroll', this.reposition)
        field.setAttribute('aria-autocomplete', 'list')
        window.addEventListener('resize', this.reposition)
        window.addEventListener('scroll', this.reposition, true)
    }

    detach ():void {
        if (!this.field) return
        const f = this.field
        this.close()
        f.removeAttribute('aria-autocomplete')
        f.removeEventListener('input', this.onInput)
        f.removeEventListener('keydown', this.onKeydown, true)
        f.removeEventListener('blur', this.close)
        f.removeEventListener('scroll', this.reposition)
        window.removeEventListener('resize', this.reposition)
        window.removeEventListener('scroll', this.reposition, true)
        this.field = null
    }

    get isOpen ():boolean {
        return this.list.matches(':popover-open')
    }

    close = ():void => {
        if (this.isOpen) this.list.hidePopover()
        this.results = []
        this.range = null
        this.field?.removeAttribute('aria-activedescendant')
        this.field?.removeAttribute('aria-controls')
    }

    // -- private -------------------------------------------------------

    /** The first descendant that is a text field, or that may become
     * one when its custom element is defined. */
    private attachSlotted ():void {
        for (const el of this.querySelectorAll('*')) {
            if (this.list.contains(el)) continue
            if (this.attachWhenReady(el)) return
        }
    }

    /**
     * Attach el now if it is a text field and return true. If it is an
     * undefined custom element, attach it once it upgrades, unless this
     * element has found a field or reconnected by then.
     */
    private attachWhenReady (el:Element|null):boolean {
        if (!el) return false
        if (isTextField(el)) {
            this.attach(el)
            return true
        }
        if (el.matches(':defined') || this.awaited.has(el)) return false
        this.awaited.add(el)
        const lookup = this.lookup
        whenTextField(el).then(field => {
            this.awaited.delete(el)
            if (!field || this.field) return
            if (lookup !== this.lookup || !this.isConnected) return
            this.attach(field)
        })
        return false
    }

    private onInput = ():void => {
        const f = this.field
        if (!f) return
        const pos = f.selectionStart ?? f.value.length
        const before = f.value.slice(0, pos)
        const m = TRIGGER.exec(before)

        if (!m || m[1].length < this.minChars) {
            this.close()
            return
        }

        // don't trigger inside a word like "http://foo"
        const prev = before[m.index - 1]
        if (prev && /[^\s([{]/.test(prev)) {
            this.close()
            return
        }

        this.query = m[1]
        this.range = { start:m.index, end:pos }
        this.results = search(this.emojis, this.query, this.maxResults)
        this.index = 0
        this.render()
        this.open()
    }

    private onKeydown = (ev:KeyboardEvent):void => {
        if (!this.isOpen) return
        if (ev.isComposing || ev.keyCode === 229) return
        switch (ev.key) {
            case 'ArrowDown':
                ev.preventDefault()
                this.move(1)
                break
            case 'ArrowUp':
                ev.preventDefault()
                this.move(-1)
                break
            case 'Enter':
            case 'Tab':
                if (this.results.length) {
                    ev.preventDefault()
                    this.commit()
                }
                break
            case 'Escape':
                ev.preventDefault()
                this.close()
                break
        }
    }

    private move (delta:number):void {
        const n = this.results.length
        if (!n) return
        this.index = (this.index + delta + n) % n
        this.paintSelection()
    }

    private commit ():void {
        const f = this.field
        const chosen = this.results[this.index]
        const r = this.range
        if (!f || !chosen || !r) return

        const query = this.query
        this.close()
        insertText(f, `${chosen.emoji} `, r.start, r.end)
        this.dispatchEvent(new CustomEvent<EmojiSelectDetail>('emoji-select', {
            bubbles:true,
            composed:true,
            detail:{ emoji:chosen, query },
        }))
    }

    private render ():void {
        const list = this.list
        list.replaceChildren()
        if (!this.results.length) {
            const empty = document.createElement('div')
            empty.className = 'emoji-search-empty'
            empty.textContent = `No emoji matching :${this.query}`
            list.append(empty)
            return
        }
        const q = this.query.toLowerCase()
        this.results.forEach((e, i) => {
            const row = document.createElement('div')
            row.className = 'emoji-search-item'
            row.setAttribute('role', 'option')
            row.id = `${this.uid}-opt-${i}`
            row.dataset.index = String(i)

            const glyph = document.createElement('span')
            glyph.className = 'emoji-search-glyph'
            glyph.textContent = e.emoji

            const name = document.createElement('span')
            name.className = 'emoji-search-name'
            const at = e.name.toLowerCase().indexOf(q)
            if (at >= 0) {
                name.append(
                    `:${e.name.slice(0, at)}`,
                    Object.assign(document.createElement('b'), {
                        textContent:e.name.slice(at, at + q.length),
                    }),
                    `${e.name.slice(at + q.length)}:`,
                )
            } else {
                name.textContent = `:${e.name}:`
            }

            row.append(glyph, name)
            list.append(row)
        })
        this.paintSelection()
    }

    private paintSelection ():void {
        const rows = this.list.querySelectorAll<HTMLElement>('.emoji-search-item')
        rows.forEach((row, i) => {
            row.setAttribute('aria-selected', String(i === this.index))
        })
        rows[this.index]?.scrollIntoView({ block:'nearest' })
        this.field?.setAttribute(
            'aria-activedescendant',
            `${this.uid}-opt-${this.index}`,
        )
    }

    private open ():void {
        if (!this.isOpen) this.list.showPopover()
        this.field?.setAttribute('aria-controls', this.list.id)
        this.reposition()
    }

    private reposition = ():void => {
        const f = this.field
        if (!f || !this.isOpen || !this.range) return
        const caret = caretRect(f, this.range.start)
        const box = this.list.getBoundingClientRect()
        const pos = placePopover(
            caret,
            { width:box.width, height:box.height },
            {
                width:document.documentElement.clientWidth,
                height:document.documentElement.clientHeight,
            },
            4,
        )
        this.list.style.left = `${Math.round(pos.left)}px`
        this.list.style.top = `${Math.round(pos.top)}px`
    }
}

EmojiInput.define()

declare global {
    interface HTMLElementTagNameMap {
        'emoji-input':EmojiInput;
    }
    interface HTMLElementEventMap {
        'emoji-select':CustomEvent<EmojiSelectDetail>;
    }
}

/**
 * The caret box in viewport coordinates. A textarea or input is
 * measured with a mirror div at pos; any other text field from the
 * document selection.
 */
function caretRect (field:TextField, pos:number):AnchorRect {
    if (
        field instanceof HTMLTextAreaElement ||
        field instanceof HTMLInputElement
    ) {
        return mirrorCaretRect(field, pos)
    }
    return selectionCaretRect(field)
}

/**
 * The box of the document selection's caret inside field. Where the
 * collapsed range has no box (an empty line), or the selection is not
 * inside field, the field's own box.
 */
function selectionCaretRect (field:HTMLElement):AnchorRect {
    const sel = field.ownerDocument.getSelection()
    if (sel?.rangeCount) {
        const range = sel.getRangeAt(0)
        if (field.contains(range.endContainer)) {
            const caret = range.cloneRange()
            caret.collapse(false)
            const r = caret.getBoundingClientRect()
            if (r.height > 0) {
                return { top:r.top, left:r.left, height:r.height }
            }
        }
    }
    const box = field.getBoundingClientRect()
    return { top:box.top, left:box.left, height:box.height }
}

function mirrorCaretRect (
    field:HTMLTextAreaElement|HTMLInputElement,
    pos:number,
):AnchorRect {
    const isTextarea = field instanceof HTMLTextAreaElement
    const cs = getComputedStyle(field)
    const mirror = document.createElement('div')
    const s = mirror.style

    for (const p of MIRROR_PROPS) {
        s[p] = cs[p]
    }
    s.position = 'absolute'
    s.visibility = 'hidden'
    s.top = '0'
    s.left = '-9999px'
    s.overflow = 'hidden'
    s.whiteSpace = isTextarea ? 'pre-wrap' : 'pre'
    if (isTextarea) s.wordWrap = 'break-word'

    const before = field.value.slice(0, pos)
    mirror.textContent = isTextarea ? before : before.replace(/\s/g, '\u00a0')

    const marker = document.createElement('span')
    marker.textContent = field.value.slice(pos) || '.'
    mirror.appendChild(marker)
    document.body.appendChild(mirror)

    const rect = field.getBoundingClientRect()
    const borderTop = parseFloat(cs.borderTopWidth) || 0
    const borderLeft = parseFloat(cs.borderLeftWidth) || 0
    const lineHeight = parseFloat(cs.lineHeight) || marker.offsetHeight

    const out = {
        top:rect.top + borderTop + marker.offsetTop - field.scrollTop,
        left:rect.left + borderLeft + marker.offsetLeft - field.scrollLeft,
        height:lineHeight,
    }
    mirror.remove()
    return out
}
