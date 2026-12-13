import './support/installAtLoad'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

import type { CollectionConfig, Field } from 'payload'

import bundle from '../src/bundle'
import { metaManifest } from '../src/manifest'

/** The file the platform installs: what it registers fits what its fields ask for, and it says where it connects. */

const workflows = { slug: 'workflows', fields: [{ name: 'steps', type: 'blocks', blocks: [] }] } as unknown as CollectionConfig
const users = { slug: 'users', auth: true, fields: [{ name: 'email', type: 'email' }] } as unknown as CollectionConfig

/** Every widget of the fields, down through groups, arrays, tabs and blocks. */
const widgetsOf = (fields: Field[]): Array<Record<string, any>> =>
    (fields as Array<Record<string, any>>).flatMap((field) => [
        ...(field.admin?.custom?.widget ? [field.admin.custom.widget] : []),
        ...(field.fields ? widgetsOf(field.fields) : []),
        ...(field.tabs ?? []).flatMap((tab: { fields: Field[] }) => widgetsOf(tab.fields)),
        ...(field.blocks ?? []).flatMap((block: { fields: Field[] }) => widgetsOf(block.fields)),
    ])

const made = async () => (await bundle.plugin({ capabilities: { provide: () => {}, provideForAnySite: () => {} } } as never))({ collections: [workflows, users] } as never)

describe('the Meta plugin as a bundle', () => {
    it('says the version its package has, so the platform will load it', () => {
        // The platform refuses a plugin whose manifest and package disagree (1.0.1 was published that way).
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
        assert.equal(metaManifest.version, pkg.version)
    })

    it('registers every screen and action its fields name', async () => {
        const result = await made()
        const screens = new Set((bundle.screens ?? []).map((screen) => screen.id))
        const actions = new Set((bundle.actions ?? []).map((action) => action.id))
        const widgets = (result.collections ?? []).flatMap((collection) => widgetsOf(collection.fields))
        assert.ok(widgets.some((widget) => widget.widget === 'screen'), 'the connection\'s page draws screens')
        for (const widget of widgets) {
            if (['workflow-variable', 'secret', 'copy'].includes(widget.widget)) continue
            assert.ok(widget.widget === 'screen' ? screens.has(widget.screen) : actions.has(widget.options.action), JSON.stringify(widget))
        }
        for (const id of ['connect', 'business-extension', 'pixel', 'catalog', 'threads', 'login']) assert.ok(screens.has(id), id)
        for (const id of ['connect-start', 'connect-after', 'select-page', 'select-catalog', 'create-catalog', 'select-pixel', 'create-pixel', 'select-number', 'disconnect', 'fbe-start', 'fbe-after', 'fbe-manage', 'fbe-remove', 'pixel-select', 'pixel-create', 'catalog-select', 'catalog-sync', 'threads-start']) {
            assert.ok(actions.has(id), id)
        }
    })

    it('adds its two collections, with rules, and the workflow step', async () => {
        const result = await made()
        const own = (result.collections ?? []).filter((collection) => !['workflows', 'users'].includes(collection.slug))
        assert.deepEqual(own.map((collection) => collection.slug).sort(), ['meta-approvals', 'meta-config'])
        assert.ok(own.every((collection) => collection.custom?.opscms))
        const steps = (result.collections ?? []).find((collection) => collection.slug === 'workflows')!.fields[0] as unknown as { blocks: Array<{ slug: string }> }
        assert.deepEqual(steps.blocks.map((block) => block.slug), ['trigger_meta_conversion'])
    })

    it('puts the Facebook sign-in link on the accounts people sign in to, and on no other collection', async () => {
        const result = await made()
        const account = (result.collections ?? []).find((collection) => collection.slug === 'users')!
        assert.ok(account.fields.some((field) => 'name' in field && field.name === 'facebookId'))
        const other = (result.collections ?? []).find((collection) => collection.slug === 'workflows')!
        assert.ok(!other.fields.some((field) => 'name' in field && field.name === 'facebookId'))
    })

    it('draws the Facebook button on the sign-in page, and only that screen is open without a sign-in', () => {
        assert.deepEqual(bundle.slots?.login, [{ screen: 'login' }])
        assert.deepEqual((bundle.screens ?? []).filter((screen) => screen.public).map((screen) => screen.id), ['login'])
    })

    it('names only the two hosts it calls itself, and carries the plugin\'s version', () => {
        assert.deepEqual(bundle.manifest.network, ['graph.facebook.com', 'graph.threads.com'])
        assert.equal(bundle.manifest.version, metaManifest.version)
        assert.equal(metaManifest.key, 'meta-ads')
        assert.ok(metaManifest.legacyKeys?.includes('opscms-meta-plugin'))
    })

    it('lets the site\'s editors see and use the panels, as they could use the old form', () => {
        for (const action of bundle.actions ?? []) assert.deepEqual(action.roles, ['super-admin', 'admin', 'editor'], action.id)
    })
})

describe('the connections made in the browser', () => {
    it('are all marked, so the platform finishes each only in the browser that started it', async () => {
        const result = await made()
        const flows = (result.endpoints ?? []).flatMap((endpoint) => {
            const flow = (endpoint.custom as { opscms?: { connectFlow?: { role: string; callback?: string } } } | undefined)?.opscms?.connectFlow
            return flow ? [{ path: endpoint.path, ...flow }] : []
        })
        const paths = (result.endpoints ?? []).map((endpoint) => endpoint.path)
        // Every address that starts or ends a connection to Meta or Threads is marked. (The sign-in with Facebook keeps a state cookie of its own.)
        for (const path of paths) if (/-oauth\/(start|callback)$/.test(path) || path === '/meta-fbe/start') assert.ok(flows.some((flow) => flow.path === path), `${path} is not marked`)
        // A start names a return address the plugin really has.
        for (const flow of flows.filter((one) => one.role === 'start')) assert.ok(paths.includes(flow.callback!), `${flow.path} returns to ${flow.callback}`)
    })
})
