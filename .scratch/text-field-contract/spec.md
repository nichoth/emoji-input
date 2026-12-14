# Any text field with the textarea selection API

**Status:** ready-for-agent

**Blocked by:** None (the end-to-end result with a markdown area needs
`@substrate-system/markdown-area`'s long-form-editing spec)

## Problem Statement

`<emoji-input>` and `<emoji-picker>` only work with a `<textarea>` or
an `<input>`. A blogging app (rebase.blog) is replacing the textarea
its writers type into with `<markdown-area>`, a custom element that is
a textbox (a contenteditable host) with the textarea's value and
selection API. With that field:

- `<emoji-input>` does not find a wrapped markdown area. It only looks
  for `textarea` and `input` descendants. Given one with `for=`, it
  attaches by cast, without checking the element can be edited.
- `<emoji-picker for=...>` refuses the field outright. It accepts only
  an `HTMLTextAreaElement` or `HTMLInputElement`, so choosing an emoji
  inserts nothing.
- The suggestion list is placed with a mirror `<div>` that copies a
  textarea's styles. That measurement means nothing for a
  contenteditable field, so the list opens in the wrong place.
- A committed suggestion is inserted with `setRangeText()` plus a
  synthetic `input` event. That edit cannot be undone, in a textarea
  or in a markdown area. A markdown area happens to treat the
  synthetic event as typing, which is an accident, not a contract.
- Enter and Tab are handled in the bubble phase. A field with its own
  Enter behavior, such as a markdown area continuing a list, can act
  on the same keypress, so committing a suggestion inside a list item
  also starts a new item.

## Solution

Both elements work with any text field: an element with a string
`value`, numeric `selectionStart` and `selectionEnd`,
`setSelectionRange()` and `setRangeText()`. A textarea, an input and a
markdown area all qualify.

- `<emoji-input>` finds a wrapped text field, or the one named by
  `for`, including a custom element that upgrades after
  `<emoji-input>` connects.
- `<emoji-picker for=...>` inserts into any text field.
- Inserting goes through `document.execCommand('insertText')`, so the
  browser (or the field) records it as an undo step. Where that is
  refused, the current `setRangeText()` path is the fallback.
- The suggestion list is placed from the field's caret, measured from
  the document selection for fields that are not a textarea or input.
- While the list is open, its keys are handled in the capture phase
  with `preventDefault()`, so the field's own handling of the same key
  stands aside.

## User Stories

1. As a writer, I want `:smi` in my post field to offer emoji
   suggestions whether the field is a textarea or a markdown area, so
   that autocomplete works in the new field.
2. As a writer, I want the suggestion list to open under my caret, so
   that it does not cover what I am typing.
3. As a writer, I want Enter in an open suggestion list to insert the
   emoji and nothing else, even inside a list item, so that choosing an
   emoji does not add a stray line.
4. As a writer, I want one Ctrl/Cmd+Z to replace an inserted emoji
   with the `:smi` I typed, so that a wrong pick is easy to take back.
5. As a writer, I want an emoji chosen from the picker to land at my
   caret in the field and be undoable, so that the picker and
   autocomplete behave alike.
6. As a page author, I want to wrap or point at a markdown area the
   same way I do a textarea, so that swapping the field needs no
   emoji-specific changes.
7. As a page author, I want a field that is defined after the emoji
   script loads to still be attached, so that script load order does
   not matter.
8. As a page author, I want exactly one `input` event per inserted
   emoji, so that my framework binding updates once.

## Implementation Decisions

- **Text field contract.** A structural `TextField` type replaces the
  `HTMLTextAreaElement|HTMLInputElement` unions in both elements, and
  is exported. One `isTextField(el)` guard checks the members at
  runtime (a string `value`, numeric `selectionStart` and
  `selectionEnd`, and `setSelectionRange` and `setRangeText`
  functions). Nothing names `markdown-area`. A textarea and an input
  pass as before.
- **Finding the field.** The slotted lookup takes the first descendant
  that passes the guard. A descendant that is an undefined custom
  element is awaited with `customElements.whenDefined()` and checked
  again once it upgrades. The `for` lookup, in both elements, goes
  through the same guard and the same wait. A field that never passes
  is never attached.
- **Inserting.** One shared insert routine serves autocomplete commit
  and picker selection: focus the field without scrolling, set its
  selection to the range being replaced, then call
  `execCommand('insertText', false, text)`. That fires the field's own
  trusted `input` event, so no synthetic event is sent on this path.
  If `execCommand` returns false, or the field's value afterwards is
  not the expected result, it falls back to today's `setRangeText()`
  plus a synthetic `input` event. Either way the page sees exactly one
  `input` and the caret ends after the insert. `emoji-select` fires
  after the insert, as today.
- **Caret position.** A textarea or input keeps the mirror `<div>`
  measurement. Any other text field is measured from the document
  selection's collapsed range at the caret. Where that range has no
  box (an empty line), the measurement falls back to the field's own
  box. Flipping above the caret when there is no room below is
  unchanged.
- **Keys.** The autocomplete keydown listener is registered on the
  field in the capture phase. While the list is open, Arrow Up and
  Down, Enter and Tab (with results) and Escape call
  `preventDefault()`. It does not stop propagation, so the page's own
  listeners still see the key. A markdown area stands aside for a
  prevented keydown (its long-form-editing spec); a textarea's default
  newline is already stopped by `preventDefault()`.
- **ARIA.** The combobox attributes set on the field
  (`aria-controls`, `aria-expanded`, `aria-autocomplete`,
  `aria-activedescendant`) need no change. A markdown area's host is
  its textbox, so they land on the right element.
- **Docs.** The README's opening list and the attach and `for`
  sections say "a text field (textarea, input, or any element with the
  textarea selection API)" and describe the undoable insert.

## Testing Decisions

- A good test drives the elements through their public behavior:
  type into a field, dispatch keys, click a picker cell, and assert on
  the field's `value`, its selection, the number of `input` events,
  the `emoji-select` detail, and whether the list is open. Tests query
  public roles, per the working notes, not class names or private
  fields.
- **Browser suite** (`test/index.ts`, tapout): add a minimal text
  field fixture defined in the test bundle -- a contenteditable custom
  element whose `value` is its text content and which implements the
  selection API. It stands in for a markdown area without making the
  markdown area a dependency, and keeps the contract under test rather
  than one consumer's quirks. Cases:
  - autocomplete opens, commits on Enter, and replaces the `:query`
    range in the fixture and in a textarea;
  - one `input` event per commit and per picker selection;
  - after a commit in a textarea, `execCommand('undo')` restores the
    typed query;
  - the fixture defined after `<emoji-input>` connects is still
    attached;
  - `<emoji-picker for=...>` inserts at the fixture's caret;
  - a bubble-phase Enter listener on the field sees
    `defaultPrevented` while the list is open;
  - the list's position falls inside the fixture's box near the caret.
  Prior art: "selection with for field focuses that field", "emoji-picker
  emits emoji-select and closes after selection", and the placement
  tests.
- **Smoke test** (`test/smoke.mjs`): extended only if the
  `TextField` type or guard gets a new subpath export.
- The end-to-end check with a real markdown area happens in the
  blogging app and the markdown area's demo. It is not part of this
  suite.

## Out of Scope

- Changes to `<markdown-area>` itself (its own spec covers
  `execCommand` edits and prevented keydowns).
- Shadow DOM fields, and fields inside another shadow root than the
  element's own root.
- Rich-text contenteditable fields without the selection API.
- Changes in the blogging app, which loads this package as vendored
  prebuilt files and picks up a new version by upgrading the
  dependency.

## Further Notes

- The `execCommand` insert also makes a committed emoji undoable in a
  plain textarea. Today it is not.
- Ship this as a new version (0.0.8 is current). The blogging app
  vendors the prebuilt `index.min.js` and stylesheet, keyed by the
  installed version.
