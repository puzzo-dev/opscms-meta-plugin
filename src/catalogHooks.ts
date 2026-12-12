import type { CollectionConfig } from 'payload'

import { COMMERCE_COLLECTION } from './sync/catalogProduct'
import { syncCatalogDoc } from './sync/catalogSync'

/**
 * A product saved in the shop's catalogue goes to the site's Meta catalogue, and one deleted is removed. The shop promises the fields it reads
 * (`CatalogueItemView` in the shop's capability types). A failure is logged and never stops the save.
 */
export function attachCommerceCatalogSync(collection: CollectionConfig): CollectionConfig {
    if (collection.slug !== COMMERCE_COLLECTION) return collection
    const slug = collection.slug
    return {
        ...collection,
        hooks: {
            ...collection.hooks,
            afterChange: [
                ...(collection.hooks?.afterChange || []),
                async ({ doc, req }) => {
                    if (req.context?.skipMetaCatalogSync) return doc
                    if ((doc as { _status?: string })._status === 'draft') return doc
                    try {
                        await syncCatalogDoc(req.payload, doc as Record<string, unknown>, 'UPDATE', slug, req)
                    } catch (err) {
                        req.payload.logger.warn(`[MetaCatalog] save sync failed: ${err}`)
                    }
                    return doc
                },
            ],
            afterDelete: [
                ...(collection.hooks?.afterDelete || []),
                async ({ doc, req }) => {
                    if (!doc) return
                    try {
                        await syncCatalogDoc(req.payload, doc as Record<string, unknown>, 'DELETE', slug)
                    } catch (err) {
                        req.payload.logger.warn(`[MetaCatalog] delete sync failed: ${err}`)
                    }
                },
            ],
        },
    }
}