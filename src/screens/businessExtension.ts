import type { ActionFn, Block, ScreenFn } from 'opscms-sdk'

import { uninstallBusinessExtension } from '../connect/service'
import { META_OAUTH_MESSAGE_SOURCE } from '../oauth/popupResult'
import { getMetaAppCredentials } from '../utils/metaApp'
import { configForAction, configOf, drawn, refuse, savedFields } from './shared'

/**
 * "Set up with Meta" (Meta's Business Extension), on the Pixel tab. Meta's own window makes or picks the business and the Pixel, takes the owner through Meta's
 * terms, and gives the platform a server token for the Conversions API. Meta must have approved the platform's app for this window first; until then the Pixel is
 * chosen by hand from the connect panel.
 */

async function blocksFor(config: Awaited<ReturnType<typeof configOf>>, query: Record<string, string>): Promise<Block[]> {
    const blocks: Block[] = [{ type: 'heading', level: 3, text: 'Set up with Meta' }]
    if (!config) return [...blocks, { type: 'alert', tone: 'info', text: 'Save the document first, then Set up with Meta will be available.' }]
    if (!getMetaAppCredentials()) return [...blocks, { type: 'alert', tone: 'warning', text: 'The platform\'s Meta app is not set. Ask the platform owner to enter its App ID and secret in Platform Settings.' }]
    if (query.meta_oauth_error) blocks.push({ type: 'alert', tone: 'error', text: query.meta_oauth_error })
    if (config.fbeExternalBusinessId) {
        return [
            ...blocks,
            { type: 'alert', tone: 'success', text: config.pixelId ? `Set up with Meta. Pixel ${String(config.pixelId)}.` : 'Set up with Meta.' },
            { type: 'text', muted: true, text: 'Change the business, Pixel or ad account in Meta\'s own window. Remove takes this site\'s connection off Meta and clears the Pixel here.' },
            { type: 'button', label: 'Manage in Meta', tone: 'secondary', action: { action: 'fbe-manage' } },
            {
                type: 'button', label: 'Remove', tone: 'danger', action: { action: 'fbe-remove' },
                confirm: { title: 'Remove the Meta setup?', text: 'The connection is taken off Meta and the Pixel is cleared here. The Facebook login is not changed.', confirmLabel: 'Remove' },
            },
        ]
    }
    return [
        ...blocks,
        { type: 'text', muted: true, text: 'Meta opens its own window. There you choose or create the business and its Pixel, and accept Meta\'s terms. The Pixel then fills in here, and the site loads it.' },
        { type: 'button', label: 'Set up with Meta', tone: 'primary', action: { action: 'fbe-start' } },
    ]
}

export const businessExtensionScreen: ScreenFn = async (context) => drawn(await blocksFor(await configOf(context), context.query ?? {}))

const again = async (context: Parameters<ActionFn>[0], message?: { tone: 'success' | 'warning' | 'error' | 'info'; text: string }) => ({
    screen: drawn(await blocksFor(await configOf(context), {})),
    saved: await savedFields(context),
    ...(message ? { message } : {}),
})

export const businessExtensionActions: Record<string, ActionFn> = {
    'fbe-start': async (context) => {
        const config = await configForAction(context)
        return {
            popup: {
                url: `/api/meta-fbe/start?configId=${encodeURIComponent(String(config.id))}&popup=1`,
                width: 900,
                height: 760,
                waitFor: 'message',
                messageSource: META_OAUTH_MESSAGE_SOURCE,
                ifBlocked: 'same-tab',
                then: { action: 'fbe-after' },
            },
        }
    },

    'fbe-after': async (context, input) => {
        const fresh = await configOf(context)
        if (input.ok === false) return again(context, { tone: 'error', text: typeof input.error === 'string' && input.error ? input.error : 'Meta did not finish the setup.' })
        return again(context, fresh?.pixelId ? { tone: 'success', text: `Meta set up Pixel ${String(fresh.pixelId)}. The site loads it for visitors who allow marketing cookies.` } : undefined)
    },

    'fbe-manage': async (context) => {
        const config = await configForAction(context)
        return { popup: { url: `/api/meta-fbe/manage?configId=${encodeURIComponent(String(config.id))}`, width: 900, height: 760, waitFor: 'closed', ifBlocked: 'link' } }
    },

    'fbe-remove': async (context) => {
        const config = await configForAction(context)
        const removed = await uninstallBusinessExtension(context.req, config)
        if (!removed.ok) throw refuse(removed)
        return again(context, removed.warning ? { tone: 'warning', text: removed.warning } : { tone: 'success', text: 'Removed. Meta no longer sends this site\'s Pixel through the Business Extension.' })
    },
}
