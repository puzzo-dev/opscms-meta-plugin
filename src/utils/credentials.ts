import type { Payload } from 'payload'

import { platform } from 'opscms-sdk'

/**
 * How the plugin keeps a site's Meta tokens: the platform encrypts them under the key of the site they belong to. The plugin never sees a key.
 *
 * Tokens saved before the plugin was installed from npm were encrypted under the plugin's own key (`META_ENCRYPTION_KEY`). The platform's re-key
 * script moves them to the site's key when the plugin is installed. Until it has, such a value cannot be read here: it is treated as no token, so
 * a call to Meta is never made with the encrypted text.
 */

/** The stored text for a token that belongs to this site. */
export function encryptCredentialForSite(payload: Payload, site: unknown, plaintext: string): Promise<string> {
    return platform().secrets.encrypt(payload, site, plaintext)
}

/** A token back from what was stored: '' when it cannot be read. A value that was never encrypted comes back as it is. */
export function decryptCredential(stored: string): string {
    if (!stored) return ''
    let plain: string
    try {
        plain = platform().secrets.decrypt(stored)
    } catch {
        return ''
    }
    // The platform hands back text it could not open. A token that still looks encrypted is that.
    return plain.startsWith('enc:') ? '' : plain
}
