import { createHash } from 'node:crypto'

import { toE164Digits } from '../channels/phone'

/**
 * Who a server-side Conversions API event is about, read from what a workflow was started with (a form submission, an order, a customer).
 *
 * Meta matches an event to a person by what it is told about them: with nothing but the event's name it has nobody to match, and the event shows "0.0/10" in Events Manager
 * and cannot be used for ads. A "Trigger Meta Conversion Event" step may name an email and a phone, but a step saved with them blank, or with a name for them the workflow
 * does not have (`{{doc.email}}` on a form whose answers are under `doc.values`), sent no one at all. So whatever the step leaves out is read from the workflow here.
 *
 * Meta takes the values hashed (SHA-256 of the value in a fixed form), never in the clear; nothing in this file leaves the server except those hashes.
 */

type Doc = Record<string, unknown>

export interface LeadContact {
    email?: string
    phone?: string
    firstName?: string
    lastName?: string
    /** The record the event is about (a form submission's or an order's ID): Meta's `external_id`, and the stem of the event's own ID. */
    externalId?: string
}

export interface HashedLeadContact {
    emailHash?: string
    phoneHash?: string
    firstNameHash?: string
    lastNameHash?: string
    externalIdHash?: string
}

const isDoc = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | undefined => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() || undefined : undefined)

/** A value a step wrote as `{{...}}` that the workflow could not fill in is not a value. */
export const isFilledIn = (value: string | undefined): value is string => Boolean(value) && !(value as string).includes('{{')

/** The first of these names that holds text, in each place a workflow keeps what a person gave (a form's answers, the record itself, the customer on it). */
function firstOf(places: unknown[], names: readonly string[]): string | undefined {
    for (const place of places) {
        if (!isDoc(place)) continue
        for (const name of names) {
            const found = text(place[name])
            if (found) return found
        }
    }
    return undefined
}

const EMAIL_NAMES = ['email', 'email_address', 'emailAddress'] as const
const PHONE_NAMES = ['phone', 'phone_number', 'phoneNumber', 'whatsapp', 'whatsapp_number', 'whatsappNumber', 'mobile'] as const
const FIRST_NAMES = ['first_name', 'firstName'] as const
const LAST_NAMES = ['last_name', 'lastName'] as const
const FULL_NAMES = ['name', 'full_name', 'fullName'] as const

/** What the workflow knows of the person: the record's answers, the record, the run's own values, and the customer. */
export function contactFromContext(ctx: Doc): LeadContact {
    const doc = isDoc(ctx.doc) ? ctx.doc : undefined
    const places: unknown[] = [doc?.values, doc, ctx, ctx.customer, doc?.customer]

    const email = firstOf(places, EMAIL_NAMES)
    const phone = firstOf(places, PHONE_NAMES)
    let firstName = firstOf(places, FIRST_NAMES)
    let lastName = firstOf(places, LAST_NAMES)
    if (!firstName) {
        const full = firstOf(places, FULL_NAMES)
        if (full) {
            const space = full.indexOf(' ')
            firstName = space === -1 ? full : full.slice(0, space)
            lastName ??= space === -1 ? undefined : full.slice(space + 1).trim() || undefined
        }
    }
    const externalId = text(doc?.id) ?? text(ctx.itemReference)
    return { email, phone, firstName, lastName, externalId }
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex')

/** Meta's form for a name: lowercase, letters and digits only. */
const nameForm = (value: string): string => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/**
 * The hashes Meta takes. An email is trimmed and lowercased; a phone number is digits with its country code (a number typed the way people write it, "0803...", takes
 * `defaultCountryCode`); a name is lowercase letters. A value that is not usable is left out, not hashed: a hash of rubbish matches no one and still counts as sent.
 */
export function hashContact(contact: LeadContact, defaultCountryCode = '234'): HashedLeadContact {
    const out: HashedLeadContact = {}
    const email = contact.email?.trim().toLowerCase()
    if (email && /^[^@\s{}]+@[^@\s{}]+\.[^@\s{}]+$/.test(email)) out.emailHash = sha256(email)
    const phone = contact.phone ? toE164Digits(contact.phone, defaultCountryCode) : ''
    if (phone.length >= 8 && phone.length <= 15) out.phoneHash = sha256(phone)
    const first = contact.firstName ? nameForm(contact.firstName) : ''
    if (first) out.firstNameHash = sha256(first)
    const last = contact.lastName ? nameForm(contact.lastName) : ''
    if (last) out.lastNameHash = sha256(last)
    const externalId = contact.externalId?.trim()
    if (externalId) out.externalIdHash = sha256(externalId)
    return out
}
