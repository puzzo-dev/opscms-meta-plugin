import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

import { metaCatalogSyncEndpoint } from '../../src/endpoints/metaCatalogSync.js'
import { metaOAuthSelectPixelEndpoint } from '../../src/endpoints/metaOAuth.js'

/**
 * The Meta panel's steps save on the server, and the open form is then shown what was saved. So what a step decides is saved by the step itself: choosing a Pixel
 * saves the business it was listed under, as choosing a catalog does. And syncing products refuses, with the reason, a saved link template that would give no
 * product a link, instead of reporting every product skipped.
 */

const ADMIN = { id: 1, role: 'super-admin' }
const originalFetch = globalThis.fetch
afterEach(() => {
    globalThis.fetch = originalFetch
})

function fakePayload(config: Record<string, unknown>) {
    const updates: Array<Record<string, unknown>> = []
    const payload = {
        findByID: async ({ id }: { id: unknown }) => {
            if (String(id) !== String(config.id)) throw new Error('not found')
            return { ...config }
        },
        find: async () => ({ totalDocs: 0, docs: [] }),
        update: async ({ data }: { data: Record<string, unknown> }) => {
            updates.push(data)
            return { ...config, ...data }
        },
        logger: { warn: () => {}, error: () => {}, info: () => {} },
    }
    return { payload, updates }
}

const post = (payload: unknown, body: Record<string, unknown>) => ({ payload, user: ADMIN, json: async () => body }) as never

/** Meta, answering for one Pixel; every address asked is kept. */
function stubPixel(): string[] {
    const asked: string[] = []
    globalThis.fetch = (async (input: string | URL | Request) => {
        asked.push(String(input))
        return new Response(JSON.stringify({ id: '1956079995371430', name: 'Avrilbeetails' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    return asked
}

describe('choosing a Pixel', () => {
    it('saves the Pixel, switched on, and the business it was listed under', async () => {
        stubPixel()
        const { payload, updates } = fakePayload({ id: 5, site: 9, accessToken: 'page-token' })
        const res = await metaOAuthSelectPixelEndpoint.handler(post(payload, { configId: '5', pixelId: '1956079995371430', businessId: '984906337826445' }))
        assert.equal(res.status, 200)
        assert.deepEqual(updates, [{ pixelId: '1956079995371430', pixelEnabled: true, businessManagerId: '984906337826445' }])
    })

    it('saves no business when none, or no business ID, is given', async () => {
        stubPixel()
        const { payload, updates } = fakePayload({ id: 5, site: 9, accessToken: 'page-token' })
        await metaOAuthSelectPixelEndpoint.handler(post(payload, { configId: '5', pixelId: '1956079995371430' }))
        await metaOAuthSelectPixelEndpoint.handler(post(payload, { configId: '5', pixelId: '1956079995371430', businessId: 'x"; drop' }))
        assert.deepEqual(updates, [
            { pixelId: '1956079995371430', pixelEnabled: true },
            { pixelId: '1956079995371430', pixelEnabled: true },
        ])
    })
})

describe('syncing products', () => {
    const config = (template: unknown) => ({ id: 5, site: 9, catalogEnabled: true, catalogId: '2329669374466142', accessToken: 'page-token', catalogItemUrlTemplate: template })

    it('refuses a saved link template with no {slug} or {category.slug}, saying so, and asks Meta nothing', async () => {
        const asked = stubPixel()
        const { payload } = fakePayload(config('https://avrilbeetails.com/adun'))
        const res = await metaCatalogSyncEndpoint.handler(post(payload, { configId: '5' }))
        assert.equal(res.status, 400)
        const body = (await res.json()) as { error: string }
        assert.match(body.error, /\(https:\/\/avrilbeetails\.com\/adun\) has no \{slug\} or \{category\.slug\}/)
        assert.match(body.error, /https:\/\/avrilbeetails\.com\/adun\/\{category\.slug\} when each page is a category/)
        assert.match(body.error, /https:\/\/avrilbeetails\.com\/adun\/\{slug\} when each item has its own page/)
        assert.equal(asked.length, 0)
    })

    it('refuses an empty one, asking for it to be set and saved', async () => {
        stubPixel()
        const { payload } = fakePayload(config('  '))
        const res = await metaCatalogSyncEndpoint.handler(post(payload, { configId: '5' }))
        assert.equal(res.status, 400)
        assert.match(((await res.json()) as { error: string }).error, /Set the item page URL template .* and save/)
    })
})
