import '../support/installAtLoad'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { metaConversionEventHandler } from '../../src/actions/metaActions.js'
import { contactFromContext, hashContact, isFilledIn } from '../../src/sync/leadContact.js'
import { shopOffers } from '../support/shopStub'

/**
 * A Lead sent from the server with no one to match it to showed "0.0/10" in Events Manager. These tests hold the rule that fixes it: whatever a "Trigger Meta Conversion
 * Event" step leaves out is read from the workflow (here, the booking form's submission as the workflow engine hands it over), and only SHA-256 hashes of it reach Meta.
 */

const sha = (value: string): string => createHash('sha256').update(value).digest('hex')

// The booking form of a shop, as a workflow receives it: the answers are under `doc.values`, with the older and newer spellings of their names.
const bookingSubmission = {
    siteSlug: 'avril-beetails',
    doc: {
        id: 41,
        values: { firstName: 'Taofeek', first_name: 'Taofeek', lastName: 'Ismail', last_name: 'Ismail', whatsapp: '+919569294214', phone: '+919569294214', email: ' OGPuzzo@Gmail.com ' },
    },
}

describe('reading a person from what a workflow was started with', () => {
    it('finds the email, number and names in a form submission\'s answers', () => {
        const contact = contactFromContext(bookingSubmission)
        assert.deepEqual(contact, { email: 'OGPuzzo@Gmail.com', phone: '+919569294214', firstName: 'Taofeek', lastName: 'Ismail', externalId: '41' })
    })

    it('finds them on the record itself, and on the customer of an order', () => {
        assert.equal(contactFromContext({ doc: { email: 'a@b.test', phone: '0803 123 4567' } }).email, 'a@b.test')
        const order = contactFromContext({ doc: { id: 9, customer: { email: 'c@d.test', phone: '08031234567', first_name: 'Ada' } } })
        assert.deepEqual([order.email, order.phone, order.firstName, order.externalId], ['c@d.test', '08031234567', 'Ada', '9'])
    })

    it('splits one full name into a first and a last name', () => {
        const contact = contactFromContext({ doc: { values: { name: 'Ada Obi Eze' } } })
        assert.deepEqual([contact.firstName, contact.lastName], ['Ada', 'Obi Eze'])
    })

    it('finds nothing in a workflow that holds no person', () => {
        assert.deepEqual(contactFromContext({ siteSlug: 'x' }), { email: undefined, phone: undefined, firstName: undefined, lastName: undefined, externalId: undefined })
    })

    it('does not take a step\'s unfilled {{name}} for a value', () => {
        assert.equal(isFilledIn('{{doc.email}}'), false)
        assert.equal(isFilledIn(undefined), false)
        assert.equal(isFilledIn('a@b.test'), true)
    })
})

describe('what Meta is given', () => {
    it('hashes the email lowercased and trimmed, the number as digits with a country code, and the names as lowercase letters', () => {
        const hashed = hashContact({ email: ' OGPuzzo@Gmail.com ', phone: '0803 123 4567', firstName: 'Ada-Marie', lastName: 'O\'Brien', externalId: '41' }, '234')
        assert.equal(hashed.emailHash, sha('ogpuzzo@gmail.com'))
        assert.equal(hashed.phoneHash, sha('2348031234567'))
        assert.equal(hashed.firstNameHash, sha('adamarie'))
        assert.equal(hashed.lastNameHash, sha('obrien'))
        assert.equal(hashed.externalIdHash, sha('41'))
    })

    it('keeps a number that already has its country code', () => {
        assert.equal(hashContact({ phone: '+919569294214' }).phoneHash, sha('919569294214'))
    })

    it('leaves out what cannot be used, instead of hashing rubbish', () => {
        assert.deepEqual(hashContact({ email: '{{doc.email}}', phone: '12', firstName: '--', lastName: '' }), {})
    })
})

describe('the workflow step', () => {
    const originalFetch = globalThis.fetch
    let sent: Array<Record<string, unknown>>
    beforeEach(() => {
        sent = []
        globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
            sent.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
            return { ok: true, status: 200, json: async () => ({ events_received: 1 }) }
        }) as never
    })
    afterEach(() => {
        globalThis.fetch = originalFetch
    })

    // A payload whose Meta connection of the site has a Pixel and a token.
    const payload = {
        logger: { info() {}, warn() {}, error() {} },
        find: async () => ({ docs: [{ pixelEnabled: true, pixelId: '1956079995371430', accessToken: 'EAAG-test', authMethod: 'manual', isActive: true }] }),
    }

    const userDataOf = (): Record<string, unknown> => ((sent[0]!.data as Array<Record<string, unknown>>)[0]!.user_data ?? {}) as Record<string, unknown>

    it('sends a Lead with the person of the form even though the step names no email or number', async () => {
        const result = await metaConversionEventHandler({ payload, workflowContext: bookingSubmission, step: { event_name: 'Lead' } })
        if (!result.success) return assert.fail(String(result.error)) // the connection of the stub is not what this test is about
        const user = userDataOf()
        assert.deepEqual(user.em, [sha('ogpuzzo@gmail.com')])
        assert.deepEqual(user.ph, [sha('919569294214')])
        assert.deepEqual(user.fn, [sha('taofeek')])
        assert.deepEqual(user.ln, [sha('ismail')])
        assert.deepEqual(user.external_id, [sha('41')])
        assert.equal((sent[0]!.data as Array<Record<string, unknown>>)[0]!.event_id, 'lead.41')
        assert.equal(JSON.stringify(sent).includes('ogpuzzo'), false, 'nothing is sent in the clear')
    })

    it('sends a value in the order\'s currency, else the shop\'s, without the step being told', async () => {
        shopOffers({ 'commerce.shopCurrency': async (_payload, siteId) => (siteId === 7 ? 'GHS' : 'NGN') })
        const send = async (context: Record<string, unknown>, step: Record<string, unknown> = {}): Promise<unknown> => {
            sent = []
            await metaConversionEventHandler({ payload, workflowContext: { siteSlug: 'avril-beetails', workflowSiteId: 7, ...context }, step: { event_name: 'Purchase', value: '40', ...step } })
            return ((sent[0]!.data as Array<{ custom_data?: { currency?: unknown } }>)[0]!.custom_data ?? {}).currency
        }
        assert.equal(await send({ doc: { id: 1, currency: 'USD' } }), 'USD', 'the order keeps the currency it was sold in')
        assert.equal(await send({ doc: { id: 1 }, currency: 'KES' }), 'KES', 'a payment says its own')
        assert.equal(await send({ doc: { id: 1 } }), 'GHS', 'else the shop\'s')
        assert.equal(await send({ doc: { id: 1 } }, { currency: '{{doc.nothing}}' }), 'GHS', 'an unfilled {{name}} is not a currency')
        assert.equal(await send({ doc: { id: 1, currency: 'USD' } }, { currency: 'eur' }), 'EUR', 'what the step names comes first')
        shopOffers({})
        assert.equal(await send({ doc: { id: 1 } }), undefined, 'no shop installed: no currency is guessed')
        assert.equal(((sent[0]!.data as Array<{ custom_data?: Record<string, unknown> }>)[0]!.custom_data ?? {}).value, undefined, 'and the event goes without a value, which Meta would refuse alone')
    })

    it('uses what the step names when the workflow has it, and the form when it names something the workflow does not have', async () => {
        await metaConversionEventHandler({ payload, workflowContext: { ...bookingSubmission, other: 'x@y.test' }, step: { event_name: 'Lead', email: '{{other}}', phone: '{{doc.nothing}}' } })
        const user = userDataOf()
        assert.deepEqual(user.em, [sha('x@y.test')])
        assert.deepEqual(user.ph, [sha('919569294214')], 'an unfilled {{name}} is not hashed as if it were a number')
    })
})
