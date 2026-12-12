import type { Endpoint } from 'payload'

import { authorizedConfig } from '../connect/service'
import { decryptCredential, encryptCredentialForSite } from '../utils/credentials'
import { getMetaAppCredentials } from '../utils/metaApp'
import { signOAuthState } from '../utils/oauthState'
import { graphGet, graphPost, GRAPH_API_VERSION } from '../utils/metaGraphClient'
import { asCollectionSlug } from '../types'
import { isAdminOrAbove, serverUrl, callbackRedirectUri, oauthFinished, loadConfig } from '../oauth/connectShared'
import {
    FBE_DEFAULTS, FBE_SYSTEM_TOKEN_SCOPES, appSecretProof, fbeDialogUrl, fbeExternalBusinessId, fbeManageUrl, fbeStateValue,
    readFbeInstall,
} from '../fbe/setup'
import { currencyOfShop } from '../shop'

/**
 * "Set up with Meta": the Pixel and Conversions API through Meta Business Extension. Meta's own window creates or picks the
 * business, the Pixel and the ad account, and takes the owner through Meta's terms, so nothing here creates a Pixel itself.
 *
 *   GET  /api/meta-fbe/start?configId=<id>[&popup=1]   opens Meta's window (back to /api/meta-oauth/callback, told apart by `state`)
 *   GET  /api/meta-fbe/manage?configId=<id>            Meta's page for what was set up
 *   POST /api/meta-fbe/uninstall { configId }          removes the installation at Meta and here
 *
 * Meta lets an app open this window only once it has the `manage_business_extension` permission; until then Meta itself
 * refuses, and its words come back to the panel.
 */

type PayloadRef = Parameters<Endpoint['handler']>[0]['payload']

const siteIdOf = (config: Record<string, unknown>): string | number | null => {
    const site = config.site
    const id = site && typeof site === 'object' ? (site as { id?: unknown }).id : site
    return typeof id === 'string' || typeof id === 'number' ? id : null
}

/** The ID Meta keeps for this site: the stored one, else the one made from the platform address and the site. */
function externalIdFor(config: Record<string, unknown>): string | null {
    if (typeof config.fbeExternalBusinessId === 'string' && config.fbeExternalBusinessId) return config.fbeExternalBusinessId
    const siteId = siteIdOf(config)
    const server = serverUrl()
    if (siteId == null || !server) return null
    return fbeExternalBusinessId(server, siteId)
}

async function siteNameFor(payload: PayloadRef, config: Record<string, unknown>): Promise<string> {
    const siteId = siteIdOf(config)
    if (siteId != null) {
        try {
            const site = await payload.findByID({ collection: 'sites', id: siteId, depth: 0, overrideAccess: true }) as { name?: unknown }
            if (typeof site?.name === 'string' && site.name.trim()) return site.name.trim()
        } catch { /* fall back to the label */ }
    }
    return typeof config.label === 'string' && config.label.trim() ? config.label.trim() : 'Business'
}

/** The shop's currency, for what Meta is told about the business. A lookup that fails does not stop the setup. */
async function siteCurrency(payload: PayloadRef, config: Record<string, unknown>): Promise<string | undefined> {
    const siteId = siteIdOf(config)
    return siteId == null ? undefined : currencyOfShop(payload, siteId).catch(() => undefined)
}

const storedToken = (value: unknown): string => {
    if (typeof value !== 'string' || !value) return ''
    return value.startsWith('enc:') ? decryptCredential(value) : value
}

// ── GET /meta-fbe/start?configId=<id> ──────────────────────────────────────
export const metaFbeStartEndpoint: Endpoint = {
    path: '/meta-fbe/start',
    method: 'get',
    handler: async (req) => {
        if (!isAdminOrAbove(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })
        const configId = req.query?.configId as string | undefined
        if (!configId) return Response.json({ error: 'Missing configId' }, { status: 400 })

        const found = await authorizedConfig(req, configId)
        if (!found.ok) return Response.json({ error: found.error }, { status: found.status })
        const config = found.config

        const appCreds = getMetaAppCredentials()
        if (!appCreds) {
            return Response.json({ error: 'Meta App not configured on this deployment — enter its App ID and secret in Platform Settings.' }, { status: 400 })
        }
        const externalBusinessId = externalIdFor(config)
        if (!externalBusinessId) {
            return Response.json({ error: 'This server does not know its own address (PAYLOAD_PUBLIC_SERVER_URL), so Meta could not send the owner back.' }, { status: 400 })
        }

        const url = fbeDialogUrl({
            graphVersion: GRAPH_API_VERSION,
            appId: appCreds.appId,
            redirectUri: callbackRedirectUri(),
            state: signOAuthState(fbeStateValue(configId)),
            popup: req.query?.popup === '1',
            externalBusinessId,
            businessName: await siteNameFor(req.payload, config),
            timezone: FBE_DEFAULTS.timezone,
            currency: (await siteCurrency(req.payload, config)) || FBE_DEFAULTS.currency,
            pixelId: typeof config.pixelId === 'string' && config.pixelId ? config.pixelId : undefined,
            businessManagerId: typeof config.businessManagerId === 'string' && config.businessManagerId ? config.businessManagerId : undefined,
        })
        return Response.redirect(url, 302)
    },
}

/**
 * The end of the round trip, called by the shared callback once `state` is checked: the code becomes the owner's token, Meta
 * says what was set up, and the business's server token for the Conversions API is asked for.
 */
export async function finishBusinessExtension(payload: PayloadRef, configId: string, code: string): Promise<Response> {
    let config: Record<string, unknown>
    try {
        config = await loadConfig(payload, configId)
    } catch {
        return oauthFinished({ ok: false, error: 'Config not found' })
    }
    const appCreds = getMetaAppCredentials()
    if (!appCreds) {
        return oauthFinished({ ok: false, configId, error: 'Meta App not configured on this deployment — enter its App ID and secret in Platform Settings.' })
    }
    const externalBusinessId = externalIdFor(config)
    if (!externalBusinessId) {
        return oauthFinished({ ok: false, configId, error: 'This server does not know its own address (PAYLOAD_PUBLIC_SERVER_URL).' })
    }

    const exchanged = await graphGet<{ access_token?: string }>('/oauth/access_token', {
        client_id: appCreds.appId,
        client_secret: appCreds.appSecret,
        redirect_uri: callbackRedirectUri(),
        code,
    })
    const userToken = exchanged.data?.access_token
    if (!exchanged.ok || !userToken) {
        return oauthFinished({ ok: false, configId, error: exchanged.error || 'Meta did not give a token for the Business Extension.' })
    }

    const installs = await graphGet('/fbe_business/fbe_installs', {
        fbe_external_business_id: externalBusinessId,
        access_token: userToken,
    })
    if (!installs.ok) {
        payload.logger.warn(`[meta:fbe] reading the installation for config ${configId} failed (${installs.status}): ${installs.error || 'no reason given'}`)
        return oauthFinished({ ok: false, configId, error: installs.error || 'Could not read what Meta set up.' })
    }
    const install = readFbeInstall(installs.data)
    if (!install?.pixelId) {
        return oauthFinished({ ok: false, configId, error: 'Meta finished without a Pixel. Press "Set up with Meta" again and choose or create one.' })
    }

    // The server token: it belongs to the business, not to the person who clicked, and does not expire with their login.
    let systemToken = ''
    let tokenError: string | null = null
    if (install.businessManagerId) {
        const issued = await graphPost<{ access_token?: string }>(`/${install.businessManagerId}/access_token`, {
            app_id: appCreds.appId,
            scope: FBE_SYSTEM_TOKEN_SCOPES,
            access_token: userToken,
            fbe_external_business_id: externalBusinessId,
            appsecret_proof: appSecretProof(userToken, appCreds.appSecret),
        })
        systemToken = issued.data?.access_token ?? ''
        if (!systemToken) tokenError = issued.error || 'Meta did not issue a server token.'
    } else {
        tokenError = 'Meta did not say which business owns the Pixel.'
    }
    if (tokenError) payload.logger.warn(`[meta:fbe] server token for config ${configId} not issued: ${tokenError}`)

    await payload.update({
        collection: asCollectionSlug('meta-config'),
        id: configId,
        data: {
            fbeExternalBusinessId: externalBusinessId,
            pixelId: install.pixelId,
            pixelEnabled: true,
            // A business the Facebook login already chose is kept: its catalog and WhatsApp work with it.
            ...(!config.businessManagerId && install.businessManagerId ? { businessManagerId: install.businessManagerId } : {}),
            ...(systemToken ? { capiAccessToken: await encryptCredentialForSite(payload, config.site, systemToken) } : {}),
        },
        overrideAccess: true,
        context: { skipConnectionTest: true },
    })

    if (tokenError) {
        return oauthFinished({
            ok: false,
            configId,
            error: `The Pixel ${install.pixelId} is saved and the site loads it, but Meta's server token was refused (${tokenError}). Server events use the Facebook login's token until "Set up with Meta" is run again.`,
        })
    }
    return oauthFinished({ ok: true, configId })
}

// ── GET /meta-fbe/manage?configId=<id> ─────────────────────────────────────
export const metaFbeManageEndpoint: Endpoint = {
    path: '/meta-fbe/manage',
    method: 'get',
    handler: async (req) => {
        if (!isAdminOrAbove(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })
        const configId = req.query?.configId as string | undefined
        if (!configId) return Response.json({ error: 'Missing configId' }, { status: 400 })
        const found = await authorizedConfig(req, configId)
        if (!found.ok) return Response.json({ error: found.error }, { status: found.status })
        const config = found.config
        const appCreds = getMetaAppCredentials()
        const externalBusinessId = typeof config.fbeExternalBusinessId === 'string' ? config.fbeExternalBusinessId : ''
        if (!appCreds || !externalBusinessId) return Response.json({ error: 'This site has not been set up with Meta.' }, { status: 400 })
        return Response.redirect(fbeManageUrl(appCreds.appId, externalBusinessId), 302)
    },
}
