import type { Payload } from 'payload'
import type { MetaHost } from '../types/host'

/** The currency a site's prices are in, which a catalogue must be told with each price. The host knows it; one that does not say sells in naira. */
let ask: MetaHost['shopCurrency']

export function setShopCurrencyProvider(provider: MetaHost['shopCurrency']): void {
    ask = provider
}

export async function currencyOfShop(payload: Payload, siteId: string | number): Promise<string | undefined> {
    return ask?.(payload, siteId)
}
