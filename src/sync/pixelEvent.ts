import type { PixelEvent } from '../types/pixel'

/** The events a visitor's browser may report. Anything else is refused. */
export const PIXEL_EVENT_NAMES: readonly string[] = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Lead', 'CompleteRegistration']

const EVENT_ID = /^[A-Za-z0-9._:-]{6,120}$/
const FBP = /^fb\.\d\.\d{10,16}\.\d{1,25}$/
const FBC = /^fb\.\d\.\d{10,16}\.[A-Za-z0-9_.-]{1,500}$/
const CURRENCY = /^[A-Z]{3}$/
const MAX_URL = 2000
const MAX_VALUE = 1e12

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
    return event
}
