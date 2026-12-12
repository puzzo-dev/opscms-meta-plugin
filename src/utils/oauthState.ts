import { timingSafeEqual } from 'node:crypto'

import { hostSigning } from 'opscms-sdk'

/**
 * The `state` of a sign-in that goes through Meta's (or Threads') servers and back. There is no session to carry the connection's id across that
 * trip, so the id and the time are signed under a key the platform keeps for this plugin, and the callback checks the signature. A state that was
 * changed, or is older than ten minutes, is refused.
 */

const PURPOSE = 'meta-oauth-state'
const STATE_TTL_MS = 10 * 60 * 1000

const signatureOf = (payload: string): string => hostSigning().sign(PURPOSE, payload)

/** A state for the sign-in of this connection. */
export function signOAuthState(configId: string | number): string {
    const payload = `${configId}:${Date.now()}`
    return Buffer.from(`${payload}:${signatureOf(payload)}`).toString('base64url')
}

/** The connection a returned state was made for, or null when it was changed, is too old, or was not made here. */
export function verifyOAuthState(state: string): string | null {
    try {
        const parts = Buffer.from(state, 'base64url').toString('utf8').split(':')
        if (parts.length !== 3) return null
        const [configId, timestampText, signature] = parts
        const expected = Buffer.from(signatureOf(`${configId}:${timestampText}`))
        const given = Buffer.from(signature)
        if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
        const timestamp = Number(timestampText)
        if (!Number.isFinite(timestamp) || Date.now() - timestamp > STATE_TTL_MS) return null
        return configId
    } catch {
        return null
    }
}
