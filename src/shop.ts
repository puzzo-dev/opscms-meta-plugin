import type { CapabilityService } from 'opscms-sdk'
import type { Payload, PayloadRequest } from 'payload'

/**
 * What the plugin asks of the shop, when one is installed. The shapes are written here, so that this plugin builds without the shop: the shop offers the
 * same names under `commerce.*`. The plugin reads none of the shop's records (a site's Meta catalogue follows the saves of the shop's products, which the
 * shop promises the shape of: `CatalogueItemView`, in the shop's `capabilities` types).
 */
export interface ShopCapabilities {
    /** The shop's three-letter currency code. */
    'commerce.shopCurrency': (payload: Payload, siteId: number | string, req?: PayloadRequest) => Promise<string>
    /** The ids of the products in one variant of a bundle; empty when the bundle or the variant is not there. With `req`, a bundle still being saved is seen. */
    'commerce.bundleContents': (payload: Payload, bundleId: number | string, variantId: number | string, req?: PayloadRequest) => Promise<Array<number | string>>
}

let service: CapabilityService | null = null

/** The platform hands the plugin this when it applies it (bundle.ts). */
export const keepCapabilities = (given: CapabilityService | null): void => {
    service = given
}

/** What the shop offers a site under this name, or undefined when no shop is installed, it is older, or the site has not switched it on. */
export const shopCapability = async <K extends keyof ShopCapabilities>(payload: Payload, name: K, siteId: number | string): Promise<ShopCapabilities[K] | undefined> =>
    (await service?.forSite(payload, name as never, siteId)) as ShopCapabilities[K] | undefined

/** The currency a site's prices are in, which a catalogue must be told with each price. Undefined when the site has no shop: nothing is then priced. */
export async function currencyOfShop(payload: Payload, siteId: string | number, req?: PayloadRequest): Promise<string | undefined> {
    const ask = await shopCapability(payload, 'commerce.shopCurrency', siteId)
    return ask ? ask(payload, siteId, req) : undefined
}
