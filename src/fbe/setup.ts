import { createHmac } from 'crypto'

/**
 * Meta Business Extension (MBE, also called FBE): Meta's own window in which a business owner creates or chooses their
 * business, Pixel and ad account, and accepts Meta's terms. The plugin opens it, Meta sends the owner back with a code, and
 * the plugin reads what was set up from `fbe_business/fbe_installs`. These helpers hold no state and call nobody.
 *
 * Meta's documentation: https://developers.facebook.com/docs/facebook-business-extension/fbe/get-started/pixel-capi-onboarding/
 */

/** What the Business Extension window asks the owner to allow. `manage_business_extension` is the one Meta allows per app. */
export const FBE_SCOPES = ['manage_business_extension', 'ads_management', 'ads_read', 'pages_read_engagement'].join(',')

/** What the server token for the Conversions API may do. */
export const FBE_SYSTEM_TOKEN_SCOPES = ['manage_business_extension', 'ads_management'].join(',')

/** The default business details Meta requires. The currency is the site's shop's, and is not defaulted. */
export const FBE_DEFAULTS = { timezone: 'Africa/Lagos' } as const

/** The prefix the signed `state` carries for a Business Extension round trip, so the one callback address serves both flows. */
const STATE_PREFIX = 'fbe-'

export interface BusinessExtensionOptions {
    /** A timezone from Meta's list, e.g. `Africa/Lagos`. */
    timezone?: string
    /** A three-letter currency code, e.g. `NGN`. */
    currency?: string
}

/**
 * The business's ID in this platform, as Meta keeps it: one per site per platform address, so a development server and
 * production on the same Meta app never share an installation.
 */
export function fbeExternalBusinessId(serverUrl: string, siteId: string | number): string {
    let host = 'opscms'
    try {
        host = new URL(serverUrl).host || host
    } catch { /* keep the default */ }
    const safeHost = host.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    return `opscms-${safeHost}-site-${siteId}`
}

/** The value signed into `state` for a Business Extension round trip. */
export function fbeStateValue(configId: string | number): string {
    return `${STATE_PREFIX}${configId}`
}

/** The config ID when a verified `state` value is a Business Extension one, else null. */
export function configIdFromFbeState(value: string): string | null {
    if (!value.startsWith(STATE_PREFIX)) return null
    const configId = value.slice(STATE_PREFIX.length)
    return configId ? configId : null
}

export interface FbeDialogInput {
    graphVersion: string
    appId: string
    redirectUri: string
    state: string
    popup: boolean
    externalBusinessId: string
    businessName: string
    timezone: string
    /** The currency of the site's shop. Left out of what Meta is told when the site has no shop. */
    currency?: string
    /** A Pixel the site already has: Meta offers it first. */
    pixelId?: string
    /** A business the site is already connected to: Meta offers it first. */
    businessManagerId?: string
}

/** Meta's `extras`: what the window sets up (a Pixel with the Conversions API) and for which business. */
export function fbeExtras(input: Pick<FbeDialogInput, 'externalBusinessId' | 'businessName' | 'timezone' | 'currency' | 'pixelId' | 'businessManagerId'>): Record<string, unknown> {
    const setup: Record<string, string> = {
        external_business_id: input.externalBusinessId,
        timezone: input.timezone,
        ...(input.currency ? { currency: input.currency } : {}),
        business_vertical: 'ECOMMERCE',
        channel: 'CONVERSIONS_API',
    }
    if (input.pixelId) setup.pixel_id = input.pixelId
    if (input.businessManagerId) setup.business_manager_id = input.businessManagerId
    return {
        setup,
        business_config: { business: { name: input.businessName } },
        repeat: false,
    }
}

/** The address of Meta's Business Extension window. */
export function fbeDialogUrl(input: FbeDialogInput): string {
    const params = new URLSearchParams({
        client_id: input.appId,
        redirect_uri: input.redirectUri,
        state: input.state,
        scope: FBE_SCOPES,
        response_type: 'code',
        display: input.popup ? 'popup' : 'page',
        extras: JSON.stringify(fbeExtras(input)),
    })
    return `https://www.facebook.com/${input.graphVersion}/dialog/oauth?${params}`
}

/** Meta's page where the owner changes or removes what the Business Extension set up. */
export function fbeManageUrl(appId: string, externalBusinessId: string): string {
    const params = new URLSearchParams({ app_id: appId, external_business_id: externalBusinessId })
    return `https://www.facebook.com/facebook_business_extension?${params}`
}

/** `appsecret_proof`: the access token signed with the app secret (SHA-256 HMAC, hex), which Meta requires to issue a server token. */
export function appSecretProof(accessToken: string, appSecret: string): string {
    return createHmac('sha256', appSecret).update(accessToken).digest('hex')
}

export interface FbeInstall {
    pixelId: string | null
    businessManagerId: string | null
    adAccountId: string | null
    pageId: string | null
    igProfileId: string | null
}

const idOf = (value: unknown): string | null => {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return null
}

const firstIdOf = (value: unknown): string | null => (Array.isArray(value) ? idOf(value[0]) : idOf(value))

/**
 * What one business set up, read from Meta's `fbe_installs` answer. Meta's pages show two shapes: the IDs inside
 * `installed_features[].connected_assets`, and the IDs at the top of the row (`pixel_id`, `pages`, `instagram_profiles`).
 * Both are read; an ID found in a feature wins. Null when the answer holds no installation.
 */
export function readFbeInstall(body: unknown): FbeInstall | null {
    const rows = (body as { data?: unknown })?.data
    if (!Array.isArray(rows) || rows.length === 0) return null
    const row = rows[0] as Record<string, unknown>
    if (!row || typeof row !== 'object') return null

    const found: FbeInstall = {
        pixelId: idOf(row.pixel_id),
        businessManagerId: idOf(row.business_manager_id),
        adAccountId: idOf(row.ad_account_id),
        pageId: firstIdOf(row.pages) ?? idOf(row.page_id),
        igProfileId: firstIdOf(row.instagram_profiles) ?? idOf(row.ig_profile_id),
    }
    const features = Array.isArray(row.installed_features) ? row.installed_features : []
    for (const feature of features) {
        const assets = (feature as { connected_assets?: Record<string, unknown> })?.connected_assets
        if (!assets || typeof assets !== 'object') continue
        found.pixelId = idOf(assets.pixel_id) ?? found.pixelId
        found.businessManagerId = idOf(assets.business_manager_id) ?? found.businessManagerId
        found.adAccountId = idOf(assets.ad_account_id) ?? found.adAccountId
        found.pageId = idOf(assets.page_id) ?? found.pageId
        found.igProfileId = idOf(assets.ig_profile_id) ?? found.igProfileId
    }
    return found
}

/** What removing the Business Extension clears here: its ID, its token, and the Pixel it chose. */
export function clearedBusinessExtension(): Record<string, null | false> {
    return { fbeExternalBusinessId: null, capiAccessToken: null, pixelId: null, pixelEnabled: false }
}
