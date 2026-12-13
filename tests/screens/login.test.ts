import '../support/installAtLoad'
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import { loginScreen } from '../../src/screens/login'
import { platformApps, resetFakePlatform } from '../support/fakePlatform'

beforeEach(() => resetFakePlatform())
const blocksOf = async (query: Record<string, string> = {}) => ((await loginScreen({ req: {}, user: null, query } as never)) as { blocks: Array<Record<string, any>> }).blocks

describe('the sign-in page\'s Facebook button', () => {
    it('is not drawn when the platform has no Meta app', async () => {
        assert.deepEqual(await blocksOf(), [])
    })

    it('leads to the start of the Facebook sign-in when the platform has one', async () => {
        platformApps.meta = { appId: '1', appSecret: 's' }
        assert.deepEqual(await blocksOf(), [{ type: 'link', label: 'Continue with Facebook', href: '/api/meta-login/start', appearance: 'button', accent: '#1877f2' }])
    })

    it('says in words why a Facebook sign-in did not work, whatever the address carries', async () => {
        platformApps.meta = { appId: '1', appSecret: 's' }
        for (const code of ['denied', 'state', 'no_email', 'no_account', 'suspended', 'not_allowed', 'two_factor', 'conflict', 'not_configured', 'failed']) {
            const alert = (await blocksOf({ fb_error: code })).find((block) => block.type === 'alert')!
            assert.equal(alert.tone, 'error', code)
            assert.ok(alert.text.length > 20, code)
        }
        const unknown = (await blocksOf({ fb_error: '<script>' })).find((block) => block.type === 'alert')!
        assert.doesNotMatch(unknown.text, /script/)
    })
})
