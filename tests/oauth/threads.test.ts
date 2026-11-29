import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { threadsOAuthStartEndpoint } from '../../src/endpoints/threadsOAuth'
import { setMetaAppProvider } from '../../src/utils/metaCrypto'

/** Threads signs in with its own app: the Meta app's ID sent in its place ends on "No app ID was sent with the request". */
const saved = { server: process.env.PAYLOAD_PUBLIC_SERVER_URL, state: process.env.META_OAUTH_STATE_SECRET }

beforeEach(() => {
    process.env.PAYLOAD_PUBLIC_SERVER_URL = 'https://cms.example'
    process.env.META_OAUTH_STATE_SECRET = 'state-secret-for-tests'
})
afterEach(() => {
    setMetaAppProvider(null)
    for (const [name, value] of [['PAYLOAD_PUBLIC_SERVER_URL', saved.server], ['META_OAUTH_STATE_SECRET', saved.state]] as const) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
    }
})

const start = async (): Promise<URL> => {
    const req = { user: { id: 1, role: 'super-admin' }, query: { configId: '7' }, payload: { findByID: async () => ({ id: 7, site: 3 }) } }
    const res = (await threadsOAuthStartEndpoint.handler(req as never)) as Response
    assert.equal(res.status, 302)
    return new URL(res.headers.get('location')!)
}

describe('starting to connect Threads', () => {
    it('goes to Threads with the Threads app ID, asking for the one permission used', async () => {
        setMetaAppProvider(() => ({ appId: '111', appSecret: 'meta-secret', threadsAppId: '999', threadsAppSecret: 'threads-secret' }))
        const to = await start()
        assert.equal(`${to.origin}${to.pathname}`, 'https://threads.com/oauth/authorize')
        assert.equal(to.searchParams.get('client_id'), '999')
        assert.equal(to.searchParams.get('scope'), 'threads_basic')
        assert.equal(to.searchParams.get('redirect_uri'), 'https://cms.example/api/threads-oauth/callback')
        assert.ok(!to.search.includes('secret'))
    })

    it('never uses the Meta app in its place, and says what to enter', async () => {
        for (const app of [{ appId: '111', appSecret: 'meta-secret' }, { appId: '111', appSecret: 'meta-secret', threadsAppId: '999' }]) {
            setMetaAppProvider(() => app)
            const to = await start()
            assert.equal(`${to.origin}${to.pathname}`, 'https://cms.example/admin/collections/meta-config/7')
            assert.match(to.searchParams.get('threads_oauth_error') ?? '', /Threads app ID and Threads app secret in Platform Settings/)
        }
    })
})
