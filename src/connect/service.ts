import { platform } from 'opscms-sdk'
import type { Payload, PayloadRequest } from 'payload'

import { platformHost } from '../host'
import { clearedMetaUserConnection } from '../oauth/clearedConnection'
import { relationId } from '../sync/catalogProduct'
import { catalogSourceSlug } from '../sync/catalogProduct'
import { findCatalogConfig, syncCatalogCollection, tokenForCatalog } from '../sync/catalogSync'
import { syncAllTemplatesForSite } from '../templates/sync'
import { asCollectionSlug } from '../types'
import { decryptCredential, encryptCredentialForSite } from '../utils/credentials'
import { graphGet, graphPost, graphDelete, PIXEL_TERMS_SUBCODE, pixelTermsUrl } from '../utils/metaGraphClient'
import { listBusinesses, type MetaBusiness } from '../utils/metaBusinesses'
import { subscribeWabaToApp, unsubscribeWabaFromApp } from '../utils/wabaSubscription'
import { NO_WEBSITE_ADDRESS } from '../sync/catalogProduct'
import { clearedBusinessExtension } from '../fbe/setup'

/**
 * What a person does to a site's Meta connection from its page: the steps after Facebook login (choose the Page, the catalogue, the Pixel and the WhatsApp number),
 * and Disconnect. The screens (`screens/`) call these. Each takes the connection's id and says whether the person may act on it: the site the connection belongs
 * to must be one of theirs.
 */

export type Failure = { ok: false; error: string; status: number; termsUrl?: string }
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export type Outcome<T = {}> = ({ ok: true } & T) | Failure
const fail = (error: string, status = 400, extra: { termsUrl?: string } = {}): Failure => ({ ok: false, error, status, ...extra })

export type Config = Record<string, unknown>

export const siteIdOf = (config: Config): string | number | null => {
    const id = relationId(config.site)
    return id === undefined ? null : id
}

/** The connection with its tokens readable (server use only), or a failure when it is not there or the person has no right to it. */
export async function authorizedConfig(req: PayloadRequest, configId: unknown): Promise<Outcome<{ config: Config }>> {
    if (typeof configId !== 'string' && typeof configId !== 'number') return fail('Save the document first.')
    let config: Config
    try {
        config = (await req.payload.findByID({
            collection: asCollectionSlug('meta-config'),
            id: configId,
            depth: 0,
            overrideAccess: true,
            context: { preventMasking: true },
        })) as Config
    } catch {
        return fail('Config not found', 404)
    }
    if (!(await platform().tenancy.userMayAccessSite(req, siteIdOf(config)))) return fail('Forbidden', 403)
    return { ok: true, config }
}

const update = (payload: Payload, id: string | number, data: Record<string, unknown>) =>
    payload.update({ collection: asCollectionSlug('meta-config'), id, data, overrideAccess: true, context: { skipConnectionTest: true } })

/** The token of the Facebook login itself (not the Page's), decrypted. */
function loginToken(config: Config): string {
    return typeof config.oauthUserAccessToken === 'string' ? decryptCredential(config.oauthUserAccessToken) : ''
}

// ── The Facebook login: the person, the Pages ────────────────────────────

export async function facebookName(config: Config): Promise<string | null> {
    const token = loginToken(config)
    if (!token) return null
    const me = await graphGet<{ name?: string }>('/me', { fields: 'id,name', access_token: token })
    return me.ok ? me.data?.name ?? null : null
}

export interface PageOption { id: string; name: string }

export async function listPages(config: Config): Promise<Outcome<{ pages: PageOption[] }>> {
    const token = loginToken(config)
    if (!token) return fail('Not connected: log in with Facebook first.')
    const result = await graphGet<{ data?: PageOption[] }>('/me/accounts', { fields: 'id,name', access_token: token, limit: '100' })
    if (!result.ok) return fail(result.error || 'Meta did not list the Pages.', 424)
    return { ok: true, pages: result.data?.data ?? [] }
}

export async function selectPage(req: PayloadRequest, config: Config, pageId: string): Promise<Outcome> {
    const token = loginToken(config)
    if (!token) return fail('Not connected: log in with Facebook first.')
    // The Page's own token is read here again, never taken from the browser.
    const pages = await graphGet<{ data?: Array<{ id: string; name: string; access_token?: string }> }>('/me/accounts', { fields: 'id,name,access_token', access_token: token, limit: '100' })
    if (!pages.ok) return fail(pages.error || 'Meta did not list the Pages.', 424)
    const page = (pages.data?.data ?? []).find((one) => one.id === pageId)
    if (!page?.access_token) return fail('Page not found or not accessible with the current connection', 404)

    const ig = await graphGet<{ instagram_business_account?: { id: string; username?: string } }>(`/${pageId}`, { fields: 'instagram_business_account{id,username}', access_token: page.access_token })
    const instagram = ig.ok ? ig.data?.instagram_business_account : undefined
    // A Page token made from a long-lived login lasts about 60 days and Meta has no way to renew it. The estimate is kept so that an expired one is seen.
    const oauthExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString()
    await update(req.payload, config.id as string | number, {
        facebookPageId: page.id,
        facebookPageName: page.name,
        accessToken: await encryptCredentialForSite(req.payload, config.site, page.access_token),
        instagramBusinessAccountId: instagram?.id || null,
        instagramUsername: instagram?.username || null,
        oauthExpiresAt,
        connectionStatus: 'connected',
    })
    return { ok: true }
}

export async function disconnect(req: PayloadRequest, config: Config): Promise<Outcome<{ cleared: Record<string, unknown> }>> {
    // Meta stops sending this business account's events here before the token that allows it is cleared. A failure must not stop the person disconnecting.
    const wabaId = typeof config.whatsappBusinessAccountId === 'string' ? config.whatsappBusinessAccountId : ''
    const token = tokenForCatalog(config)
    if (wabaId && token) {
        const removed = await unsubscribeWabaFromApp(token, wabaId)
        if (!removed.ok) req.payload.logger.warn(`[meta:oauth] could not unsubscribe ${wabaId} on disconnect: ${removed.error}`)
    }
    // A Pixel set up with "Set up with Meta" is not the Facebook login's: it stays, with the business that owns it.
    const cleared = clearedMetaUserConnection({ keepPixel: Boolean(config.fbeExternalBusinessId) })
    await update(req.payload, config.id as string | number, cleared)
    return { ok: true, cleared }
}

// ── Catalogues, Pixels, WhatsApp numbers ─────────────────────────────────

export interface CatalogOption { id: string; name: string; businessId: string; businessName: string }
export interface PixelOption { id: string; name: string; businessId: string }
export interface NumberOption { id: string; displayPhone: string; verifiedName: string; wabaId: string; wabaName: string }

export async function businessesOf(config: Config): Promise<Outcome<{ businesses: MetaBusiness[] }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Connect this site with Facebook first.')
    const listed = await listBusinesses(token, config.businessManagerId)
    return listed.ok ? { ok: true, businesses: listed.businesses } : fail(listed.error, 424)
}

export async function listCatalogs(config: Config): Promise<Outcome<{ catalogs: CatalogOption[]; businesses: MetaBusiness[] }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Connect this site with Facebook before choosing a catalog.')
    const businesses = await listBusinesses(token, config.businessManagerId)
    if (!businesses.ok) return fail(businesses.error, 424)
    const catalogs: CatalogOption[] = []
    for (const business of businesses.businesses) {
        const owned = await graphGet<{ data?: Array<{ id: string; name?: string }> }>(`/${business.id}/owned_product_catalogs`, { fields: 'id,name', access_token: token, limit: '50' })
        if (!owned.ok) continue
        for (const catalog of owned.data?.data ?? []) catalogs.push({ id: catalog.id, name: catalog.name || catalog.id, businessId: business.id, businessName: business.name || business.id })
    }
    return { ok: true, catalogs, businesses: businesses.businesses }
}

export async function selectCatalog(req: PayloadRequest, config: Config, catalog: { id: string; businessId?: string }): Promise<Outcome> {
    await update(req.payload, config.id as string | number, {
        catalogEnabled: true,
        catalogId: catalog.id,
        catalogSourceCollection: catalogSourceSlug(config.catalogSourceCollection),
        ...(catalog.businessId ? { businessManagerId: catalog.businessId } : {}),
    })
    return { ok: true }
}

export async function createCatalog(req: PayloadRequest, config: Config, name: string, businessId?: string): Promise<Outcome<{ catalogId: string }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Connect this site with Facebook before creating a catalog.')
    const businesses = await listBusinesses(token, businessId || config.businessManagerId)
    if (!businesses.ok) return fail(businesses.error, 424)
    const business = businesses.businesses.find((one) => one.id === businessId) || businesses.businesses[0]
    if (!business) return fail('This Facebook login has no Business Manager to own a catalog.')
    const created = await graphPost<{ id?: string }>(`/${business.id}/owned_product_catalogs`, { name, access_token: token })
    if (!created.ok || !created.data?.id) return fail(created.error || 'Catalog creation failed', 424)
    await selectCatalog(req, config, { id: created.data.id, businessId: business.id })
    return { ok: true, catalogId: created.data.id }
}

export async function syncCatalog(req: PayloadRequest, config: Config): Promise<Outcome<{ synced: number; skipped: number; errors: string[] }>> {
    if (!config.catalogEnabled) return fail('Turn on Commerce Catalog and choose a catalog first.')
    const siteId = siteIdOf(config)
    if (siteId == null) return fail('This Meta connection has no site.')
    const ready = await findCatalogConfig(req.payload, siteId)
    if (!ready) return fail('Connect with Facebook and choose a catalog before syncing products.')
    if (!ready.website) return fail(NO_WEBSITE_ADDRESS)
    const result = await syncCatalogCollection(req.payload, { ...ready, website: ready.website }, siteId)
    return { ok: true, ...result }
}

export async function listPixels(config: Config): Promise<Outcome<{ pixels: PixelOption[]; businesses: MetaBusiness[] }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Not connected')
    const businesses = await listBusinesses(token, config.businessManagerId)
    if (!businesses.ok) return fail(businesses.error, 424)
    const pixels: PixelOption[] = []
    for (const business of businesses.businesses) {
        const result = await graphGet<{ data?: Array<{ id: string; name?: string }> }>(`/${business.id}/owned_pixels`, { fields: 'id,name', access_token: token, limit: '100' })
        if (!result.ok) continue
        for (const pixel of result.data?.data ?? []) pixels.push({ id: pixel.id, name: pixel.name || pixel.id, businessId: business.id })
    }
    return { ok: true, pixels, businesses: businesses.businesses }
}

export async function selectPixel(req: PayloadRequest, config: Config, pixelId: string, businessId?: string): Promise<Outcome<{ name: string }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Not connected')
    const pixel = await graphGet<{ id?: string; name?: string }>(`/${pixelId}`, { fields: 'id,name', access_token: token })
    if (!pixel.ok || !pixel.data?.id) return fail(pixel.error || 'That Pixel is not on this Facebook login.', 404)
    await update(req.payload, config.id as string | number, {
        pixelId: pixel.data.id,
        pixelEnabled: true,
        ...(businessId && /^\d{1,25}$/.test(businessId) ? { businessManagerId: businessId } : {}),
    })
    return { ok: true, name: pixel.data.name || pixel.data.id }
}

export async function createPixel(req: PayloadRequest, config: Config, name: string, businessId?: string): Promise<Outcome<{ pixelId: string }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Not connected')
    const businesses = await listBusinesses(token, businessId || config.businessManagerId)
    if (!businesses.ok) return fail(businesses.error, 424)
    const business = businesses.businesses.find((one) => one.id === businessId) || businesses.businesses[0]
    if (!business) return fail('This Facebook login has no Business Manager to own a Pixel.')
    const result = await graphPost<{ id?: string }>(`/${business.id}/adspixels`, { name, access_token: token })
    if (!result.ok || !result.data?.id) {
        req.payload.logger.warn(`[meta:pixel] creating a Pixel on business ${business.id} failed (${result.status}${result.subcode ? `, ${result.subcode}` : ''}): ${result.error || 'no reason given'}`)
        // The business has not accepted Meta's Pixel terms: only a person can, on a Meta page.
        if (result.subcode === PIXEL_TERMS_SUBCODE) return fail(result.error || 'Meta needs the Pixel terms accepted first.', 424, { termsUrl: pixelTermsUrl(business.id) })
        return fail(result.error || 'Pixel creation failed', 424)
    }
    await update(req.payload, config.id as string | number, { pixelId: result.data.id, pixelEnabled: true, businessManagerId: business.id })
    return { ok: true, pixelId: result.data.id }
}

interface GraphPhone { id?: string; display_phone_number?: string; verified_name?: string }

export function phonesFromWaba(waba: { id: string; name?: string }, phones: GraphPhone[]): NumberOption[] {
    const options: NumberOption[] = []
    for (const phone of phones) {
        if (!phone.id) continue
        options.push({ id: phone.id, displayPhone: phone.display_phone_number || phone.id, verifiedName: phone.verified_name || '', wabaId: waba.id, wabaName: waba.name || waba.id })
    }
    return options
}

export async function listNumbers(config: Config): Promise<Outcome<{ numbers: NumberOption[] }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Connect this site with Facebook before choosing a WhatsApp number.')
    const businesses = await listBusinesses(token, config.businessManagerId)
    if (!businesses.ok) return fail(businesses.error, 424)
    const numbers: NumberOption[] = []
    const seen = new Set<string>()
    for (const business of businesses.businesses) {
        for (const edge of ['owned_whatsapp_business_accounts', 'client_whatsapp_business_accounts'] as const) {
            const accounts = await graphGet<{ data?: Array<{ id: string; name?: string }> }>(`/${business.id}/${edge}`, { fields: 'id,name', access_token: token, limit: '25' })
            if (!accounts.ok) continue
            for (const waba of accounts.data?.data ?? []) {
                const phones = await graphGet<{ data?: GraphPhone[] }>(`/${waba.id}/phone_numbers`, { fields: 'id,display_phone_number,verified_name', access_token: token, limit: '25' })
                if (!phones.ok) continue
                for (const option of phonesFromWaba(waba, phones.data?.data ?? [])) {
                    if (seen.has(option.id)) continue
                    seen.add(option.id)
                    numbers.push(option)
                }
            }
        }
    }
    return { ok: true, numbers }
}

export async function selectNumber(req: PayloadRequest, config: Config, phoneNumberId: string): Promise<Outcome<{ displayPhone: string; webhookWarning?: string }>> {
    const token = tokenForCatalog(config)
    if (!token) return fail('Connect this site with Facebook first.')
    const listed = await listNumbers(config)
    if (!listed.ok) return listed
    const chosen = listed.numbers.find((number) => number.id === phoneNumberId)
    if (!chosen) return fail('That WhatsApp number is not on this Facebook login.', 404)
    await update(req.payload, config.id as string | number, { whatsappEnabled: true, whatsappPhoneNumberId: chosen.id, whatsappBusinessAccountId: chosen.wabaId })
    const subscription = await subscribeWabaToApp(token, chosen.wabaId)
    if (!subscription.ok) req.payload.logger.warn(`[meta:whatsapp] could not subscribe ${chosen.wabaId} to the app: ${subscription.error}`)
    const siteId = siteIdOf(config)
    if (siteId != null) {
        // The messages the site sends are submitted to Meta for review once the number is chosen.
        setTimeout(() => {
            syncAllTemplatesForSite({ payload: req.payload, req, host: platformHost() }, siteId).catch((err: unknown) =>
                req.payload.logger.error(`[meta:templates] submitting a new site's templates failed: ${err}`))
        }, 2000)
    }
    return { ok: true, displayPhone: chosen.displayPhone, ...(subscription.ok ? {} : { webhookWarning: subscription.error }) }
}

// ── Set up with Meta ─────────────────────────────────────────────────────

export async function uninstallBusinessExtension(req: PayloadRequest, config: Config): Promise<Outcome<{ warning: string | null }>> {
    const externalBusinessId = typeof config.fbeExternalBusinessId === 'string' ? config.fbeExternalBusinessId : ''
    if (!externalBusinessId) return fail('This site has not been set up with Meta.')
    let warning: string | null = null
    const token = typeof config.capiAccessToken === 'string' ? decryptCredential(config.capiAccessToken) : ''
    if (token) {
        const removed = await graphDelete(`/fbe_business/fbe_installs?${new URLSearchParams({ fbe_external_business_id: externalBusinessId })}`, token)
        if (!removed.ok) {
            warning = `Meta did not confirm the removal (${removed.error || removed.status}). If it still lists this connection, remove it in Meta Business Suite.`
            req.payload.logger.warn(`[meta:fbe] uninstall for config ${String(config.id)} not confirmed: ${removed.error || removed.status}`)
        }
    } else {
        warning = 'There was no Meta token to remove the connection with. If Meta still lists it, remove it in Meta Business Suite.'
    }
    await update(req.payload, config.id as string | number, clearedBusinessExtension())
    return { ok: true, warning }
}
