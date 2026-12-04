import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { describe, it } from 'node:test'

import {
    FBE_SCOPES, appSecretProof, configIdFromFbeState, fbeDialogUrl, fbeExternalBusinessId, fbeExtras, fbeManageUrl,
    fbeStateValue, readFbeInstall,
} from '../../src/fbe/setup.js'

/**
 * Meta Business Extension ("Set up with Meta"). Meta's window does the Pixel and the terms; these helpers only build the
 * address that opens it and read what Meta answers. What matters: the window is asked for a Pixel with the Conversions API
 * for the right business, one site never shares Meta's installation with another site or another server, and Meta's answer
 * is read in both shapes its pages show.
 */

describe('fbeExternalBusinessId', () => {
    it('is one per site per platform address', () => {
        assert.equal(fbeExternalBusinessId('https://cms.example.com', 12), 'opscms-cms-example-com-site-12')
        assert.notEqual(fbeExternalBusinessId('http://localhost:3000', 12), fbeExternalBusinessId('https://cms.example.com', 12))
        assert.notEqual(fbeExternalBusinessId('https://cms.example.com', 12), fbeExternalBusinessId('https://cms.example.com', 13))
    })

    it('still gives an ID when the address cannot be read', () => {
        assert.equal(fbeExternalBusinessId('not a url', 'abc'), 'opscms-opscms-site-abc')
    })
})

describe('Business Extension state', () => {
    it('tells a Business Extension round trip from the Facebook login', () => {
        assert.equal(configIdFromFbeState(fbeStateValue(42)), '42')
        assert.equal(configIdFromFbeState('42'), null)
        assert.equal(configIdFromFbeState('fbe-'), null)
    })

    it('has no colon, which the signed state uses as its separator', () => {
        assert.equal(fbeStateValue(7).includes(':'), false)
    })
})

describe('fbeExtras / fbeDialogUrl', () => {
    const input = {
        graphVersion: 'v21.0',
        appId: '1234567890123456',
        redirectUri: 'https://cms.example.com/api/meta-oauth/callback',
        state: 'signed',
        popup: true,
        externalBusinessId: 'opscms-cms-example-com-site-12',
        businessName: 'Acme Storefront',
        timezone: 'Africa/Lagos',
        currency: 'NGN',
    }

    it('asks for a Pixel with the Conversions API for this business', () => {
        const extras = fbeExtras(input) as { setup: Record<string, string>; business_config: { business: { name: string } }; repeat: boolean }
        assert.deepEqual(extras.setup, {
            external_business_id: 'opscms-cms-example-com-site-12',
            timezone: 'Africa/Lagos',
            currency: 'NGN',
            business_vertical: 'ECOMMERCE',
            channel: 'CONVERSIONS_API',
        })
        assert.equal(extras.business_config.business.name, 'Acme Storefront')
        assert.equal(extras.repeat, false)
    })

    it('offers the Pixel and business the site already has', () => {
        const extras = fbeExtras({ ...input, pixelId: '111', businessManagerId: '222' }) as { setup: Record<string, string> }
        assert.equal(extras.setup.pixel_id, '111')
        assert.equal(extras.setup.business_manager_id, '222')
    })

    it('opens Meta\'s OAuth dialog with a code and the Business Extension scope', () => {
        const url = new URL(fbeDialogUrl(input))
        assert.equal(url.origin + url.pathname, 'https://www.facebook.com/v21.0/dialog/oauth')
        assert.equal(url.searchParams.get('client_id'), input.appId)
        assert.equal(url.searchParams.get('redirect_uri'), input.redirectUri)
        assert.equal(url.searchParams.get('response_type'), 'code')
        assert.equal(url.searchParams.get('display'), 'popup')
        assert.equal(url.searchParams.get('scope'), FBE_SCOPES)
        assert.ok(FBE_SCOPES.split(',').includes('manage_business_extension'))
        const extras = JSON.parse(url.searchParams.get('extras') ?? '{}') as { setup?: { channel?: string } }
        assert.equal(extras.setup?.channel, 'CONVERSIONS_API')
    })

    it('uses a full page without a popup', () => {
        assert.equal(new URL(fbeDialogUrl({ ...input, popup: false })).searchParams.get('display'), 'page')
    })
})

describe('fbeManageUrl', () => {
    it('opens Meta\'s page for this app and business', () => {
        const url = new URL(fbeManageUrl('123', 'opscms-x-site-1'))
        assert.equal(url.origin + url.pathname, 'https://www.facebook.com/facebook_business_extension')
        assert.equal(url.searchParams.get('app_id'), '123')
        assert.equal(url.searchParams.get('external_business_id'), 'opscms-x-site-1')
    })
})

describe('appSecretProof', () => {
    it('is the token signed with the app secret (SHA-256 HMAC, hex)', () => {
        assert.equal(appSecretProof('token', 'secret'), createHmac('sha256', 'secret').update('token').digest('hex'))
    })
})

describe('readFbeInstall', () => {
    it('reads the IDs from installed_features[].connected_assets', () => {
        const install = readFbeInstall({
            data: [{
                token_type: 'User',
                installed_features: [{
                    feature_type: 'pixel',
                    connected_assets: { pixel_id: '1001', business_manager_id: '2002', ad_account_id: '3003', page_id: '4004', ig_profile_id: '5005' },
                }],
            }],
        })
        assert.deepEqual(install, { pixelId: '1001', businessManagerId: '2002', adAccountId: '3003', pageId: '4004', igProfileId: '5005' })
    })

    it('reads the IDs from the top of the row', () => {
        const install = readFbeInstall({
            data: [{ business_manager_id: '0123456789', pixel_id: '000111', ad_account_id: '000111222333', pages: ['1234567890'], instagram_profiles: ['000111333'] }],
        })
        assert.deepEqual(install, { pixelId: '000111', businessManagerId: '0123456789', adAccountId: '000111222333', pageId: '1234567890', igProfileId: '000111333' })
    })

    it('prefers an ID in a feature over the top of the row', () => {
        const install = readFbeInstall({ data: [{ pixel_id: 'old', installed_features: [{ connected_assets: { pixel_id: 'new' } }] }] })
        assert.equal(install?.pixelId, 'new')
    })

    it('is null when Meta holds no installation', () => {
        assert.equal(readFbeInstall({ data: [] }), null)
        assert.equal(readFbeInstall({}), null)
        assert.equal(readFbeInstall(null), null)
    })

    it('says no Pixel when the installation has none', () => {
        assert.equal(readFbeInstall({ data: [{ business_manager_id: '1' }] })?.pixelId, null)
    })
})
