import { test } from '@substrate-system/tapzero'
import { isTextField } from '../src/text-field.js'
import { defineFixtureField } from './fixture-field.js'

defineFixtureField('fixture-field')

test('isTextField: a textarea passes', t => {
    const el = document.createElement('textarea')
    t.equal(isTextField(el), true, 'textarea is a text field')
})

test('isTextField: a text input passes', t => {
    const el = document.createElement('input')
    el.type = 'text'
    t.equal(isTextField(el), true, 'text input is a text field')
})

test('isTextField: an element with the selection API passes', t => {
    const el = document.createElement('fixture-field')
    t.equal(isTextField(el), true, 'fixture field is a text field')
})

test('isTextField: a plain element fails', t => {
    const el = document.createElement('div')
    t.equal(isTextField(el), false, 'div is not a text field')
})

test('isTextField: an input without a selection fails', t => {
    const el = document.createElement('input')
    el.type = 'email'
    t.equal(
        isTextField(el),
        false,
        'email input has a null selectionStart'
    )
})

test('isTextField: null and undefined fail', t => {
    t.equal(isTextField(null), false, 'null is not a text field')
    t.equal(isTextField(undefined), false, 'undefined is not a text field')
})

test('isTextField: a missing selection method fails', t => {
    const el = document.createElement('div') as unknown as Record<
        string,
        unknown
    >
    el.value = 'hi'
    el.selectionStart = 0
    el.selectionEnd = 0
    el.setSelectionRange = () => {}
    t.equal(
        isTextField(el as unknown as Element),
        false,
        'no setRangeText'
    )
    el.setRangeText = () => {}
    t.equal(
        isTextField(el as unknown as Element),
        true,
        'passes once every member is present'
    )
})

test('isTextField: a non-string value fails', t => {
    const el = document.createElement('textarea') as unknown as Record<
        string,
        unknown
    >
    Object.defineProperty(el, 'value', { value:42 })
    t.equal(
        isTextField(el as unknown as Element),
        false,
        'numeric value'
    )
})
