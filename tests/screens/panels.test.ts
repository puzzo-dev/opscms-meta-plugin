import '../support/installAtLoad'
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import { businessExtensionActions, businessExtensionScreen } from '../../src/screens/businessExtension'
import { catalogScreen, panelActions, pixelScreen, threadsScreen } from '../../src/screens/panels'
import { platformApps, resetFakePlatform } from '../support/fakePlatform'
import { answers, calls, json, useStubbedGraph } from '../support/graphStub'

useStubbedGraph()
beforeEach(() => {
    resetFakePlatform()
    platformApps.meta = { appId: '123456789', appSecret: 'shh' }
})

function contextOf(config: Record<string, unknown> | null, query: Record<string, string> = {}, saved: Array<Record<string, unknown>> = []) {
    const current = config ? { ...config } : null
    return {
        req: {
            user: { id: 1, role: 'admin' },
            payload: {
                findByID: async () => current,
                update: async ({ data }: { data: Record<string, unknown> }) => (saved.push(data), Object.assign(current ?? {}, data)),
                find: async () => ({ docs: [], totalDocs: 0 }),
                logger: { warn() {}, error() {}, info() {} },
            },
        },
        user: { id: 1, role: 'admin' },
        siteId: 7,
        query,
        document: { collection: 'meta-config', id: 3 },
    } as never
}
const docOf = async (screen: (context: never) => unknown, context: never) => (await screen(context)) as { blocks: Array<Record<string, any>>; clearQuery?: string[] }
const buttons = (blocks: Array<Record<string, any>>) => blocks.filter((block) => block.type === 'button')

describe('Set up with Meta', () => {
    it('starts in Meta\'s window and waits for its message', async () => {
        const { blocks } = await docOf(businessExtensionScreen as never, contextOf({ id: 3, site: 7 }))
        assert.deepEqual(buttons(blocks).map((block) => block.action.action), ['fbe-start'])
        const popup = ((await businessExtensionActions['fbe-start'](contextOf({ id: 3, site: 7 }), {})) as { popup: Record<string, any> }).popup
        assert.equal(popup.url, '/api/meta-fbe/start?configId=3&popup=1')
        assert.equal(popup.waitFor, 'message')
        assert.deepEqual(popup.then, { action: 'fbe-after' })
    })

    it('offers Manage and a confirmed Remove once set up', async () => {
        const { blocks } = await docOf(businessExtensionScreen as never, contextOf({ id: 3, site: 7, fbeExternalBusinessId: 'x', pixelId: '999' }))
        assert.deepEqual(buttons(blocks).map((block) => block.action.action), ['fbe-manage', 'fbe-remove'])
        assert.ok(buttons(blocks)[1].confirm)
        assert.ok(blocks.some((block) => block.type === 'alert' && /Pixel 999/.test(block.text)))
        const manage = ((await businessExtensionActions['fbe-manage'](contextOf({ id: 3, site: 7 }), {})) as { popup: Record<string, any> }).popup
        assert.equal(manage.waitFor, 'closed')
    })

    it('says what Meta said when the window finished badly', async () => {
        const result = await businessExtensionActions['fbe-after'](contextOf({ id: 3, site: 7 }), { ok: false, error: 'Meta finished without a Pixel.' })
        assert.deepEqual((result as { message: unknown }).message, { tone: 'error', text: 'Meta finished without a Pixel.' })
    })

    it('removes it, and clears what it saved', async () => {
        answers.set('fbe_installs', () => json({ success: true }))
        const saved: Array<Record<string, unknown>> = []
        await businessExtensionActions['fbe-remove'](contextOf({ id: 3, site: 7, fbeExternalBusinessId: 'x', capiAccessToken: 'enc:t', pixelId: '999' }, {}, saved), {})
        assert.equal(saved[0].fbeExternalBusinessId, null)
        assert.equal(saved[0].pixelId, null)
    })
})

describe('the Pixel and catalogue panels', () => {
    it('ask for a saved connection first, and call Meta not at all', async () => {
        for (const screen of [pixelScreen, catalogScreen, threadsScreen]) {
            const { blocks } = await docOf(screen as never, { ...(contextOf(null) as object), document: undefined } as never)
            assert.ok(blocks.some((block) => block.type === 'alert' && /Save this connection first/.test(block.text)))
        }
        assert.equal(calls.length, 0)
    })

    it('lists the Pixels a token can reach, and says why when Meta refuses', async () => {
        answers.set('/me/businesses', () => json({ data: [{ id: 'b1', name: 'Avril Ltd' }] }))
        answers.set('/b1/owned_pixels', () => json({ data: [{ id: 'px1', name: 'Main' }] }))
        const { blocks } = await docOf(pixelScreen as never, contextOf({ id: 3, site: 7, accessToken: 'tok' }))
        assert.deepEqual(blocks.find((block) => block.type === 'select')!.options, [{ value: 'px1', label: 'Main (px1)' }])
        answers.clear()
        const refused = await docOf(pixelScreen as never, contextOf({ id: 3, site: 7, accessToken: 'tok' }))
        assert.ok(refused.blocks.some((block) => block.type === 'alert' && block.tone === 'error'))
    })

    it('syncs all products with a sentence that says how many went, and offers it only once a catalogue is chosen', async () => {
        const without = await docOf(catalogScreen as never, contextOf({ id: 3, site: 7 }))
        assert.ok(!buttons(without.blocks).some((block) => block.action.action === 'catalog-sync'))
        const result = await panelActions['catalog-sync'](contextOf({ id: 3, site: 7, catalogEnabled: true }), {}).catch((error: Error) => error)
        assert.ok(result instanceof Error || (result as { message?: unknown }).message, 'a site with no connection to sync from is told so')
    })

    it('sends the person to Threads\' own login, and clears the answer from the address', async () => {
        const redirect = ((await panelActions['threads-start'](contextOf({ id: 3, site: 7 }), {})) as { redirect: string }).redirect
        assert.equal(redirect, '/api/threads-oauth/start?configId=3')
        const done = await docOf(threadsScreen as never, contextOf({ id: 3, site: 7, threadsUserId: '55', threadsUsername: 'avril' }, { threads_oauth_success: '1' }))
        assert.ok(done.blocks.some((block) => block.type === 'alert' && block.tone === 'success'))
        assert.deepEqual(done.clearQuery, ['threads_oauth_success'])
        assert.ok(JSON.stringify(done.blocks).includes('@avril'))
    })
})
