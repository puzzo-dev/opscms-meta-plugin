import { connectFlow, definePlugin, platform } from 'opscms-sdk'
import type { NotificationChannelProvider } from 'opscms-sdk'

import { attachCommerceCatalogSync } from './catalogHooks'
import { MetaApprovals } from './collections/MetaApprovals'
import { MetaConfig } from './collections/MetaConfig'
import { metaDocs } from './docs'
import { metaCatalogFeedEndpoint } from './endpoints/metaCatalogFeed'
import { metaFbeManageEndpoint, metaFbeStartEndpoint } from './endpoints/metaBusinessExtension'
import { createMetaLoginEndpoints } from './endpoints/metaLogin'
import { metaOAuthCallbackEndpoint, metaOAuthStartEndpoint } from './endpoints/metaOAuth'
import { createMetaPixelEventsEndpoint } from './endpoints/metaPixelEvents'
import { createMetaWebhookEndpoints } from './endpoints/metaWebhook'
import { threadsOAuthCallbackEndpoint, threadsOAuthStartEndpoint } from './endpoints/threadsOAuth'
import { metaEvents } from './events'
import { attachFacebookLogin } from './fields/facebookIdField'
import { platformHost } from './host'
import { createTemplateStatusJob } from './jobs/templateStatus'
import { metaManifest } from './manifest'
import { migration } from './migrations'
import { withMetaRules } from './rules'
import { triggerMetaConversionStep } from './steps/triggerMetaConversion'
import { metaWhatsAppChannel } from './channels/whatsapp'
import { attachTemplateHooks } from './templates/hooks'
import { metaPixelTag } from './sync/pixelTag'

/**
 * Meta Business Suite: a site's connection to Meta.
 *
 *  - `meta-config`: the connection, one per site. The tokens are saved as the platform keeps secrets (under the site's own key). A site connects by logging in
 *    with Facebook (the connect panel), which fills in its Page, Instagram account, catalogue, Pixel and WhatsApp number, or by typing a token.
 *  - the Pixel: a site with one switched on is served it with its analytics integrations, and `POST /api/meta-events` takes the server copy of each browser event
 *    for the Conversions API. The workflow step "Trigger Meta Conversion Event" sends one from a workflow.
 *  - the Commerce catalogue: a product saved in the shop's catalogue goes to the site's Meta catalogue (the shop is a separate plugin the site may not have).
 *  - WhatsApp: a site that chose a number sends the platform's messages from it, its message templates are sent to Meta for approval (`meta-approvals`), and Meta's
 *    webhook reports the result.
 *  - "Continue with Facebook" on the admin sign-in page, for people who already have an account.
 *
 * It is a package of its own (`opscms-meta-plugin`): it reaches the platform only through `opscms-sdk`, and it creates its tables when installed and drops them
 * when removed (`migrations.ts`).
 */
export const metaPlugin = definePlugin({
    manifest: metaManifest,
    collections: [MetaConfig, MetaApprovals].map(withMetaRules),
    endpoints: [
        metaCatalogFeedEndpoint,
        // Each connection made in the browser is finished only in the browser that started it (the platform keeps the cookie). "Set up with Meta" returns to the same address as the login.
        connectFlow(metaOAuthStartEndpoint, { role: 'start', callback: '/meta-oauth/callback' }),
        connectFlow(metaFbeStartEndpoint, { role: 'start', callback: '/meta-oauth/callback' }),
        connectFlow(metaOAuthCallbackEndpoint, { role: 'callback', collection: 'meta-config', errorParam: 'meta_oauth_error' }),
        metaFbeManageEndpoint,
        connectFlow(threadsOAuthStartEndpoint, { role: 'start', callback: '/threads-oauth/callback' }),
        connectFlow(threadsOAuthCallbackEndpoint, { role: 'callback', collection: 'meta-config', errorParam: 'threads_oauth_error' }),
        ...createMetaWebhookEndpoints(platformHost()),
        ...createMetaLoginEndpoints(platformHost()),
        createMetaPixelEventsEndpoint(platformHost()),
    ],
    jobs: [createTemplateStatusJob(platformHost())],
    events: metaEvents,
    docs: metaDocs,
    workflowSteps: [triggerMetaConversionStep],
    notificationChannels: [metaWhatsAppChannel as NotificationChannelProvider<unknown>],
    migrations: [migration],
    extend: (config) => {
        // A site with a Pixel switched on is served it with its analytics integrations; the storefront does the rest.
        platform().siteTags?.offer('meta-pixel', metaPixelTag)
        // The collection people sign in to gets the Facebook link, and the notification templates and the shop's catalogue what Meta needs of them.
        const usersSlug = (config.admin?.user as string | undefined) ?? 'users'
        const host = platformHost()
        return {
            ...config,
            collections: (config.collections ?? []).map((collection) => attachFacebookLogin(attachTemplateHooks(attachCommerceCatalogSync(collection), host), usersSlug)),
        }
    },
})

export { metaManifest } from './manifest'
