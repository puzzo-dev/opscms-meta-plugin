import { keepCapabilities } from '../../src/shop'
import type { ShopCapabilities } from '../../src/shop'

/**
 * Stands in for the shop's capabilities. `offers` says what the shop answers under each name; a name it holds no answer for is one the shop does not
 * offer (no shop installed, an older shop, or the site has not switched it on). Call `shopOffers({})` to have no shop.
 */
export function shopOffers(offers: Partial<ShopCapabilities>): void {
    keepCapabilities({ forSite: async (_payload: unknown, name: string) => (offers as Record<string, unknown>)[name] } as never)
}
