import '../support/installAtLoad'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { platform } from 'opscms-sdk'

import { getMaskedMetaAppId, getMetaAppCredentials, getMetaWebhookVerifyToken, getThreadsAppCredentials } from '../../src/utils/metaApp'
import { platformApps, resetFakePlatform } from '../support/fakePlatform'

/** The platform's Meta app comes from the platform's settings (`platformApps`), and from nowhere else. */
const NAMES = ['META_APP_ID', 'META_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN'] as const
const saved: Record<string, string | undefined> = {}

beforeEach(() => {
    for (const name of NAMES) { saved[name] = process.env[name]; delete process.env[name] }
    resetFakePlatform()
})
afterEach(() => {
    for (const name of NAMES) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name] }
    resetFakePlatform()
})

describe('the platform\'s Meta app', () => {
    it('is nothing when the platform has none', () => {
        assert.equal(getMetaAppCredentials(), null)
        assert.equal(getMetaWebhookVerifyToken(), undefined)
        assert.equal(getMaskedMetaAppId(), null)
        assert.equal(getThreadsAppCredentials(), null)
    })

    it('comes from the platform\'s settings', () => {
        platformApps.meta = { appId: ' 123456789 ', appSecret: 'shh', webhookVerifyToken: 'tok' }
        assert.deepEqual(getMetaAppCredentials(), { appId: '123456789', appSecret: 'shh' })
        assert.equal(getMetaWebhookVerifyToken(), 'tok')
        assert.equal(getMaskedMetaAppId(), '••••6789')
    })

    it('is read again each time, so a change in the platform\'s settings is used at once', () => {
        platformApps.meta = { appId: 'one', appSecret: 's1' }
        assert.equal(getMetaAppCredentials()?.appId, 'one')
        platformApps.meta = { appId: 'two', appSecret: 's2' }
        assert.equal(getMetaAppCredentials()?.appId, 'two')
    })

    it('is never read from the environment', () => {
        process.env.META_APP_ID = 'env-id'
        process.env.META_APP_SECRET = 'env-secret'
        process.env.META_WEBHOOK_VERIFY_TOKEN = 'env-token'
        assert.equal(getMetaAppCredentials(), null)
        assert.equal(getMetaWebhookVerifyToken(), undefined)
        platformApps.meta = { appId: 'host-id', appSecret: '' }
        assert.equal(getMetaAppCredentials(), null, 'the platform\'s missing secret is not filled in from the environment')
        assert.equal(getMetaWebhookVerifyToken(), undefined)
    })

    it('treats a platform that fails to answer as one that gave nothing', () => {
        const apps = platform().platformApps as { get: (provider: string) => unknown }
        const real = apps.get
        apps.get = () => { throw new Error('not ready') }
        try {
            assert.equal(getMetaAppCredentials(), null)
        } finally {
            apps.get = real
        }
    })

    it('needs both the id and the secret', () => {
        platformApps.meta = { appId: 'only-id' }
        assert.equal(getMetaAppCredentials(), null)
    })

    it('has a Threads app only when its own id and secret are entered, never the Meta app\'s', () => {
        platformApps.meta = { appId: 'meta-id', appSecret: 'meta-secret' }
        assert.equal(getThreadsAppCredentials(), null)
        platformApps.meta = { appId: 'meta-id', appSecret: 'meta-secret', extra: { threadsAppId: 't-id', threadsAppSecret: 't-secret' } }
        assert.deepEqual(getThreadsAppCredentials(), { appId: 't-id', appSecret: 't-secret' })
    })
})
