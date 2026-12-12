import type { Endpoint, PayloadRequest } from 'payload'
import { decryptCredential } from './credentials'
import { asCollectionSlug, type MetaCredentials } from '../types'

/**
 * Resolve a site's active Meta credentials from the meta-config collection.
 * Mirrors opscms-erpnext-plugin's getCredentials() exactly: per-site lookup
 * (never falls back to another site's config — that would leak data across
 * tenants), decrypts the masking-safety-net way (re-decrypt if an "enc:"
 * prefix leaked through afterRead), fails closed on any inconsistency.
 */
export async function getMetaCredentials(
    payload: Parameters<Endpoint['handler']>[0]['payload'],
    siteSlug?: string | null,
    _req?: PayloadRequest,
): Promise<MetaCredentials | null> {
    const isMasked = (v: string) => v.includes('•')

    /**
     * The credentials for one config. With only the Business Extension's token (no live Page token) they are for the Pixel
     * alone: the catalog and WhatsApp need the Facebook login's token, so they are left out rather than tried with the wrong one.
     */
    const credsFrom = (cfg: Record<string, unknown>, accessToken: string, conversionsToken: string | undefined): MetaCredentials => {
        const pixelOnly = Boolean(conversionsToken) && accessToken === conversionsToken
        return {
            accessToken,
            ...(conversionsToken ? { conversionsToken } : {}),
            businessManagerId: (cfg.businessManagerId as string) || undefined,
            pixelId: (cfg.pixelEnabled && cfg.pixelId) ? (cfg.pixelId as string) : undefined,
            catalogId: (!pixelOnly && cfg.catalogEnabled && cfg.catalogId) ? (cfg.catalogId as string) : undefined,
            whatsappPhoneNumberId: (!pixelOnly && cfg.whatsappEnabled && cfg.whatsappPhoneNumberId) ? (cfg.whatsappPhoneNumberId as string) : undefined,
            whatsappBusinessAccountId: (!pixelOnly && cfg.whatsappEnabled && cfg.whatsappBusinessAccountId) ? (cfg.whatsappBusinessAccountId as string) : undefined,
        }
    }

    /** A stored token as plain text, or '' when there is none or masking leaked through (logged: that is a framework fault). */
    const readToken = (cfg: Record<string, unknown>, field: 'accessToken' | 'capiAccessToken'): string => {
        const raw = cfg[field]
        if (typeof raw !== 'string' || !raw) return ''
        if (isMasked(raw)) {
            payload.logger.error(
                `[MetaCredentials] Credential masking leaked through for config ${cfg.id} (${field}). ` +
                `This indicates a Payload framework bug. Failing closed — do NOT fall back to raw SQL.`,
            )
            return ''
        }
        const token = raw.startsWith('enc:') ? decryptCredential(raw) : raw
        return token && !isMasked(token) ? token : ''
    }

    const buildCreds = (cfg: Record<string, unknown>): MetaCredentials | null => {
        // The Business Extension's server token does not expire like a Page token, so a site set up that way keeps its
        // Conversions API when the Facebook login's Page token runs out (or when there never was one).
        const conversionsToken = readToken(cfg, 'capiAccessToken')
        const rawToken = cfg.accessToken as string
        if (!rawToken) return conversionsToken ? credsFrom(cfg, conversionsToken, conversionsToken) : null

        // Meta's long-lived Page tokens have no refresh_token grant — past
        // oauthExpiresAt (~60 days from Connect, tracked since this fix) the
        // token is dead. Previously nothing ever checked this: API calls
        // would just start failing with an upstream OAuthException while
        // connectionStatus kept showing "Connected" indefinitely (the only
        // other code that re-tests it, testMetaConnection, explicitly skips
        // re-testing once already connected). Fail closed here and mark the
        // config disconnected so the failure is visible in the admin UI.
        const expiresAt = cfg.oauthExpiresAt as string | undefined
        if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
            // Written once: with a Business Extension token the Pixel keeps sending, and each page view would write it again.
            if (cfg.connectionStatus !== 'disconnected') {
                payload.logger.warn(`[MetaCredentials] accessToken expired for config ${cfg.id} — marking disconnected.`)
            }
            if (cfg.connectionStatus !== 'disconnected') payload.update({
                collection: asCollectionSlug('meta-config'),
                id: cfg.id as string | number,
                data: { connectionStatus: 'disconnected' },
                overrideAccess: true,
                context: { skipConnectionTest: true },
            }).catch((err) => payload.logger.warn(`[MetaCredentials] Failed to mark config ${cfg.id} disconnected: ${err}`))
            return conversionsToken ? credsFrom(cfg, conversionsToken, conversionsToken) : null
        }

        const accessToken = readToken(cfg, 'accessToken')
        if (!accessToken) return conversionsToken ? credsFrom(cfg, conversionsToken, conversionsToken) : null
        return credsFrom(cfg, accessToken, conversionsToken || undefined)
    }

    if (!siteSlug) return null

    const sites = await payload.find({
        collection: 'sites',
        where: { slug: { equals: siteSlug } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
    })
    if (sites.totalDocs === 0) return null

    const configs = await payload.find({
        collection: asCollectionSlug('meta-config'),
        where: { site: { equals: sites.docs[0].id }, isActive: { equals: true } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
        context: { preventMasking: true },
    })
    if (configs.totalDocs === 0) return null

    return buildCreds(configs.docs[0] as Record<string, unknown>)
}
