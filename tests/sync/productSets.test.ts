import '../support/installAtLoad'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'

import type { Payload, PayloadRequest } from 'payload'

import { syncCatalogCollection, syncCatalogDoc } from '../../src/sync/catalogSync.js'
import { shopOffers } from '../support/shopStub'

const realFetch = globalThis.fetch
let calls: Array<{ method: string; path: string; params: Record<string, string> }> = []
let sets: Array<{ id: string; retailer_id?: string; name?: string }> = []
let refuseSets = ''

const variants: Record<string, Array<number | string>> = { v350: [13], v250: [11, 12] }
beforeEach(() => {
    bundleReads.length = 0
    // The shop answers which products a variant holds. A bundle that is not there, or a variant that is not in it, has none.
    shopOffers({
        'commerce.shopCurrency': async () => 'NGN',
        'commerce.bundleContents': async (_payload, bundleId, variantId, req) => {
            bundleReads.push(req)
            return String(bundleId) === '7' ? (variants[String(variantId)] ?? []) : []
        },
    })
    calls = []
    // One set made by hand, as in Commerce Manager: no reference of ours.
    sets = [{ id: 'hand', name: 'Berry Blast - Alcoholic - 250ml' }]
    refuseSets = ''
    globalThis.fetch = (async (input: string, init: RequestInit) => {
        const url = new URL(input)
        const method = init.method ?? 'GET'
        const path = url.pathname.replace(/^\/v[\d.]+/, '')
        const params = Object.fromEntries(method === 'GET' ? url.searchParams : new URLSearchParams(String(init.body ?? '')))
        calls.push({ method, path, params })
        const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
        if (path.endsWith('/items_batch')) return reply({})
        if (method === 'GET') return reply({ data: sets })
        if (refuseSets) return reply({ error: { message: refuseSets } }, 400)
        if (method === 'DELETE') {
            sets = sets.filter((set) => `/${set.id}` !== path)
            return reply({ success: true })
        }
        if (path.endsWith('/product_sets')) {
            sets.push({ id: 'ours', retailer_id: params.retailer_id, name: params.name })
            return reply({ id: 'ours' })
        }
        return reply({ success: true })
    }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch })

const config = { id: 1, site: 1, isActive: true, catalogEnabled: true, catalogId: 'CAT', accessToken: 'token' }
const item = { id: 90, site: 1, title: 'Berry Blast · 250ml · Alcoholic', price: 10000, bundle_id: 7, bundle_variant: 'v250', bundle_slug: 'berry-blast', category: null }
const bundleReads: unknown[] = []
let websiteUrl = 'https://shop.example'
const warned: string[] = []
const payload = {
    logger: { info() {}, warn: (message: string) => void warned.push(message), error() {} },
    find: async ({ collection }: { collection: string }) => {
        if (collection === 'meta-config') return { docs: [config] }
        if (collection === 'sites') return { docs: [{ id: 1, siteIdentity: { websiteUrl } }] }
        return { docs: [{ ...item }, { id: 11, site: 1, title: 'Can', price: 1, category: { slug: 'berry-cherry' } }], hasNextPage: false }
    },
} as unknown as Payload
const setWrites = () => calls.filter((call) => call.method !== 'GET' && !call.path.endsWith('/items_batch'))

describe("a bundle's product set", () => {
    it('is made after the product itself, holding the products of its own variant', async () => {
        const req = {} as PayloadRequest
        await syncCatalogDoc(payload, item, 'UPDATE', 'catalogue-items', req)
        const batch = JSON.parse(calls.find((call) => call.path.endsWith('/items_batch'))!.params.requests)
        assert.equal(batch[0].data.link, 'https://shop.example/item/90')
        assert.deepEqual(setWrites().map((call) => [call.method, call.path]), [['POST', '/CAT/product_sets']])
        const made = setWrites()[0].params
        assert.equal(made.name, 'Berry Blast · 250ml · Alcoholic')
        assert.equal(made.retailer_id, 'bundle-item-90')
        assert.deepEqual(JSON.parse(made.filter), { retailer_id: { is_any: ['11', '12'] } })
        // Read inside the save's own transaction, or a new bundle would not be there yet.
        assert.equal(bundleReads.at(-1), req)
    })

    it('is written again, not made twice, and a set made by hand is left alone', async () => {
        await syncCatalogDoc(payload, item, 'UPDATE', 'catalogue-items')
        calls = []
        await syncCatalogDoc(payload, item, 'UPDATE', 'catalogue-items')
        assert.deepEqual(setWrites().map((call) => [call.method, call.path]), [['POST', '/ours']])
        assert.equal(sets.length, 2)
    })

    it('goes when its item goes, and nothing else does', async () => {
        await syncCatalogDoc(payload, item, 'UPDATE', 'catalogue-items')
        await syncCatalogDoc(payload, item, 'DELETE', 'catalogue-items')
        assert.deepEqual(sets.map((set) => set.id), ['hand'])
        calls = []
        await syncCatalogDoc(payload, item, 'DELETE', 'catalogue-items')
        assert.deepEqual(setWrites(), [])
    })

    it('stays the same set when the variant is entered again under a new row', async () => {
        await syncCatalogDoc(payload, item, 'UPDATE', 'catalogue-items')
        calls = []
        await syncCatalogDoc(payload, { ...item, bundle_variant: 'v350' }, 'UPDATE', 'catalogue-items')
        assert.deepEqual(setWrites().map((call) => [call.method, call.path]), [['POST', '/ours']])
        assert.deepEqual(JSON.parse(setWrites()[0].params.filter), { retailer_id: { is_any: ['13'] } })
    })

    it('is not made for an ordinary product', async () => {
        await syncCatalogDoc(payload, { ...item, bundle_id: null, category: { slug: 'x' } }, 'UPDATE', 'catalogue-items')
        assert.ok(calls.every((call) => call.path.endsWith('/items_batch')))
    })

    it('is made by the Sync button too, which says when Meta refuses one', async () => {
        const ready = { id: 1, catalogId: 'CAT', sourceCollection: 'catalogue-items', website: 'https://shop.example', token: 'token' }
        const first = await syncCatalogCollection(payload, ready, 1)
        assert.deepEqual([first.synced, first.errors, setWrites().length], [2, [], 1])
        refuseSets = 'Product set with the same filters already exists'
        const second = await syncCatalogCollection(payload, ready, 1)
        assert.deepEqual(second.errors, ['product set "Berry Blast · 250ml · Alcoholic": Product set with the same filters already exists'])
    })
})

describe('a shop with no website address', () => {
    it('sends no product on a save and says why, and can still take one out of the catalog', async () => {
        websiteUrl = ''
        try {
            warned.length = 0
            await syncCatalogDoc(payload, item, 'UPDATE', 'catalogue-items')
            assert.equal(calls.length, 0)
            assert.match(warned.join(' '), /catalogue-items 90 was not sent: This site has no website address/)
            await syncCatalogDoc(payload, item, 'DELETE', 'catalogue-items')
            assert.ok(calls.some((call) => call.path.endsWith('/items_batch')))
        } finally {
            websiteUrl = 'https://shop.example'
        }
    })
})
