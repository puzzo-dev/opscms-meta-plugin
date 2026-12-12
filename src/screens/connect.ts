import type { ActionFn, Block, ScreenFn } from 'opscms-sdk'

import {
    createCatalog, createPixel, disconnect, facebookName, listCatalogs, listNumbers, listPages, listPixels, selectCatalog, selectNumber, selectPage,
    selectPixel, type Config,
} from '../connect/service'
import { META_OAUTH_MESSAGE_SOURCE } from '../oauth/popupResult'
import { decryptCredential } from '../utils/credentials'
import { getMaskedMetaAppId, getMetaAppCredentials } from '../utils/metaApp'
import { configForAction, configOf, drawn, optionsOf, refuse, savedFields, typed, type Context, type Result } from './shared'

/**
 * "Log in with Facebook", on the page of a site's Meta connection. The person logs in once in Meta's window. The plugin then offers the Pages, catalogues, Pixels
 * and WhatsApp numbers that login can reach, and saves what is chosen on the connection. When there is exactly one of something to choose, it is chosen for them.
 * A token typed into the fields above stays an equal way to connect: this only fills in the rest.
 */

const loggedIn = (config: Config): boolean => typeof config.oauthUserAccessToken === 'string' && decryptCredential(config.oauthUserAccessToken) !== ''

const loginPopup = (configId: string | number) => ({
    url: `/api/meta-oauth/start?configId=${encodeURIComponent(String(configId))}&popup=1`,
    width: 600,
    height: 700,
    waitFor: 'message' as const,
    messageSource: META_OAUTH_MESSAGE_SOURCE,
    ifBlocked: 'same-tab' as const,
    then: { action: 'connect-after' },
})

const note = (text: string): Block => ({ type: 'text', muted: true, text })

/** What the login can reach, asked of Meta together: each list says why it is empty when Meta refused. */
async function assetsOf(config: Config) {
    const [catalogs, pixels, numbers] = await Promise.all([listCatalogs(config), listPixels(config), listNumbers(config)])
    return { catalogs, pixels, numbers }
}

function assetBlocks(config: Config, assets: Awaited<ReturnType<typeof assetsOf>>): Block[] {
    const blocks: Block[] = []
    const problem = [assets.catalogs, assets.pixels, assets.numbers].find((one) => !one.ok)
    if (problem && !problem.ok) blocks.push({ type: 'alert', tone: 'warning', text: `Meta did not give everything this login can reach: ${problem.error}` })
    const businesses = assets.catalogs.ok ? assets.catalogs.businesses : assets.pixels.ok ? assets.pixels.businesses : []

    // The business a new catalogue or Pixel is made in, when the login has more than one.
    const several = businesses.length > 1
    if (several) {
        blocks.push({
            type: 'select', id: 'businessId', name: 'businessId', label: 'Business for a new catalogue or Pixel', value: String(config.businessManagerId || businesses[0].id),
            options: optionsOf(businesses, (business) => business.id, (business) => business.name),
        })
    }

    // Catalogue
    blocks.push({ type: 'heading', level: 3, text: 'Commerce catalogue' })
    if (config.catalogId) blocks.push({ type: 'key-value', items: [{ label: 'Chosen catalogue', value: String(config.catalogId) }] })
    if (assets.catalogs.ok && assets.catalogs.catalogs.length > 0) {
        blocks.push({
            type: 'select', id: 'catalogId', name: 'catalogId', label: 'Catalogue this site syncs to', value: String(config.catalogId ?? ''),
            options: optionsOf(assets.catalogs.catalogs, (catalog) => catalog.id, (catalog) => `${catalog.name} (${catalog.businessName})`),
        })
        blocks.push({ type: 'button', label: 'Use this catalogue', action: { action: 'select-catalog' }, sends: ['catalogId'], tone: 'secondary' })
    } else if (assets.catalogs.ok) {
        blocks.push(note('No product catalogue on this Facebook login yet. Make one below.'))
    }
    blocks.push({ type: 'input', id: 'newCatalogName', name: 'newCatalogName', label: 'New catalogue name' })
    blocks.push({ type: 'button', label: 'Create catalogue', action: { action: 'create-catalog' }, sends: ['newCatalogName', ...(several ? ['businessId'] : [])], tone: 'secondary' })

    // Pixel
    blocks.push({ type: 'heading', level: 3, text: 'Pixel' })
    if (config.pixelId) blocks.push({ type: 'key-value', items: [{ label: 'Chosen Pixel', value: String(config.pixelId) }] })
    if (assets.pixels.ok && assets.pixels.pixels.length > 0) {
        blocks.push({
            type: 'select', id: 'pixelId', name: 'pixelId', label: 'Pixel this site uses', value: String(config.pixelId ?? ''),
            options: optionsOf(assets.pixels.pixels, (pixel) => pixel.id, (pixel) => `${pixel.name} (${pixel.id})`),
        })
        blocks.push({ type: 'button', label: 'Use this Pixel', action: { action: 'select-pixel' }, sends: ['pixelId'], tone: 'secondary' })
    } else if (assets.pixels.ok) {
        blocks.push(note('No Pixel on this Facebook login yet. Make one below.'))
    }
    blocks.push({ type: 'input', id: 'newPixelName', name: 'newPixelName', label: 'New Pixel name' })
    blocks.push({ type: 'button', label: 'Create Pixel', action: { action: 'create-pixel' }, sends: ['newPixelName', ...(several ? ['businessId'] : [])], tone: 'secondary' })

    // WhatsApp
    blocks.push({ type: 'heading', level: 3, text: 'WhatsApp number' })
    if (config.whatsappPhoneNumberId) blocks.push({ type: 'key-value', items: [{ label: 'Chosen number ID', value: String(config.whatsappPhoneNumberId) }] })
    if (assets.numbers.ok && assets.numbers.numbers.length > 0) {
        blocks.push({
            type: 'select', id: 'numberId', name: 'numberId', label: 'Number this site sends WhatsApp from', value: String(config.whatsappPhoneNumberId ?? ''),
            options: optionsOf(assets.numbers.numbers, (number) => number.id, (number) => `${number.displayPhone}${number.verifiedName ? ` — ${number.verifiedName}` : ''} (${number.wabaName})`),
        })
        blocks.push({ type: 'button', label: 'Use this number', action: { action: 'select-number' }, sends: ['numberId'], tone: 'secondary' })
    } else if (assets.numbers.ok) {
        blocks.push(note('No WhatsApp number on this Facebook login. Add one in Meta, then reload this panel.'))
    }
    return blocks
}

async function blocksFor(config: Config | null, query: Record<string, string>): Promise<Block[]> {
    const blocks: Block[] = [{ type: 'heading', level: 3, text: 'Connect to Meta with Facebook' }]
    if (query.meta_oauth_success) blocks.push({ type: 'alert', tone: 'success', text: 'Facebook login finished.' })
    if (query.meta_oauth_error) blocks.push({ type: 'alert', tone: 'error', text: query.meta_oauth_error })
    if (!config) return [...blocks, { type: 'alert', tone: 'info', text: 'Save the document first. Then you can log in with Facebook.' }]

    const masked = getMaskedMetaAppId()
    if (!getMetaAppCredentials()) {
        return [...blocks, { type: 'alert', tone: 'warning', text: 'The platform\'s Meta app is not set. Ask the platform owner to enter its App ID and secret in Platform Settings.' }]
    }
    blocks.push({ type: 'key-value', items: [{ label: 'Platform Meta app', value: masked ?? '' }] })

    if (!loggedIn(config)) {
        return [
            ...blocks,
            { type: 'button', label: 'Log in with Facebook', tone: 'primary', action: { action: 'connect-start' } },
            note('Meta opens a window. Log in with the Facebook account that manages the site\'s Page. A token typed above can be used instead.'),
        ]
    }

    const name = await facebookName(config)
    blocks.push({ type: 'alert', tone: 'success', text: name ? `Logged in as ${name}.` : 'Logged in with Facebook.' })

    if (!config.facebookPageId) {
        const pages = await listPages(config)
        if (!pages.ok) return [...blocks, { type: 'alert', tone: 'error', text: pages.error }, { type: 'button', label: 'Disconnect', tone: 'danger', action: { action: 'disconnect' } }]
        blocks.push({ type: 'heading', level: 3, text: 'Choose the Facebook Page' })
        if (pages.pages.length === 0) blocks.push({ type: 'alert', tone: 'warning', text: 'This Facebook login manages no Page. Log in with a different account.' })
        else {
            blocks.push({ type: 'select', id: 'pageId', name: 'pageId', label: 'Page', options: optionsOf(pages.pages, (page) => page.id, (page) => page.name) })
            blocks.push({ type: 'button', label: 'Use this Page', tone: 'primary', action: { action: 'select-page' }, sends: ['pageId'] })
        }
        return [...blocks, { type: 'button', label: 'Disconnect', tone: 'danger', action: { action: 'disconnect' }, confirm: { title: 'Disconnect Facebook?', text: 'The saved tokens and the choices made with them are removed. Nothing else on this connection changes.', confirmLabel: 'Disconnect' } }]
    }

    blocks.push({
        type: 'key-value',
        items: [
            { label: 'Facebook Page', value: String(config.facebookPageName ?? config.facebookPageId) },
            ...(config.instagramUsername ? [{ label: 'Instagram', value: String(config.instagramUsername) }] : []),
        ],
    })
    blocks.push(...assetBlocks(config, await assetsOf(config)))
    blocks.push({
        type: 'button', label: 'Disconnect', tone: 'danger', action: { action: 'disconnect' },
        confirm: { title: 'Disconnect Facebook?', text: 'The saved tokens and the choices made with them are removed. Nothing else on this connection changes.', confirmLabel: 'Disconnect' },
    })
    return blocks
}

export const connectScreen: ScreenFn = async (context) => {
    const config = await configOf(context)
    const query = context.query ?? {}
    const clear = ['meta_oauth_success', 'meta_oauth_error'].filter((name) => name in query)
    return drawn(await blocksFor(config, query), clear.length ? { clearQuery: clear } : {})
}

/** The screen as it is now, with what changed saved into the open form. */
async function again(context: Context, message?: Result['message']): Promise<Result> {
    return { screen: drawn(await blocksFor(await configOf(context), {})), saved: await savedFields(context), ...(message ? { message } : {}) }
}

/**
 * After the login, and after a Page is chosen: whatever has exactly one choice is chosen. A Page, a catalogue, a Pixel and a number that the login can reach in
 * more than one are left for the person.
 */
async function chooseSingles(context: Context): Promise<string[]> {
    const { req } = context
    const done: string[] = []
    let config = await configForAction(context)
    if (!loggedIn(config)) return done
    if (!config.facebookPageId) {
        const pages = await listPages(config)
        if (!pages.ok || pages.pages.length !== 1) return done
        const chosen = await selectPage(req, config, pages.pages[0].id)
        if (!chosen.ok) throw refuse(chosen)
        done.push(`Page “${pages.pages[0].name}”`)
        config = await configForAction(context)
    }
    const assets = await assetsOf(config)
    if (!config.catalogId && assets.catalogs.ok && assets.catalogs.catalogs.length === 1) {
        const only = assets.catalogs.catalogs[0]
        await selectCatalog(req, config, only)
        done.push(`catalogue “${only.name}”`)
    }
    if (!config.pixelId && assets.pixels.ok && assets.pixels.pixels.length === 1) {
        const only = assets.pixels.pixels[0]
        const chosen = await selectPixel(req, config, only.id, only.businessId)
        if (chosen.ok) done.push(`Pixel “${only.name}”`)
    }
    if (!config.whatsappPhoneNumberId && assets.numbers.ok && assets.numbers.numbers.length === 1) {
        const only = assets.numbers.numbers[0]
        const chosen = await selectNumber(req, config, only.id)
        if (chosen.ok) done.push(`WhatsApp number ${only.displayPhone}`)
    }
    return done
}

const chosenText = (done: string[]): string => (done.length ? ` Chosen for you, because it was the only one: ${done.join(', ')}.` : '')

export const connectActions: Record<string, ActionFn> = {
    'connect-start': async (context) => {
        const config = await configForAction(context)
        if (!getMetaAppCredentials()) return { message: { tone: 'error', text: 'The platform\'s Meta app is not set.' } }
        return { popup: loginPopup(config.id as string | number) }
    },

    // The login window finished: it says whether the login worked.
    'connect-after': async (context, input) => {
        if (input.ok === false) return { ...(await again(context)), message: { tone: 'error', text: typeof input.error === 'string' && input.error ? input.error : 'Facebook login did not finish.' } }
        const done = await chooseSingles(context)
        return again(context, { tone: 'success', text: `Facebook login finished.${chosenText(done)}` })
    },

    'select-page': async (context, input) => {
        const config = await configForAction(context)
        const pageId = typed(input, 'pageId')
        if (!pageId) return { message: { tone: 'error', text: 'Choose a Page first.' } }
        const chosen = await selectPage(context.req, config, pageId)
        if (!chosen.ok) throw refuse(chosen)
        const done = await chooseSingles(context)
        return again(context, { tone: 'success', text: `The Page is saved.${chosenText(done)}` })
    },

    'select-catalog': async (context, input) => {
        const config = await configForAction(context)
        const listed = await listCatalogs(config)
        if (!listed.ok) throw refuse(listed)
        const catalog = listed.catalogs.find((one) => one.id === typed(input, 'catalogId'))
        if (!catalog) return { message: { tone: 'error', text: 'Choose a catalogue first.' } }
        await selectCatalog(context.req, config, catalog)
        return again(context, { tone: 'success', text: `Catalogue “${catalog.name}” is the one this site syncs to.` })
    },

    'create-catalog': async (context, input) => {
        const config = await configForAction(context)
        const name = typed(input, 'newCatalogName')
        if (!name) return { message: { tone: 'error', text: 'Type a name for the new catalogue.' } }
        const created = await createCatalog(context.req, config, name, typed(input, 'businessId') || undefined)
        if (!created.ok) throw refuse(created)
        return again(context, { tone: 'success', text: `Created catalogue “${name}” and selected it for this site.` })
    },

    'select-pixel': async (context, input) => {
        const config = await configForAction(context)
        const pixelId = typed(input, 'pixelId')
        if (!pixelId) return { message: { tone: 'error', text: 'Choose a Pixel first.' } }
        const listed = await listPixels(config)
        const businessId = listed.ok ? listed.pixels.find((pixel) => pixel.id === pixelId)?.businessId : undefined
        const chosen = await selectPixel(context.req, config, pixelId, businessId)
        if (!chosen.ok) throw refuse(chosen)
        return again(context, { tone: 'success', text: `Pixel “${chosen.name}” is the one this site uses.` })
    },

    'create-pixel': async (context, input) => {
        const config = await configForAction(context)
        const name = typed(input, 'newPixelName')
        if (!name) return { message: { tone: 'error', text: 'Type a name for the new Pixel.' } }
        const businessId = typed(input, 'businessId') || undefined
        const created = await createPixel(context.req, config, name, businessId)
        if (created.ok) return again(context, { tone: 'success', text: `Created Pixel “${name}” and selected it for this site.` })
        // Meta wants its Pixel terms accepted first, which only a person can do on a Meta page. The window is opened, and the Pixel is made again when it closes.
        if (created.termsUrl) {
            return {
                message: { tone: 'warning', text: `${created.error} Meta's window opens so you can accept the terms. When you close it, the Pixel is made.` },
                popup: { url: created.termsUrl, width: 900, height: 760, waitFor: 'closed', ifBlocked: 'link', then: { action: 'create-pixel', params: { newPixelName: name, ...(businessId ? { businessId } : {}) } } },
            }
        }
        throw refuse(created)
    },

    'select-number': async (context, input) => {
        const config = await configForAction(context)
        const numberId = typed(input, 'numberId')
        if (!numberId) return { message: { tone: 'error', text: 'Choose a number first.' } }
        const chosen = await selectNumber(context.req, config, numberId)
        if (!chosen.ok) throw refuse(chosen)
        return again(context, chosen.webhookWarning
            ? { tone: 'warning', text: `${chosen.displayPhone} is saved, but Meta did not accept the webhook subscription: ${chosen.webhookWarning}` }
            : { tone: 'success', text: `${chosen.displayPhone} is the number this site sends WhatsApp from.` })
    },

    disconnect: async (context) => {
        const config = await configForAction(context)
        const done = await disconnect(context.req, config)
        if (!done.ok) throw refuse(done)
        return again(context, { tone: 'success', text: 'Disconnected. Log in again to choose a Page.' })
    },
}
