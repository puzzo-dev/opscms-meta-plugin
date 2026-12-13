import type { Block, ScreenFn } from 'opscms-sdk'

import { getMetaAppCredentials } from '../utils/metaApp'
import { drawn } from './shared'

/**
 * "Continue with Facebook", under the platform's sign-in form. Shown only when the platform's Meta app is set, and says in plain words why a Facebook sign-in did not
 * work (the sign-in page is sent back with a fixed `fb_error` code).
 */
const MESSAGES: Record<string, string> = {
    denied: 'Facebook sign-in was cancelled.',
    state: 'That sign-in expired or did not start here. Please try again.',
    no_email: 'Facebook did not share an email address, so we cannot tell which account is yours. Sign in with your email and password instead.',
    no_account: 'No account here uses that Facebook email. Accounts are made by invitation: ask your administrator to invite the email you use on Facebook.',
    suspended: 'This account has been suspended. Contact the platform administrator.',
    not_allowed: 'The platform owner account signs in with email and password only.',
    two_factor: 'This account uses two-factor sign-in. Sign in with your email, password and authenticator code instead.',
    conflict: 'This account is already connected to a different Facebook account.',
    not_configured: 'Facebook sign-in is not set up on this server.',
    failed: 'Facebook sign-in could not be completed. Please try again.',
}

export const loginScreen: ScreenFn = async (context) => {
    const code = context.query?.fb_error
    const blocks: Block[] = []
    if (code) blocks.push({ type: 'alert', tone: 'error', text: MESSAGES[code] ?? MESSAGES.failed })
    // Facebook's blue, as the button was before the plugin was drawn by the platform. A platform that does not know `appearance` draws a plain link.
    if (getMetaAppCredentials()) blocks.push({ type: 'link', label: 'Continue with Facebook', href: '/api/meta-login/start', appearance: 'button', accent: '#1877f2' })
    return drawn(blocks)
}
