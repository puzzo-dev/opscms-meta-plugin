import type { FormState } from 'payload'

/** A value as the form and the server are compared: nothing set is '' (the form keeps an empty text as '', the server keeps null or leaves it out). */
const comparable = (value: unknown): unknown => (value === null || value === undefined ? '' : value)
/** The values a step of this plugin writes: text, numbers and switches. A relationship or a list is never one of them. */
const isPlain = (value: unknown): boolean => value === null || ['string', 'number', 'boolean'].includes(typeof value)

/**
 * The form's fields whose saved value is not the one the form started with, so something on the server (a step of the Meta panel: the Facebook login, the Page,
 * catalog, Pixel or WhatsApp number, Threads, the Business Extension) changed them since the page was opened. Each comes back with the saved value as both its value
 * and its starting value: it is saved, so it is not a change of the person's still to be saved. A field the person has changed in the form is left as they have it.
 */
export function fieldsChangedOnServer(current: FormState, saved: Record<string, unknown>): FormState {
    const changed: FormState = {}
    for (const [path, value] of Object.entries(saved)) {
        const field = current[path]
        if (!field || !isPlain(value)) continue
        if (comparable(field.value) !== comparable(field.initialValue)) continue
        if (comparable(value) === comparable(field.initialValue)) continue
        changed[path] = { ...field, value, initialValue: value }
    }
    return changed
}
