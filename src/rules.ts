import { collectionRules } from 'opscms-sdk'
import type { CollectionRules } from 'opscms-sdk'
import type { CollectionConfig } from 'payload'

/**
 * What the plugin tells the platform about each of its collections (opscms-sdk, `collectionRules`). The platform keeps no list of them.
 *
 * Both are closed to workflows, which is the platform's default: a connection's tokens or Meta's verdict on a message is not something a workflow may write.
 */

type Row = Record<string, unknown> | undefined

/** What the site's pages are served from the connection: whether it is on, and its Pixel. A connection is saved often (a token, a Page chosen), and those saves change nothing a website shows. */
export const pixelOf = (row: Row): string => (row && row.isActive === true && row.pixelEnabled === true && typeof row.pixelId === 'string' ? row.pixelId : '')

const RULES: Record<string, CollectionRules> = {
    // The connection and its tokens: one row per site. A site that has not switched the plugin on is given none of them.
    'meta-config': {
        settings: true,
        // One row per site: the table has no unique index on the site, so the platform keeps the rule.
        onePerSite: true,
        // The Pixel is a tag the site's pages are served, so a Pixel chosen, changed or disconnected refreshes the website.
        refreshesWebsiteWhen: (after, before) => pixelOf(after) !== pixelOf(before),
    },
    // Meta's verdict on each message wording sent for approval. Bookkeeping, written only by the plugin.
    'meta-approvals': { settings: false },
}

/** The collection with the plugin's rules for it. A collection the plugin adds must have an entry above, so that none gets the defaults by being forgotten. */
export function withMetaRules(collection: CollectionConfig): CollectionConfig {
    const rules = RULES[collection.slug]
    if (!rules) throw new Error(`The Meta plugin says nothing about its collection "${collection.slug}" (src/rules.ts).`)
    return collectionRules(collection, rules)
}
