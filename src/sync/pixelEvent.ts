import type { PixelContact, PixelEvent } from '../types/pixel'

/** The events a visitor's browser may report. Anything else is refused. */
export const PIXEL_EVENT_NAMES: readonly string[] = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Lead', 'CompleteRegistration']

const EVENT_ID = /^[A-Za-z0-9._:-]{6,120}$/
const FBP = /^fb\.\d\.\d{10,16}\.\d{1,25}$/
const FBC = /^fb\.\d\.\d{10,16}\.[A-Za-z0-9_.-]{1,500}$/
const CURRENCY = /^[A-Z]{3}$/
const MAX_URL = 2000
const MAX_VALUE = 1e12
/** A catalogue item's ID as a shop sends it: a number, or a SKU of printable characters. */
const CONTENT_ID = /^[^\u0000-\u001f\u007f]{1,100}$/
/** More than a page or a cart holds; the rest are left out. */
const MAX_CONTENT_IDS = 50

const matching = (value: unknown, pattern: RegExp): string | undefined => (typeof value === 'string' && pattern.test(value) ? value : undefined)

/** The page's address without query or fragment, or null when it is not a page of `origin`. */
function pageAddress(value: unknown, origin: string): string | null {
    if (typeof value !== 'string' || value.length > MAX_URL) return null
    try {
        const url = new URL(value)
        return url.origin === origin ? `${url.origin}${url.pathname}` : null
    } catch {
        return null
    }
}

/** The product IDs an event names, each once; none when it names none that can be read. */
function readContentIds(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined
    const ids = new Set<string>()
    for (const entry of value) {
        const id = typeof entry === 'number' && Number.isSafeInteger(entry) ? String(entry) : typeof entry === 'string' ? entry.trim() : ''
        if (CONTENT_ID.test(id)) ids.add(id)
        if (ids.size === MAX_CONTENT_IDS) break
    }
    return ids.size ? [...ids] : undefined
}

/** What an ID may be to be Meta's `external_id`: the page's own ID for the visitor, or the signed-in customer's. */
const EXTERNAL_ID = /^[A-Za-z0-9._:-]{1,80}$/
const EMAIL_FORM = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MAX_NAME = 100

/** What a form gave about the person, checked: a usable email, a phone number of 7 to 15 digits, and names. Anything else is left out. */
function readContact(value: unknown): PixelContact | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
    const given = value as Record<string, unknown>
    const out: PixelContact = {}
    const email = typeof given.email === 'string' ? given.email.trim().toLowerCase() : ''
    if (email.length <= 254 && EMAIL_FORM.test(email)) out.email = email
    const phone = typeof given.phone === 'string' ? given.phone.trim() : ''
    const digits = phone.replace(/\D/g, '').length
    if (phone.length <= 30 && digits >= 7 && digits <= 15) out.phone = phone
    for (const [key, field] of [['firstName', 'firstName'], ['lastName', 'lastName']] as const) {
        const name = typeof given[key] === 'string' ? (given[key] as string).trim().slice(0, MAX_NAME) : ''
        if (name) out[field] = name
    }
    return Object.keys(out).length ? out : undefined
}

/** What a page of `origin` sent, checked; null when it is not an event. A wrong optional value is left out, not passed on. */
export function readPixelEvent(text: string, origin: string): PixelEvent | null {
    let body: unknown
    try {
        body = JSON.parse(text)
    } catch {
        return null
    }
    if (!body || typeof body !== 'object') return null
    const given = body as Record<string, unknown>
    const eventName = typeof given.eventName === 'string' && PIXEL_EVENT_NAMES.includes(given.eventName) ? given.eventName : null
    const eventId = matching(given.eventId, EVENT_ID)
    const url = pageAddress(given.url, origin)
    if (!eventName || !eventId || !url) return null

    const event: PixelEvent = { eventName, eventId, url }
    const fbp = matching(given.fbp, FBP)
    const fbc = matching(given.fbc, FBC)
    if (fbp) event.fbp = fbp
    if (fbc) event.fbc = fbc
    // Meta reads a value only with its currency.
    const currency = matching(given.currency, CURRENCY)
    if (currency && typeof given.value === 'number' && Number.isFinite(given.value) && given.value >= 0 && given.value <= MAX_VALUE) {
        event.value = given.value
        event.currency = currency
    }
    const contentIds = readContentIds(given.contentIds)
    if (contentIds) event.contentIds = contentIds
    // Who it is about: what a form gave, or what is known of the customer who is signed in; and the ID the page knows them by (a visitor has one too).
    const contact = readContact(given.contact)
    if (contact) event.contact = contact
    const externalId = matching(given.externalId, EXTERNAL_ID)
    if (externalId) event.externalId = externalId
    return event
}
