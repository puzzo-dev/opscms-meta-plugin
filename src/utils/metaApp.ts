import { platform } from 'opscms-sdk'

/**
 * The platform's Meta app. One app serves every site (the same as Buffer or Hootsuite): its ID and secret identify the integration, and each site still
 * signs in to Meta for its own Page, Pixel and WhatsApp number. The platform's owner types the app into the platform's settings. The plugin asks for it
 * each time it needs it, so a change there is used at once, and keeps no copy. A platform without an app leaves the sign-in, the webhook and the sign-in
 * button switched off.
 */

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

function appOfPlatform() {
    try {
        return platform().platformApps?.get('meta') ?? null
    } catch {
        return null // a platform that cannot answer is the same as one that gave nothing
    }
}

export function getMetaAppCredentials(): { appId: string; appSecret: string } | null {
    const app = appOfPlatform()
    const appId = text(app?.appId)
    const appSecret = text(app?.appSecret)
    return appId && appSecret ? { appId, appSecret } : null
}

/** The Threads app of the platform's Meta app, or null when it has not been entered. The Meta app's ID and secret do not stand in for it. */
export function getThreadsAppCredentials(): { appId: string; appSecret: string } | null {
    const extra = appOfPlatform()?.extra
    const appId = text(extra?.threadsAppId)
    const appSecret = text(extra?.threadsAppSecret)
    return appId && appSecret ? { appId, appSecret } : null
}

/** The token Meta's webhook handshake is checked against (the one typed into the Meta app's webhook settings), or undefined when none is set. */
export function getMetaWebhookVerifyToken(): string | undefined {
    return text(appOfPlatform()?.webhookVerifyToken)
}

/** The App ID is public (it is in every sign-in address), but it is shown masked, for a consistent "set, not fully shown" look. */
export function getMaskedMetaAppId(): string | null {
    const creds = getMetaAppCredentials()
    if (!creds) return null
    return creds.appId.length > 4 ? `••••${creds.appId.slice(-4)}` : '••••'
}
