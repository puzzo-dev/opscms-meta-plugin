import type { Payload, PayloadRequest } from 'payload'
import { decryptCredential } from '../utils/metaCrypto'
import { graphPost } from '../utils/metaGraphClient'
import { asCollectionSlug } from '../types'
import {
    NO_WEBSITE_ADDRESS,
    catalogSourceSlug,
    deleteRequest,
    relationId,
    toCatalogItem,
    updateRequest,
    websiteBase,
    type CatalogBatchRequest,
} from './catalogProduct'
import { deleteBundleSet, saveBundleSet } from './productSets'
import { currencyOfShop } from './shopCurrency'

/** The `item_type` Meta's items_batch takes for a product of a catalogue. */
export const CATALOG_ITEM_TYPE = 'PRODUCT_ITEM'

export interface CatalogSyncResult {
    synced: number
    skipped: number
    errors: string[]
}

interface CatalogConfig {
    id: string | number
    catalogId: string
    sourceCollection: string
    /** The site's public address, which product links are made from. Without it nothing can be sent, but a product can still be taken out of the catalog. */
    website: string | null
    token: string
    brand?: string
}

function decryptToken(value: unknown): string {
    if (typeof value !== 'string' || !value || value.includes('•')) return ''
    return value.startsWith('enc:') ? decryptCredential(value) : value
}

/**
 * Catalog writes use the Facebook login token (catalog_management), not the
 * Page token stored for pixel calls. The Page token is the fallback when a
 * site was connected by pasting a token instead of signing in.
 */
export function tokenForCatalog(config: Record<string, unknown>): string {
    return decryptToken(config.oauthUserAccessToken) || decryptToken(config.accessToken)
}

export async function findCatalogConfig(
    payload: Payload,
    siteId: string | number,
): Promise<CatalogConfig | null> {
    const configs = await payload.find({
        collection: asCollectionSlug('meta-config'),
        where: {
            and: [
                { site: { equals: siteId } },
                { isActive: { equals: true } },
                { catalogEnabled: { equals: true } },
            ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
        context: { preventMasking: true },
    })
    const config = configs.docs[0] as Record<string, unknown> | undefined
    if (!config) return null
    const catalogId = typeof config.catalogId === 'string' ? config.catalogId.trim() : ''
    const token = tokenForCatalog(config)
    if (!catalogId || !token) return null
    const site = await payload.find({ collection: asCollectionSlug('sites'), where: { id: { equals: siteId } }, limit: 1, depth: 0, overrideAccess: true })
    return {
        id: config.id as string | number,
        catalogId,
        sourceCollection: catalogSourceSlug(config.catalogSourceCollection),
        website: websiteBase(site.docs[0]),
        token,
        brand: typeof config.facebookPageName === 'string' ? config.facebookPageName : undefined,
    }
}

export async function pushBatch(
    catalogId: string,
    token: string,
    requests: CatalogBatchRequest[],
): Promise<string | null> {
    const result = await graphPost<{ validation_status?: Array<{ errors?: Array<{ message?: string }> }> }>(
        `/${catalogId}/items_batch`,
        {
            access_token: token,
            // `PRODUCT_ITEM`: Meta no longer accepts `PRODUCT` ("This value of item_type is not currently supported"), so no product was ever sent.
            item_type: CATALOG_ITEM_TYPE,
            allow_upsert: 'true',
            requests: JSON.stringify(requests),
        },
    )
    if (!result.ok) return result.error || 'Meta catalog update failed'
    const messages = (result.data?.validation_status ?? [])
        .flatMap((row) => row.errors ?? [])
        .map((error) => error.message)
        .filter((message): message is string => Boolean(message))
    return messages.length ? messages.join('; ') : null
}

export async function syncCatalogDoc(
    payload: Payload,
    doc: Record<string, unknown>,
    method: 'UPDATE' | 'DELETE',
    collectionSlug: string,
    req?: PayloadRequest,
): Promise<void> {
    const siteId = relationId(doc.site)
    if (siteId == null || doc.id == null) return
    const config = await findCatalogConfig(payload, siteId)
    if (!config || config.sourceCollection !== collectionSlug) return

    const serverUrl = (process.env.PAYLOAD_PUBLIC_SERVER_URL || '').replace(/\/+$/, '')
    const currency = method === 'DELETE' ? undefined : await currencyOfShop(payload, siteId)
    let request: CatalogBatchRequest | null = null
    if (method === 'DELETE') {
        request = deleteRequest(String(doc.id))
    } else if (!config.website) {
        payload.logger.warn(`[MetaCatalog] ${collectionSlug} ${doc.id} was not sent: ${NO_WEBSITE_ADDRESS}`)
        return
    } else {
        const item = toCatalogItem(doc, { website: config.website, serverUrl, currency, brand: config.brand })
        if (item) request = updateRequest(item)
    }
    const error = request ? await pushBatch(config.catalogId, config.token, [request]) : null
    if (error) {
        payload.logger.warn(`[MetaCatalog] ${method} ${collectionSlug} ${doc.id} failed: ${error}`)
    }

    if (relationId(doc.bundle_id) == null) return
    const setError = method === 'DELETE' ? await deleteBundleSet(config, doc.id as string | number) : await saveBundleSet(payload, config, doc, req)
    if (setError) {
        payload.logger.warn(`[MetaCatalog] ${method} product set of ${collectionSlug} ${doc.id} failed: ${setError}`)
    }
}

export async function syncCatalogCollection(
    payload: Payload,
    config: CatalogConfig & { website: string },
    siteId: string | number,
): Promise<CatalogSyncResult> {
    const result: CatalogSyncResult = { synced: 0, skipped: 0, errors: [] }
    const serverUrl = (process.env.PAYLOAD_PUBLIC_SERVER_URL || '').replace(/\/+$/, '')
    let page = 1
    const currency = await currencyOfShop(payload, siteId)

    for (;;) {
        const found = await payload.find({
            collection: asCollectionSlug(config.sourceCollection),
            where: { site: { equals: siteId } },
            limit: 100,
            page,
            depth: 1,
            overrideAccess: true,
        })
        const requests: CatalogBatchRequest[] = []
        for (const doc of found.docs as Array<Record<string, unknown>>) {
            const item = toCatalogItem(doc, {
                website: config.website,
                serverUrl,
                currency,
                brand: config.brand,
            })
            if (!item) {
                result.skipped += 1
                continue
            }
            requests.push(updateRequest(item))
        }

        for (let index = 0; index < requests.length; index += 20) {
            const chunk = requests.slice(index, index + 20)
            const error = await pushBatch(config.catalogId, config.token, chunk)
            if (error) result.errors.push(error)
            else result.synced += chunk.length
        }

        // After the products, so that what a set lists is there.
        for (const doc of found.docs as Array<Record<string, unknown>>) {
            const error = doc.bundle_id == null ? null : await saveBundleSet(payload, config, doc)
            if (error) result.errors.push(error)
        }

        if (!found.hasNextPage) break
        page += 1
    }

    return result
}
