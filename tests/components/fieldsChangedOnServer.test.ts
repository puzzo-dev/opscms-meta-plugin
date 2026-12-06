import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { FormState } from 'payload'

import { fieldsChangedOnServer } from '../../src/components/fieldsChangedOnServer.js'

/**
 * A step of the Meta panel (Facebook login, Page, catalog, Pixel, WhatsApp number) saves on the server. The open form is then given what was saved, as a reload
 * would give it: the fields the server changed, as saved and not as changes still to be saved, and never over what the person is typing.
 */

const field = (value: unknown, initialValue: unknown = value) => ({ value, initialValue, valid: true }) as FormState[string]

describe('the fields a step changed on the server', () => {
    it('are the ones whose saved value is not the one the form started with, each saved as its value and starting value', () => {
        const form: FormState = {
            catalogEnabled: field(false),
            catalogId: field(undefined),
            catalogSourceCollection: field(''),
            label: field('AvrilBeetailsMeta'),
            pixelEnabled: field(false),
        }
        const changed = fieldsChangedOnServer(form, {
            id: 5,
            catalogEnabled: true,
            catalogId: '2329669374466142',
            catalogSourceCollection: 'catalogue-items',
            label: 'AvrilBeetailsMeta',
            pixelEnabled: false,
            updatedAt: '2026-12-06T01:25:00.000Z',
        })
        assert.deepEqual(Object.keys(changed).sort(), ['catalogEnabled', 'catalogId', 'catalogSourceCollection'])
        assert.equal(changed.catalogEnabled.value, true)
        assert.equal(changed.catalogEnabled.initialValue, true, 'saved, so it is not a change of the person\'s')
        assert.equal(changed.catalogId.value, '2329669374466142')
        assert.equal(changed.catalogId.valid, true, 'the rest of the field\'s state is kept')
    })

    it('leaves a field the person has changed in the form as they have it', () => {
        const form: FormState = { catalogItemUrlTemplate: field('https://avrilbeetails.com/adun/{category.slug}', '') }
        assert.deepEqual(fieldsChangedOnServer(form, { id: 5, catalogItemUrlTemplate: null }), {})
    })

    it('takes nothing set, in the form or on the server, as the same (empty text, null, left out)', () => {
        const form: FormState = { instagramUsername: field(''), whatsappPhoneNumberId: field(undefined), facebookPageName: field(null) }
        assert.deepEqual(fieldsChangedOnServer(form, { id: 5, instagramUsername: null, whatsappPhoneNumberId: '', facebookPageName: undefined }), {})
    })

    it('clears what the server cleared (Disconnect)', () => {
        const form: FormState = { pixelId: field('1956079995371430'), pixelEnabled: field(true) }
        const changed = fieldsChangedOnServer(form, { id: 5, pixelId: null, pixelEnabled: false })
        assert.equal(changed.pixelId.value, null)
        assert.equal(changed.pixelEnabled.value, false)
    })

    it('reads only plain values, and only fields the form has', () => {
        const form: FormState = { site: field(3), organization: field(2) }
        assert.deepEqual(fieldsChangedOnServer(form, { id: 5, site: { id: 4 }, organization: [2], oauthUserAccessToken: 'enc:abc' }), {})
    })
})
