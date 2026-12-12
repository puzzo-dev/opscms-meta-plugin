import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
    catalogSourceSlug,
    COMMERCE_COLLECTION,
    deleteRequest,
    itemLink,
    toCatalogItem,
    websiteBase,
} from '../../src/sync/catalogProduct.js'

const website = 'https://shop.example'

describe('toCatalogItem', () => {
    it('maps a commerce catalogue item the way the Facebook shop expects', () => {
        const item = toCatalogItem({
            id: 12,
            title: 'Ofada rice',
            slug: 'ofada-rice',
            description: '<p>With ayamase</p>',
            price: 4500,
            available: true,
            image: { url: 'https://cdn.example/ofada.jpg' },
        }, { website, serverUrl: 'https://cms.example', brand: 'That Ofada Girl', currency: 'NGN' })

        assert.deepEqual(item, {
            id: '12',
            title: 'Ofada rice',
            description: 'With ayamase',
            availability: 'in stock',
            condition: 'new',
            price: '4500.00 NGN',
            link: 'https://shop.example/item/12',
            image_link: 'https://cdn.example/ofada.jpg',
            brand: 'That Ofada Girl',
        })
    })

    it('skips an item Meta would reject for having no price', () => {
        assert.equal(toCatalogItem({ id: 1, title: 'No price' }, { website, serverUrl: '' }), null)
    })

    it('leaves an item out when no currency is known, rather than pricing it in a guess', () => {
        assert.equal(toCatalogItem({ id: 2, title: 'Priced', price: 10 }, { website, serverUrl: '' }), null)
        assert.equal(toCatalogItem({ id: 2, title: 'Priced', price: 10 }, { website, serverUrl: '', currency: 'ghs' })?.price, '10.00 GHS')
    })

    it('reads a localized title', () => {
        const item = toCatalogItem(
            { id: 3, name: { en: 'Growth plan' }, slug: 'growth', price: 20 },
            { website, serverUrl: '', currency: 'NGN' },
        )
        assert.equal(item?.title, 'Growth plan')
    })

    it('marks an unavailable item out of stock', () => {
        const item = toCatalogItem(
            { id: 4, title: 'Sold out', slug: 'sold-out', price: 1, available: false },
            { website, serverUrl: '', currency: 'NGN' },
        )
        assert.equal(item?.availability, 'out of stock')
    })
})

describe('catalog source', () => {
    it('uses the commerce catalogue when a site has not named another collection', () => {
        assert.equal(catalogSourceSlug(undefined), COMMERCE_COLLECTION)
        assert.equal(catalogSourceSlug('  '), COMMERCE_COLLECTION)
        assert.equal(catalogSourceSlug('products'), 'products')
    })

    it('deletes by the same retailer id the update used', () => {
        assert.deepEqual(deleteRequest('12'), { method: 'DELETE', data: { id: '12' } })
    })
})

describe('the page address of an item', () => {
    it('is the shop website\'s standard address for it, whatever the shop\'s own pages are', () => {
        assert.equal(itemLink({ id: 7, slug: 'jollof', category: { slug: 'rice' } }, website), 'https://shop.example/item/7')
        assert.equal(itemLink({ id: 9, bundle_slug: 'berry-blast', category: null }, website), 'https://shop.example/item/9')
    })

    it('is made from the site\'s Website URL, without its trailing slash', () => {
        assert.equal(websiteBase({ siteIdentity: { websiteUrl: ' https://avrilbeetails.com/ ' } }), 'https://avrilbeetails.com')
        assert.equal(websiteBase({ siteIdentity: { websiteUrl: 'http://shop.example/store//' } }), 'http://shop.example/store')
    })

    it('cannot be made when the site has no web address', () => {
        for (const site of [undefined, {}, { siteIdentity: {} }, { siteIdentity: { websiteUrl: '' } }, { siteIdentity: { websiteUrl: 'shop.example' } }]) {
            assert.equal(websiteBase(site), null, JSON.stringify(site))
        }
    })
})

describe('what the batch call names its items', () => {
    it('asks Meta for PRODUCT_ITEM (PRODUCT is refused: "This value of item_type is not currently supported")', async () => {
        const { pushBatch, CATALOG_ITEM_TYPE } = await import('../../src/sync/catalogSync.js')
        const real = globalThis.fetch
        let sent = ''
        globalThis.fetch = (async (_url: unknown, init?: RequestInit) => { sent = String(init?.body ?? ''); return new Response(JSON.stringify({ handles: ['h'] }), { status: 200 }) }) as typeof fetch
        try {
            assert.equal(await pushBatch('123', 'tok', [deleteRequest('1')]), null)
            assert.equal(new URLSearchParams(sent).get('item_type'), 'PRODUCT_ITEM')
            assert.equal(CATALOG_ITEM_TYPE, 'PRODUCT_ITEM')
        } finally {
            globalThis.fetch = real
        }
    })
})
