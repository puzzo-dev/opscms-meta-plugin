import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterEach } from 'node:test'

import { createMetaFbeStartEndpoint, metaFbeManageEndpoint, metaFbeUninstallEndpoint } from '../../src/endpoints/metaBusinessExtension.js'
import { metaOAuthCallbackEndpoint, metaOAuthDisconnectEndpoint } from '../../src/endpoints/metaOAuth.js'
import { fbeStateValue } from '../../src/fbe/setup.js'
import { setShopCurrencyProvider } from '../../src/sync/shopCurrency.js'
import { setMetaAppProvider, signOAuthState } from '../../src/utils/metaCrypto.js'

/**
 * "Set up with Meta" from the first click to the saved Pixel, with Meta answered here. The points: Meta's window is opened for
 * this site with this app, the answer comes back through the one callback address the Meta app already lists, the Pixel and
 * Meta's server token are saved for that site only, and removing it clears what it saved and nothing of the Facebook login.
 */

const SERVER = 'https://cms.example.test'
const APP = { appId: '1234567890123456', appSecret: 'app-secret' }
const ADMIN = { id: 1, role: 'super-admin' }

const originalFetch = globalThis.fetch
const originalServer = process.env.PAYLOAD_PUBLIC_SERVER_URL

interface Call { method: string; url: string; body: string; auth: string | null }

/** Meta, as far as these flows reach it. */
function stubMeta(answers: { installs?: unknown; systemToken?: string | null; deleteOk?: boolean } = {}): Call[] {
    const calls: Call[] = []
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        const headers = new Headers(init?.headers)
        calls.push({ method, url, body: String(init?.body ?? ''), auth: headers.get('authorization') })
        const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
        if (url.includes('/oauth/access_token')) return json(200, { access_token: 'user-token' })
        if (url.includes('/fbe_business/fbe_installs') && method === 'GET') {
            return json(200, answers.installs ?? { data: [{ installed_features: [{ connected_assets: { pixel_id: '999000', business_manager_id: '777' } }] }] })
        }
        if (url.includes('/fbe_business/fbe_installs') && method === 'DELETE') {
            return answers.deleteOk === false ? json(400, { error: { message: 'Not installed' } }) : json(200, { success: true })
        }
        if (/\/\d+\/access_token$/.test(url)) {
            return answers.systemToken === null ? json(400, { error: { message: 'No permission' } }) : json(200, { access_token: answers.systemToken ?? 'system-token' })
        }
        return json(404, { error: { message: `unexpected ${method} ${url}` } })
    }) as typeof fetch
    return calls
}

function fakePayload(config: Record<string, unknown>) {
    const updates: Array<{ id: unknown; data: Record<string, unknown> }> = []
    const payload = {
        findByID: async ({ collection, id }: { collection: string; id: unknown }) => {
            if (collection === 'sites') return { id, name: 'Acme Storefront' }
            if (String(id) !== String(config.id)) throw new Error('not found')
            return { ...config }
        },
        update: async ({ id, data }: { id: unknown; data: Record<string, unknown> }) => {
            updates.push({ id, data })
            Object.assign(config, data)
            return config
        },
        logger: { warn: () => {}, error: () => {}, info: () => {} },
    }
    return { payload, updates }
}

/** What the popup page tells the admin tab. */
async function popupMessage(res: Response): Promise<{ ok: boolean; error: string | null }> {
    const html = await res.text()
    const match = /var message=(\{.*?\});var nextUrl/.exec(html)
    assert.ok(match, 'the popup page carries its result')
    return JSON.parse(match[1].replace(/\\u003c/g, '<'))
}

const request = (payload: unknown, extra: Record<string, unknown>) => ({ payload, user: ADMIN, ...extra }) as never

beforeEach(() => {
    process.env.PAYLOAD_PUBLIC_SERVER_URL = SERVER
    setMetaAppProvider(() => APP)
})

afterEach(() => {
    globalThis.fetch = originalFetch
    setMetaAppProvider(null)
    if (originalServer === undefined) delete process.env.PAYLOAD_PUBLIC_SERVER_URL
    else process.env.PAYLOAD_PUBLIC_SERVER_URL = originalServer
})

describe('GET /meta-fbe/start', () => {
    it('opens Meta\'s window for this site, back to the callback the Meta app already lists', async () => {
        const { payload } = fakePayload({ id: 5, site: 12, label: 'Acme — Meta' })
        const res = await createMetaFbeStartEndpoint().handler(request(payload, { query: { configId: '5', popup: '1' } }))
        assert.equal(res.status, 302)
        const url = new URL(res.headers.get('location') ?? '')
        assert.equal(url.hostname, 'www.facebook.com')
        assert.equal(url.searchParams.get('client_id'), APP.appId)
        assert.equal(url.searchParams.get('redirect_uri'), `${SERVER}/api/meta-oauth/callback`)
        const extras = JSON.parse(url.searchParams.get('extras') ?? '{}')
        assert.equal(extras.setup.external_business_id, 'opscms-cms-example-test-site-12')
        assert.equal(extras.setup.timezone, 'Africa/Lagos')
        assert.equal(extras.setup.currency, 'NGN')
        assert.equal(extras.business_config.business.name, 'Acme Storefront')
    })

    it("tells Meta the shop's own currency", async () => {
        setShopCurrencyProvider(async () => 'GHS')
        const { payload } = fakePayload({ id: 5, site: 12, label: 'Acme — Meta' })
        const res = await createMetaFbeStartEndpoint().handler(request(payload, { query: { configId: '5' } }))
        setShopCurrencyProvider(undefined)
        const extras = JSON.parse(new URL(res.headers.get('location') ?? '').searchParams.get('extras') ?? '{}')
        assert.equal(extras.setup.currency, 'GHS')
    })

    it('uses the timezone and currency the host gives', async () => {
        const { payload } = fakePayload({ id: 5, site: 12 })
        const res = await createMetaFbeStartEndpoint({ timezone: 'Europe/London', currency: 'GBP' }).handler(request(payload, { query: { configId: '5' } }))
        const extras = JSON.parse(new URL(res.headers.get('location') ?? '').searchParams.get('extras') ?? '{}')
        assert.equal(extras.setup.timezone, 'Europe/London')
        assert.equal(extras.setup.currency, 'GBP')
    })

    it('refuses without the platform\'s Meta app, and someone without a role', async () => {
        const { payload } = fakePayload({ id: 5, site: 12 })
        setMetaAppProvider(() => null)
        assert.equal((await createMetaFbeStartEndpoint().handler(request(payload, { query: { configId: '5' } }))).status, 400)
        setMetaAppProvider(() => APP)
        const anonymous = { payload, user: null, query: { configId: '5' } } as never
        assert.equal((await createMetaFbeStartEndpoint().handler(anonymous)).status, 403)
    })
})

describe('the callback, for a Business Extension round trip', () => {
    const callback = (payload: unknown, configId: number) =>
        metaOAuthCallbackEndpoint.handler(request(payload, { query: { code: 'the-code', state: signOAuthState(fbeStateValue(configId)) } }))

    it('saves Meta\'s Pixel and server token for that site', async () => {
        const calls = stubMeta()
        const config: Record<string, unknown> = { id: 5, site: 12 }
        const { payload, updates } = fakePayload(config)
        const message = await popupMessage(await callback(payload, 5))
        assert.deepEqual(message, { source: 'payload-meta-oauth', ok: true, error: null })

        assert.equal(updates.length, 1)
        assert.equal(updates[0].data.fbeExternalBusinessId, 'opscms-cms-example-test-site-12')
        assert.equal(updates[0].data.pixelId, '999000')
        assert.equal(updates[0].data.pixelEnabled, true)
        assert.equal(updates[0].data.businessManagerId, '777')
        assert.equal(updates[0].data.capiAccessToken, 'system-token')
        // The Facebook login's fields are not touched.
        assert.equal('accessToken' in updates[0].data, false)
        assert.equal('authMethod' in updates[0].data, false)

        const issue = calls.find((call) => call.url.endsWith('/777/access_token'))
        assert.ok(issue, 'asks Meta for the server token')
        const form = new URLSearchParams(issue.body)
        assert.equal(form.get('fbe_external_business_id'), 'opscms-cms-example-test-site-12')
        assert.equal(form.get('app_id'), APP.appId)
        assert.match(form.get('appsecret_proof') ?? '', /^[0-9a-f]{64}$/)
    })

    it('keeps a business the Facebook login already chose', async () => {
        stubMeta()
        const { payload, updates } = fakePayload({ id: 5, site: 12, businessManagerId: '111' })
        await callback(payload, 5)
        assert.equal('businessManagerId' in updates[0].data, false)
    })

    it('saves the Pixel and says so when Meta refuses the server token', async () => {
        stubMeta({ systemToken: null })
        const { payload, updates } = fakePayload({ id: 5, site: 12 })
        const message = await popupMessage(await callback(payload, 5))
        assert.equal(message.ok, false)
        assert.match(message.error ?? '', /Pixel 999000 is saved/)
        assert.equal(updates[0].data.pixelId, '999000')
        assert.equal('capiAccessToken' in updates[0].data, false)
    })

    it('saves nothing when Meta finished without a Pixel', async () => {
        stubMeta({ installs: { data: [{ business_manager_id: '777' }] } })
        const { payload, updates } = fakePayload({ id: 5, site: 12 })
        const message = await popupMessage(await callback(payload, 5))
        assert.equal(message.ok, false)
        assert.equal(updates.length, 0)
    })

    it('leaves the Facebook login\'s own round trip alone', async () => {
        const calls = stubMeta()
        const { payload, updates } = fakePayload({ id: 5, site: 12 })
        await metaOAuthCallbackEndpoint.handler(request(payload, { query: { code: 'the-code', state: signOAuthState(5) } }))
        assert.equal(calls.some((call) => call.url.includes('fbe_installs')), false)
        assert.equal('fbeExternalBusinessId' in (updates[0]?.data ?? {}), false)
    })
})

describe('POST /meta-fbe/uninstall and GET /meta-fbe/manage', () => {
    const installed = () => ({ id: 5, site: 12, fbeExternalBusinessId: 'opscms-cms-example-test-site-12', capiAccessToken: 'system-token', pixelId: '999000', pixelEnabled: true, accessToken: 'page-token' })

    it('removes the installation at Meta and clears what it saved, not the Facebook login', async () => {
        const calls = stubMeta()
        const { payload, updates } = fakePayload(installed())
        const res = await metaFbeUninstallEndpoint.handler(request(payload, { json: async () => ({ configId: '5' }) }))
        const body = await res.json() as Record<string, unknown>
        assert.equal(body.ok, true)
        assert.equal(body.warning, null)
        const removed = calls.find((call) => call.method === 'DELETE')
        assert.ok(removed)
        assert.match(removed.url, /fbe_external_business_id=opscms-cms-example-test-site-12/)
        assert.equal(removed.auth, 'Bearer system-token')
        assert.deepEqual(updates[0].data, { fbeExternalBusinessId: null, capiAccessToken: null, pixelId: null, pixelEnabled: false })
    })

    it('still clears it here when Meta does not confirm, and says so', async () => {
        stubMeta({ deleteOk: false })
        const { payload, updates } = fakePayload(installed())
        const body = await (await metaFbeUninstallEndpoint.handler(request(payload, { json: async () => ({ configId: '5' }) }))).json() as Record<string, unknown>
        assert.match(String(body.warning), /Meta did not confirm/)
        assert.equal(updates[0].data.fbeExternalBusinessId, null)
    })

    it('opens Meta\'s page for this site\'s installation', async () => {
        const { payload } = fakePayload(installed())
        const res = await metaFbeManageEndpoint.handler(request(payload, { query: { configId: '5' } }))
        assert.equal(res.status, 302)
        const url = new URL(res.headers.get('location') ?? '')
        assert.equal(url.searchParams.get('external_business_id'), 'opscms-cms-example-test-site-12')
        assert.equal(url.searchParams.get('app_id'), APP.appId)
    })
})

describe('Disconnect (the Facebook login) with a Business Extension Pixel', () => {
    it('keeps the Pixel and its business', async () => {
        stubMeta()
        const { payload, updates } = fakePayload({ id: 5, site: 12, fbeExternalBusinessId: 'x', pixelId: '999000', pixelEnabled: true, businessManagerId: '777', accessToken: 'page-token' })
        await metaOAuthDisconnectEndpoint.handler(request(payload, { json: async () => ({ configId: '5' }) }))
        assert.equal('pixelId' in updates[0].data, false)
        assert.equal('pixelEnabled' in updates[0].data, false)
        assert.equal(updates[0].data.accessToken, null)
    })
})
