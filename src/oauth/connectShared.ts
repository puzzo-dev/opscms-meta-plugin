import type { Endpoint } from 'payload'

import { getUserWithRole, asCollectionSlug } from '../types'
import { oauthPopupResponse } from './popupResult'

/** Who may connect a site to Meta: the same roles for the Facebook login and the Business Extension. */
export function isAdminOrAbove(req: { user?: unknown }): boolean {
    const role = getUserWithRole(req.user)?.role
    return role === 'super-admin' || role === 'admin' || role === 'editor'
}

export function serverUrl(): string {
    return (process.env.PAYLOAD_PUBLIC_SERVER_URL || '').replace(/\/+$/, '')
}

/** The one address Meta sends both flows back to (the `state` tells them apart), registered in the Meta app's Facebook Login settings. */
export function callbackRedirectUri(): string {
    return `${serverUrl()}/api/meta-oauth/callback`
}

/** What the popup (or the page, without one) shows when a Meta round trip ends: back to the site's Meta settings. */
export function oauthFinished(args: { ok: boolean; error?: string; configId?: string }): Response {
    const adminBase = `${serverUrl()}/admin/collections/meta-config`
    const nextPath = args.configId ? `${adminBase}/${args.configId}` : adminBase
    const params = new URLSearchParams()
    if (args.ok) params.set('meta_oauth_success', '1')
    if (args.error) params.set('meta_oauth_error', args.error)
    const nextUrl = params.size ? `${nextPath}?${params}` : nextPath
    return oauthPopupResponse({ ok: args.ok, error: args.error ?? null, nextUrl })
}

/** One site's Meta settings with the stored values unmasked (server use only). */
export async function loadConfig(payload: Parameters<Endpoint['handler']>[0]['payload'], configId: string) {
    return (await payload.findByID({
        collection: asCollectionSlug('meta-config'),
        id: configId,
        depth: 0,
        overrideAccess: true,
        context: { preventMasking: true },
    })) as Record<string, unknown>
}
