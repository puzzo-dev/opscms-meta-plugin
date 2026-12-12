import type { Endpoint } from 'payload'
import { authorizedConfig } from '../connect/service'
import { configIdFromFbeState } from '../fbe/setup'
import { callbackRedirectUri, isAdminOrAbove, loadConfig, oauthFinished } from '../oauth/connectShared'
import { asCollectionSlug } from '../types'
import { encryptCredentialForSite } from '../utils/credentials'
import { getMetaAppCredentials } from '../utils/metaApp'
import { GRAPH_API_VERSION, graphGet } from '../utils/metaGraphClient'
import { signOAuthState, verifyOAuthState } from '../utils/oauthState'
import { finishBusinessExtension } from './metaBusinessExtension'

/**
 * Meta Business Login connect flow — same idea as the official "Meta for
 * WordPress" plugin's connector: pick a Facebook Page you manage, auto-detect
 * its linked Instagram Business account, then select or create a Pixel.
 *
 * Scopes requested: business_management, pages_show_list, pages_read_engagement,
 * instagram_basic, ads_management, catalog_management,
 * whatsapp_business_management, whatsapp_business_messaging. Trim this list if a deployment's Meta App
 * review doesn't cover all of them — Meta will simply omit ungranted
 * permissions from the resulting token rather than failing the whole flow.
 *
 * IMPORTANT: these endpoints implement Meta's documented Graph API contracts
 * (OAuth dialog, token exchange, /me/accounts, owned_pixels, adspixels) as of
 * API version v21.0, but have not been exercised against a real Meta App —
 * doing so requires a live App ID/Secret and a browser to complete the OAuth
 * consent screen, neither of which exist in this environment. Do a manual
 * test connect before relying on this in production, and check Meta's current
 * API version if anything here returns a deprecation error.
 */

const OAUTH_SCOPES = [
    'business_management',
    'pages_show_list',
    'pages_read_engagement',
    'instagram_basic',
    'ads_management',
    'catalog_management',
    'whatsapp_business_management',
    'whatsapp_business_messaging',
].join(',')

// ── GET /meta-oauth/start?configId=<id> ────────────────────────────────────
export const metaOAuthStartEndpoint: Endpoint = {
    path: '/meta-oauth/start',
    method: 'get',
    handler: async (req) => {
        if (!isAdminOrAbove(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })

        const configId = req.query?.configId as string | undefined
        if (!configId) return Response.json({ error: 'Missing configId' }, { status: 400 })

        const found = await authorizedConfig(req, configId)
        if (!found.ok) return Response.json({ error: found.error }, { status: found.status })

        const appCreds = getMetaAppCredentials()
        if (!appCreds) {
            return Response.json({ error: 'Meta App not configured on this deployment — enter its App ID and secret in Platform Settings.' }, { status: 400 })
        }

        const state = signOAuthState(configId)
        const params = new URLSearchParams({
            client_id: appCreds.appId,
            redirect_uri: callbackRedirectUri(),
            state,
            scope: OAUTH_SCOPES,
            response_type: 'code',
        })
        if (req.query?.popup === '1') params.set('display', 'popup')

        return Response.redirect(`https://www.facebook.com/${GRAPH_API_VERSION}/dialog/oauth?${params}`, 302)
    },
}

// ── GET /meta-oauth/callback?code=&state= ──────────────────────────────────
export const metaOAuthCallbackEndpoint: Endpoint = {
    path: '/meta-oauth/callback',
    method: 'get',
    handler: async (req) => {
        const code = req.query?.code as string | undefined
        const state = req.query?.state as string | undefined
        const oauthError = req.query?.error_description as string | undefined

        if (oauthError) {
            return oauthFinished({ ok: false, error: oauthError })
        }
        if (!code || !state) {
            return oauthFinished({ ok: false, error: 'Missing code or state' })
        }

        const stateValue = verifyOAuthState(state)
        if (!stateValue) {
            return oauthFinished({ ok: false, error: 'Invalid or expired connect request — try again' })
        }
        // The Business Extension comes back to this same address (one redirect URI in the Meta app); its state says so.
        const fbeConfigId = configIdFromFbeState(stateValue)
        if (fbeConfigId) return finishBusinessExtension(req.payload, fbeConfigId, code)
        const configId = stateValue

        let config: Record<string, unknown>
        try {
            config = await loadConfig(req.payload, configId)
        } catch {
            return oauthFinished({ ok: false, error: 'Config not found' })
        }

        const appCreds = getMetaAppCredentials()
        if (!appCreds) {
            return oauthFinished({ ok: false, configId, error: 'Meta App not configured on this deployment — enter its App ID and secret in Platform Settings.' })
        }

        // Step 1: code -> short-lived user access token
        const shortLived = await graphGet<{ access_token?: string }>('/oauth/access_token', {
            client_id: appCreds.appId,
            client_secret: appCreds.appSecret,
            redirect_uri: callbackRedirectUri(),
            code,
        })
        if (!shortLived.ok || !shortLived.data?.access_token) {
            return oauthFinished({ ok: false, configId, error: shortLived.error || 'Token exchange failed' })
        }

        // Step 2: short-lived -> long-lived user access token (~60 days, refreshed on next connect)
        const longLived = await graphGet<{ access_token?: string }>('/oauth/access_token', {
            grant_type: 'fb_exchange_token',
            client_id: appCreds.appId,
            client_secret: appCreds.appSecret,
            fb_exchange_token: shortLived.data.access_token,
        })
        if (!longLived.ok || !longLived.data?.access_token) {
            return oauthFinished({ ok: false, configId, error: longLived.error || 'Long-lived token exchange failed' })
        }

        // connectionStatus intentionally NOT set to 'connected' here — that
        // conflates "the OAuth handshake with Meta succeeded" with "this
        // site has a working Page/Pixel connection". accessToken (the field
        // getMetaCredentials()/sendConversionEvent()/the Catalog feed
        // actually read) has no value yet at this point — it's only set
        // once a Page is chosen, in metaOAuthSelectPageEndpoint below. Until
        // then this collection-list status field should not claim the
        // config is usable.
        await req.payload.update({
            collection: asCollectionSlug('meta-config'),
            id: configId,
            data: {
                authMethod: 'oauth',
                oauthUserAccessToken: await encryptCredentialForSite(req.payload, config.site, longLived.data.access_token),
            },
            overrideAccess: true,
            context: { skipConnectionTest: true },
        })

        return oauthFinished({ ok: true, configId })
    },
}
