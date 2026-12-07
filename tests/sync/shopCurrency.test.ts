import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

import { currencyOfShop, setShopCurrencyProvider } from '../../src/sync/shopCurrency'

afterEach(() => setShopCurrencyProvider(undefined))

describe('the currency catalogue prices are sent in', () => {
    it('is what the host says for the site, and nothing when the host does not say (naira)', async () => {
        assert.equal(await currencyOfShop({} as never, 1), undefined)
        setShopCurrencyProvider(async (_payload, siteId) => (siteId === 1 ? 'GHS' : 'NGN'))
        assert.equal(await currencyOfShop({} as never, 1), 'GHS')
    })
})
