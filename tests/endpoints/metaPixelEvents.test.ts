import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

import { createMetaPixelEventsEndpoint } from '../../src/endpoints/metaPixelEvents.js'
import { readPixelEvent } from '../../src/sync/pixelEvent.js'
import { metaPixelTag } from '../../src/sync/pixelTag.js'

/**
 * The public endpoint takes events from any visitor's browser and sends them on with the business's own token, so what it refuses matters as much as what it sends:
 * another site's page, an unknown event, a flood, and the query of a page address (which can hold what a visitor typed).
 */

const ORIGIN = 'https://shop.example'
const originalFetch = globalThis.fetch
afterEach(() => {
    globalThis.fetch = originalFetch
})

const body = (extra: Record<string, unknown> = {}) => JSON.stringify({ eventName: 'PageView', eventId: 'ev-123456', url: `${ORIGIN}/start?email=a%40b.com#x`, ...extra })

/** Meta, standing in: records what would have been sent and says when it was. */
function stubMeta() {
    const sent: Array<{ url: string; body: { data: Array<Record<string, any>> } }> = []
    let arrived = () => {}
    const delivered = new Promise<void>((resolve) => {
        arrived = resolve
    })
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
        sent.push({ url: String(url), body: JSON.parse(String(init?.body)) })
        arrived()
        return { ok: true, status: 200, json: async () => ({ events_received: 1 }) }
    }) as never
    return { sent, delivered }
}

const config = { id: 1, accessToken: 'EAAG-test-token', pixelEnabled: true, pixelId: '111222333444' }

function request(options: { origin?: string | null; text?: string; site?: string; configs?: Array<Record<string, unknown>> } = {}) {
    const headers = new Headers({ 'user-agent': 'Browser/1.0' })
    const origin = options.origin === undefined ? ORIGIN : options.origin
    if (origin) headers.set('origin', origin)
    const warnings: string[] = []
    const configs = options.configs ?? [config]
    const payload = {
        find: async ({ collection }: { collection: string }) =>
            collection === 'sites' ? { totalDocs: 1, docs: [{ id: 7 }] } : { totalDocs: configs.length, docs: configs },
        logger: { warn: (message: string) => warnings.push(message), error: () => {}, info: () => {} },
    }
    return { query: { site: options.site ?? 'shop' }, headers, text: async () => options.text ?? body(), payload, warnings } as never
}

const host = (allowed = true) =>
    ({
        isSiteOrigin: async (_payload: unknown, slug: string, origin: string) => slug === 'shop' && origin === ORIGIN,
        rateLimit: { check: async () => ({ allowed }), clientIp: () => '203.0.113.9' },
    }) as never

const post = (req: never, h: never = host()) => createMetaPixelEventsEndpoint(h).handler(req) as Promise<Response>

describe('an event from a site’s page', () => {
    it('is sent on with the same event ID, the visitor’s address and browser, and no query in the address', async () => {
        const meta = stubMeta()
        const res = await post(request({ text: body({ fbp: 'fb.1.1700000000000.1234567890', fbc: 'fb.1.1700000000000.IwAR0abc_-1', value: 5000, currency: 'NGN' }) }))
        assert.equal(res.status, 202)
        await meta.delivered
        assert.match(meta.sent[0].url, /\/111222333444\/events$/)
        const event = meta.sent[0].body.data[0]
        assert.equal(event.event_name, 'PageView')
        assert.equal(event.event_id, 'ev-123456')
        assert.equal(event.event_source_url, `${ORIGIN}/start`)
        assert.deepEqual(event.user_data, { client_ip_address: '203.0.113.9', client_user_agent: 'Browser/1.0', fbp: 'fb.1.1700000000000.1234567890', fbc: 'fb.1.1700000000000.IwAR0abc_-1' })
        assert.deepEqual(event.custom_data, { value: 5000, currency: 'NGN' })
    })

    it('from another site’s page, or from no page, is refused and nothing is sent', async () => {
        const meta = stubMeta()
        for (const origin of ['https://elsewhere.example', null]) assert.equal((await post(request({ origin }))).status, 403)
        assert.equal((await post(request({ site: 'other' }))).status, 403)
        assert.equal(meta.sent.length, 0)
    })

    it('is refused past the visitor’s limit, when too large, and when it is not an event', async () => {
        const meta = stubMeta()
        assert.equal((await post(request(), host(false))).status, 429)
        assert.equal((await post(request({ text: body({ padding: 'x'.repeat(5000) }) }))).status, 413)
        assert.equal((await post(request({ text: body({ eventName: 'Donate' }) }))).status, 400)
        assert.equal((await post(request({ text: 'not json' }))).status, 400)
        assert.equal((await post(request({ site: '../x' }))).status, 400)
        assert.equal(meta.sent.length, 0)
    })

    it('is not taken at all by a host that gives no list of addresses or no limiter', async () => {
        for (const h of [undefined, {}, { isSiteOrigin: async () => true }]) {
            assert.equal(((await createMetaPixelEventsEndpoint(h as never).handler(request())) as Response).status, 404)
        }
    })

    it('goes nowhere for a site without a Pixel', async () => {
        const meta = stubMeta()
        assert.equal((await post(request({ configs: [] }))).status, 202)
        assert.equal((await post(request({ configs: [{ ...config, pixelEnabled: false }] }))).status, 202)
        await new Promise((resolve) => setImmediate(resolve))
        assert.equal(meta.sent.length, 0)
    })
})

describe('reading an event', () => {
    it('leaves out a wrong optional value, and a value without a currency', () => {
        const event = readPixelEvent(body({ fbp: 'nonsense', fbc: '<script>', value: 10 }), ORIGIN)
        assert.deepEqual(event, { eventName: 'PageView', eventId: 'ev-123456', url: `${ORIGIN}/start` })
        assert.equal(readPixelEvent(body({ value: -1, currency: 'NGN' }), ORIGIN)?.value, undefined)
    })

    it('refuses a page of another address and a malformed ID', () => {
        assert.equal(readPixelEvent(body({ url: 'https://elsewhere.example/' }), ORIGIN), null)
        assert.equal(readPixelEvent(body({ eventId: 'a b' }), ORIGIN), null)
        assert.equal(readPixelEvent('null', ORIGIN), null)
    })
})

describe('the tag a site is served', () => {
    const payload = (docs: Array<Record<string, unknown>>) => {
        const asked: Array<Record<string, unknown>> = []
        return { asked, find: async (args: Record<string, unknown>) => (asked.push(args), { docs }) }
    }

    it('names the Pixel and where the server copy goes, reading no credential', async () => {
        const before = process.env.PAYLOAD_PUBLIC_SERVER_URL
        process.env.PAYLOAD_PUBLIC_SERVER_URL = 'https://cms.example/'
        try {
            const p = payload([{ pixelId: '111222333444' }])
            assert.deepEqual(await metaPixelTag(p as never, { id: 7, slug: 'shop' }), {
                id: 'meta-pixel',
                label: 'Meta Pixel',
                provider: 'meta',
                trackingId: '111222333444',
                serverUrl: 'https://cms.example/api/meta-events?site=shop',
                isActive: true,
            })
            assert.deepEqual(p.asked[0].select, { pixelId: true })
        } finally {
            if (before === undefined) delete process.env.PAYLOAD_PUBLIC_SERVER_URL
            else process.env.PAYLOAD_PUBLIC_SERVER_URL = before
        }
    })

    it('is none without a Pixel, or with something that is not a Pixel ID', async () => {
        assert.equal(await metaPixelTag(payload([]) as never, { id: 7, slug: 'shop' }), null)
        assert.equal(await metaPixelTag(payload([{ pixelId: "1');alert(1)//" }]) as never, { id: 7, slug: 'shop' }), null)
    })
})
