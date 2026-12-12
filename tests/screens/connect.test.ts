import '../support/installAtLoad'
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import { connectActions, connectScreen } from '../../src/screens/connect'
import { platformApps, resetFakePlatform } from '../support/fakePlatform'
import { answers, calls, json, useStubbedGraph } from '../support/graphStub'

useStubbedGraph()
beforeEach(() => {
    resetFakePlatform()
    platformApps.meta = { appId: '123456789', appSecret: 'shh' }
})

/** The page of one saved connection, with the plugin's own collection answering for it. */
function contextOf(config: Record<string, unknown> | null, saved: Array<Record<string, unknown>> = []) {
    const current = config ? { ...config } : null
    return {
        req: {
            user: { id: 1, role: 'admin' },
            payload: {
                findByID: async () => current,
                update: async ({ data }: { data: Record<string, unknown> }) => {
                    saved.push(data)
                    Object.assign(current ?? {}, data)
                    return current
                },
                find: async () => ({ docs: [], totalDocs: 0 }),
                logger: { warn() {}, error() {}, info() {} },
            },
        },
        user: { id: 1, role: 'admin' },
        siteId: 7,
        query: {},
        document: { collection: 'meta-config', id: 3 },
    } as never
}
const blocksOf = async (context: never) => ((await connectScreen(context)) as { blocks: Array<Record<string, any>> }).blocks

describe('the Connect panel', () => {
    it('asks for the document to be saved first', async () => {
        const blocks = await blocksOf({ ...(contextOf(null) as object), document: undefined } as never)
        assert.ok(blocks.some((block) => block.type === 'alert' && /Save the document first/.test(block.text)))
        assert.ok(!blocks.some((block) => block.type === 'button'))
    })

    it('says so when the platform has no Meta app, and offers no login', async () => {
        delete platformApps.meta
        const blocks = await blocksOf(contextOf({ id: 3, site: 7 }))
        assert.ok(blocks.some((block) => block.type === 'alert' && block.tone === 'warning' && /Meta app is not set/.test(block.text)))
        assert.ok(!blocks.some((block) => block.type === 'button'))
    })

    it('offers the login, and the login opens a window that answers the same screen', async () => {
        const context = contextOf({ id: 3, site: 7 })
        const blocks = await blocksOf(context)
        assert.equal(blocks.find((block) => block.type === 'button')!.action.action, 'connect-start')
        const result = await connectActions['connect-start'](context, {})
        const popup = (result as { popup: Record<string, any> }).popup
        assert.equal(popup.url, '/api/meta-oauth/start?configId=3&popup=1')
        assert.equal(popup.waitFor, 'message')
        assert.deepEqual(popup.then, { action: 'connect-after' })
    })

    it('lists the Pages of the login, and does not show a token', async () => {
        answers.set('/me/accounts', () => json({ data: [{ id: 'p1', name: 'Avril' }, { id: 'p2', name: 'Beetails' }] }))
        answers.set('/me?', () => json({ name: 'Ada' }))
        const blocks = await blocksOf(contextOf({ id: 3, site: 7, oauthUserAccessToken: 'user-token' }))
        assert.ok(blocks.some((block) => block.type === 'alert' && /Logged in as Ada/.test(block.text)))
        const select = blocks.find((block) => block.type === 'select')!
        assert.deepEqual(select.options.map((option: { value: string }) => option.value), ['p1', 'p2'])
        assert.ok(!JSON.stringify(blocks).includes('user-token'))
    })

    it('does not call Meta with a token it cannot read', async () => {
        await blocksOf(contextOf({ id: 3, site: 7, oauthUserAccessToken: 'enc:' }))
        assert.equal(calls.length, 0)
    })
})

describe('choosing for the person', () => {
    const asset = (url: string, body: unknown) => answers.set(url, () => json(body))

    it('chooses the Page, catalogue, Pixel and number when each is the only one', async () => {
        const saved: Array<Record<string, unknown>> = []
        asset('/me/accounts', { data: [{ id: 'p1', name: 'Avril', access_token: 'page-token' }] })
        asset('/p1', { instagram_business_account: { id: 'ig1', username: 'avril' } })
        asset('/me/businesses', { data: [{ id: 'b1', name: 'Avril Ltd' }] })
        asset('/b1/owned_product_catalogs', { data: [{ id: 'c1', name: 'Shop' }] })
        asset('/b1/owned_pixels', { data: [{ id: 'px1', name: 'Pixel' }] })
        asset('/px1', { id: 'px1', name: 'Pixel' })
        asset('/b1/owned_whatsapp_business_accounts', { data: [] })
        const result = await connectActions['connect-after'](contextOf({ id: 3, site: 7, oauthUserAccessToken: 'user-token' }, saved), { ok: true })
        const text = (result as { message: { text: string } }).message.text
        assert.match(text, /Page “Avril”/)
        assert.match(text, /catalogue “Shop”/)
        assert.match(text, /Pixel “Pixel”/)
        assert.ok(saved.some((data) => data.facebookPageId === 'p1' && data.accessToken === 'enc:page-token'), 'the Page token is kept encrypted for the site')
        assert.ok(saved.some((data) => data.catalogId === 'c1'))
        assert.ok(saved.some((data) => data.pixelId === 'px1' && data.pixelEnabled === true))
    })

    it('leaves a choice to the person when there is more than one', async () => {
        const saved: Array<Record<string, unknown>> = []
        asset('/me/accounts', { data: [{ id: 'p1', name: 'Avril', access_token: 't1' }, { id: 'p2', name: 'Beetails', access_token: 't2' }] })
        const result = await connectActions['connect-after'](contextOf({ id: 3, site: 7, oauthUserAccessToken: 'user-token' }, saved), { ok: true })
        assert.equal(saved.length, 0)
        assert.doesNotMatch((result as { message: { text: string } }).message.text, /Chosen for you/)
    })

    it('says why the login failed, and chooses nothing', async () => {
        const saved: Array<Record<string, unknown>> = []
        const result = await connectActions['connect-after'](contextOf({ id: 3, site: 7 }, saved), { ok: false, error: 'You cancelled.' })
        assert.deepEqual((result as { message: unknown }).message, { tone: 'error', text: 'You cancelled.' })
        assert.equal(saved.length, 0)
    })
})

describe('Disconnect', () => {
    it('clears what the login saved, and keeps a Pixel set up with Meta', async () => {
        const saved: Array<Record<string, unknown>> = []
        await connectActions.disconnect(contextOf({ id: 3, site: 7, accessToken: 'enc:t', pixelId: 'px', fbeExternalBusinessId: 'ext' }, saved), {})
        assert.equal(saved[0].accessToken, null)
        assert.ok(!('pixelId' in saved[0]))
    })
})
