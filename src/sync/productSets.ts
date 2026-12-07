import type { Payload, PayloadRequest } from 'payload'
import { graphDelete, graphGet, graphPost } from '../utils/metaGraphClient'
import { asCollectionSlug } from '../types'
import { plainText, relationId } from './catalogProduct'

/**
 * A product bundle of the shop (the E-Commerce plugin's `product-bundles`) holds variants, each sold as its own catalogue item. That item goes to Meta like any product
 * (the thing that is bought), and each variant is also a product set holding the products in it: what a shop would otherwise make by hand in Commerce Manager, for an ad
 * or a shop collection to show the contents with.
 *
 * Each set carries a reference made from its catalogue item as its `retailer_id`. The item, not the variant's row: the item stays when a variant is entered again.
 * Only a set with such a reference is changed or deleted, so a set made by hand is never touched.
 */

export interface CatalogTarget {
    catalogId: string
    token: string
}

export const bundleSetReference = (itemId: string | number): string => `bundle-item-${itemId}`

/** The set this plugin made with that reference, if there is one. */
async function findSet({ catalogId, token }: CatalogTarget, reference: string): Promise<{ id?: string; error?: string }> {
    const found = await graphGet<{ data?: Array<{ id: string; retailer_id?: string }> }>(`/${catalogId}/product_sets`, {
        retailer_id: reference,
        fields: 'id,retailer_id',
        limit: '100',
        access_token: token,
    })
    if (!found.ok) return { error: found.error || 'Meta did not list the product sets' }
    // Checked again here: nothing but the set with this reference may ever be written over or removed.
    return { id: found.data?.data?.find((set) => set.retailer_id === reference)?.id }
}

/** The catalog IDs of the products in a variant (the catalogue items' own numbers, as `toCatalogItem` sends them). */
async function productsOfVariant(payload: Payload, bundleId: string | number, variantId: unknown, req?: PayloadRequest): Promise<string[]> {
    // With the request: a bundle being saved is not yet visible outside its own transaction. A search, not findByID: a bundle that is not there (a restore writes its item
    // first) must not be an error, which would undo the save this runs inside.
    const found = await payload.find({ collection: asCollectionSlug('product-bundles'), where: { id: { equals: bundleId } }, limit: 1, depth: 0, overrideAccess: true, req })
    const bundle = found.docs[0] as unknown as { variants?: Array<{ id?: unknown; products?: Array<{ product?: unknown }> }> } | undefined
    const variant = bundle?.variants?.find((one) => String(one.id) === String(variantId))
    return (variant?.products ?? []).flatMap((row) => relationId(row.product) ?? []).map(String)
}

/** Makes the product set of the variant a catalogue item sells, or writes it again. Returns why it could not, or null. */
export async function saveBundleSet(payload: Payload, target: CatalogTarget, item: Record<string, unknown>, req?: PayloadRequest): Promise<string | null> {
    const bundleId = relationId(item.bundle_id)
    const itemId = relationId(item.id)
    if (bundleId == null || itemId == null) return null
    const products = await productsOfVariant(payload, bundleId, item.bundle_variant, req)
    if (products.length === 0) return null
    const reference = bundleSetReference(itemId)
    const found = await findSet(target, reference)
    if (found.error) return found.error
    const set = { name: plainText(item.title).trim(), filter: JSON.stringify({ retailer_id: { is_any: products } }), access_token: target.token }
    const saved = found.id
        ? await graphPost(`/${found.id}`, set)
        : await graphPost(`/${target.catalogId}/product_sets`, { ...set, retailer_id: reference })
    return saved.ok ? null : `product set "${set.name}": ${saved.error || 'Meta did not take it'}`
}

/** Removes the set of a catalogue item that is going. Returns why it could not, or null. */
export async function deleteBundleSet(target: CatalogTarget, itemId: string | number): Promise<string | null> {
    const found = await findSet(target, bundleSetReference(itemId))
    if (found.error) return found.error
    if (!found.id) return null
    const removed = await graphDelete(`/${found.id}`, target.token)
    return removed.ok ? null : removed.error || 'Meta did not delete the product set'
}
