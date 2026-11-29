import type { Payload } from 'payload'

import { asCollectionSlug } from '../types'
import type { SitePixelTag, TagSite } from '../types/pixel'

const PIXEL_ID = /^\d{5,30}$/

/**
 * The Pixel a site's pages load, or null: only for a site whose active Meta connection has a Pixel switched on. A host that holds a plugin's settings back from sites
 * without the plugin answers none for them, so the tag follows the installation.
 */
export async function metaPixelTag(payload: Payload, site: TagSite): Promise<SitePixelTag | null> {
    const found = await payload.find({
        collection: asCollectionSlug('meta-config'),
        where: { and: [{ site: { equals: site.id } }, { isActive: { equals: true } }, { pixelEnabled: { equals: true } }] },
        limit: 1,
        depth: 0,
        overrideAccess: true,
        // The ID alone: this is for a public answer, so no credential is read for it.
        select: { pixelId: true } as never,
    })
    const pixelId = (found.docs[0] as { pixelId?: unknown } | undefined)?.pixelId
    if (typeof pixelId !== 'string' || !PIXEL_ID.test(pixelId)) return null

    const server = (process.env.PAYLOAD_PUBLIC_SERVER_URL || '').replace(/\/+$/, '')
    return {
        id: 'meta-pixel',
        label: 'Meta Pixel',
        provider: 'meta',
        trackingId: pixelId,
        ...(server ? { serverUrl: `${server}/api/meta-events?site=${encodeURIComponent(site.slug)}` } : {}),
        isActive: true,
    }
}
