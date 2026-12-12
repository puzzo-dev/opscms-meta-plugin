import type { ActionFn, Block, ScreenFn } from 'opscms-sdk'

import { createPixel, listCatalogs, listPixels, selectCatalog, selectPixel, syncCatalog } from '../connect/service'
import { configForAction, configOf, drawn, optionsOf, refuse, savedFields, typed, type Context, type Result } from './shared'

/**
 * The smaller panels of the connection form: the Pixel list (for a connection made with a typed token), the catalogue and its "Sync products" button, and Threads.
 */

const needsSave = (title: string): Block[] => [{ type: 'heading', level: 3, text: title }, { type: 'alert', tone: 'info', text: 'Save this connection first.' }]

// ── Pixel ────────────────────────────────────────────────────────────────

async function pixelBlocks(config: Awaited<ReturnType<typeof configOf>>): Promise<Block[]> {
    if (!config) return needsSave('Select or create a Pixel')
    const blocks: Block[] = [
        { type: 'heading', level: 3, text: 'Select or create a Pixel' },
        { type: 'text', muted: true, text: 'Needs a Business Manager the token can reach.' },
    ]
    const listed = await listPixels(config)
    if (!listed.ok) return [...blocks, { type: 'alert', tone: 'error', text: listed.error }]
    if (listed.pixels.length > 0) {
        blocks.push({ type: 'select', id: 'pixelId', name: 'pixelId', label: 'Pixel', value: String(config.pixelId ?? ''), options: optionsOf(listed.pixels, (pixel) => pixel.id, (pixel) => `${pixel.name} (${pixel.id})`) })
        blocks.push({ type: 'button', label: 'Use this Pixel', tone: 'secondary', action: { action: 'pixel-select' }, sends: ['pixelId'] })
    } else {
        blocks.push({ type: 'text', muted: true, text: 'No Pixel found for this token. Make one below.' })
    }
    blocks.push({ type: 'input', id: 'newPixelName', name: 'newPixelName', label: 'New Pixel name' })
    blocks.push({ type: 'button', label: 'Create Pixel', tone: 'secondary', action: { action: 'pixel-create' }, sends: ['newPixelName'] })
    return blocks
}

export const pixelScreen: ScreenFn = async (context) => drawn(await pixelBlocks(await configOf(context)))

const pixelAgain = async (context: Context, message: Result['message']): Promise<Result> => ({ screen: drawn(await pixelBlocks(await configOf(context))), saved: await savedFields(context), message })

// ── Catalogue ────────────────────────────────────────────────────────────

async function catalogBlocks(config: Awaited<ReturnType<typeof configOf>>): Promise<Block[]> {
    if (!config) return needsSave('Sync products')
    const blocks: Block[] = [
        { type: 'heading', level: 3, text: 'Sync products' },
        { type: 'text', muted: true, text: 'Uses the Facebook login that connected this site. Products of the shop are sent to the chosen catalogue when they are saved, and when you sync them all here. Each product links to the site\'s website, so the site needs a Website URL.' },
    ]
    const listed = await listCatalogs(config)
    if (!listed.ok) return [...blocks, { type: 'alert', tone: 'error', text: listed.error }]
    if (listed.catalogs.length === 0) {
        blocks.push({ type: 'alert', tone: 'info', text: 'No product catalogue on this Facebook account. Create one in Meta Commerce Manager, then reload this panel.' })
    } else {
        blocks.push({ type: 'select', id: 'catalogId', name: 'catalogId', label: 'Catalogue', value: String(config.catalogId ?? ''), options: optionsOf(listed.catalogs, (catalog) => catalog.id, (catalog) => `${catalog.name} (${catalog.businessName})`) })
        blocks.push({ type: 'button', label: 'Use this catalogue', tone: 'secondary', action: { action: 'catalog-select' }, sends: ['catalogId'] })
    }
    if (config.catalogEnabled) blocks.push({ type: 'button', label: 'Sync all products now', tone: 'primary', action: { action: 'catalog-sync' } })
    return blocks
}

export const catalogScreen: ScreenFn = async (context) => drawn(await catalogBlocks(await configOf(context)))

const catalogAgain = async (context: Context, message: Result['message']): Promise<Result> => ({ screen: drawn(await catalogBlocks(await configOf(context))), saved: await savedFields(context), message })

// ── Threads ──────────────────────────────────────────────────────────────

async function threadsBlocks(config: Awaited<ReturnType<typeof configOf>>, query: Record<string, string>): Promise<Block[]> {
    const blocks: Block[] = [{ type: 'heading', level: 3, text: 'Connect Threads' }]
    if (!config) return [...blocks, { type: 'alert', tone: 'info', text: 'Save this connection first.' }]
    if (query.threads_oauth_success) blocks.push({ type: 'alert', tone: 'success', text: 'Threads is connected.' })
    if (query.threads_oauth_error) blocks.push({ type: 'alert', tone: 'error', text: query.threads_oauth_error })
    if (config.threadsUserId) blocks.push({ type: 'key-value', items: [{ label: 'Threads account', value: config.threadsUsername ? `@${String(config.threadsUsername)}` : String(config.threadsUserId) }] })
    blocks.push({ type: 'button', label: config.threadsUserId ? 'Connect Threads again' : 'Connect Threads', tone: 'primary', action: { action: 'threads-start' } })
    blocks.push({ type: 'text', muted: true, text: 'Threads has its own login. It does not need, and does not change, the Facebook and Instagram connection.' })
    return blocks
}

export const threadsScreen: ScreenFn = async (context) => {
    const query = context.query ?? {}
    const clear = ['threads_oauth_success', 'threads_oauth_error'].filter((name) => name in query)
    return drawn(await threadsBlocks(await configOf(context), query), clear.length ? { clearQuery: clear } : {})
}

export const panelActions: Record<string, ActionFn> = {
    'pixel-select': async (context, input) => {
        const config = await configForAction(context)
        const pixelId = typed(input, 'pixelId')
        if (!pixelId) return { message: { tone: 'error', text: 'Choose a Pixel first.' } }
        const listed = await listPixels(config)
        const businessId = listed.ok ? listed.pixels.find((pixel) => pixel.id === pixelId)?.businessId : undefined
        const chosen = await selectPixel(context.req, config, pixelId, businessId)
        if (!chosen.ok) throw refuse(chosen)
        return pixelAgain(context, { tone: 'success', text: `Saved Pixel “${chosen.name}” (${pixelId}) for this site.` })
    },

    'pixel-create': async (context, input) => {
        const config = await configForAction(context)
        const name = typed(input, 'newPixelName')
        if (!name) return { message: { tone: 'error', text: 'Type a name for the new Pixel.' } }
        const created = await createPixel(context.req, config, name)
        if (!created.ok) throw refuse(created)
        return pixelAgain(context, { tone: 'success', text: `Created and saved Pixel “${name}” (${created.pixelId}).` })
    },

    'catalog-select': async (context, input) => {
        const config = await configForAction(context)
        const listed = await listCatalogs(config)
        if (!listed.ok) throw refuse(listed)
        const catalog = listed.catalogs.find((one) => one.id === typed(input, 'catalogId'))
        if (!catalog) return { message: { tone: 'error', text: 'Choose a catalogue first.' } }
        await selectCatalog(context.req, config, catalog)
        return catalogAgain(context, { tone: 'success', text: `This site will sync its products to “${catalog.name}”.` })
    },

    'catalog-sync': async (context) => {
        const config = await configForAction(context)
        const synced = await syncCatalog(context.req, config)
        if (!synced.ok) throw refuse(synced)
        const problems = synced.errors.length ? ` ${synced.errors[0]}` : ''
        return { message: { tone: synced.errors.length ? 'warning' : 'success', text: `Sent ${synced.synced} product${synced.synced === 1 ? '' : 's'} to Meta. ${synced.skipped} skipped (no title or price).${problems}` } }
    },

    'threads-start': async (context) => {
        const config = await configForAction(context)
        return { redirect: `/api/threads-oauth/start?configId=${encodeURIComponent(String(config.id))}` }
    },
}
