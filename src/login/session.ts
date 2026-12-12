import { hostAuth } from 'opscms-sdk'
import type { PayloadRequest } from 'payload'

import type { LoginSession } from '../types/login'

/**
 * Signs a person in to the platform, as a password login does: the platform makes the session, the token and its expiry, runs the sign-in hooks (a suspended
 * account is turned away there, with status 403), and refuses the platform owner and an account with two-factor sign-in whatever this plugin checked.
 * Facebook has taken the place of the password check.
 */
export async function startPlatformSession(req: PayloadRequest, usersSlug: string, user: Record<string, unknown>, secure: boolean): Promise<LoginSession> {
    return hostAuth().startSession(req, usersSlug, user as { id: string | number }, { secure })
}
