import type { PluginDocGroup } from 'opscms-sdk'

/**
 * The plugin's sections of the platform's API reference, shown while the plugin is installed (`definePlugin({ docs })`). Each statement is written from the
 * code of the endpoint it describes (src/endpoints).
 */
export const metaDocs: PluginDocGroup[] = [
    {
        id: 'meta-pixel',
        title: 'Meta Pixel events from a site’s pages',
        intro:
            'Provided by the Meta plugin. A site with a Pixel is served it with its analytics integrations (provider `meta`, with the Pixel ID and this address), and loads it for visitors who allow marketing cookies. Each event goes to Meta twice with one ID, from the browser and from the platform (Conversions API), and Meta counts it once.',
        endpoints: [
            {
                method: 'POST',
                path: '/meta-events',
                summary: 'The platform’s copy of an event the page gave its Pixel. The body is JSON sent as plain text, so the browser needs no preflight request.',
                audience: 'site-origin',
                parameters: [
                    { name: 'site', in: 'query', description: 'The site’s slug.', required: true },
                    { name: 'eventName', in: 'body', description: '`PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Purchase`, `Lead` or `CompleteRegistration`.', required: true },
                    { name: 'eventId', in: 'body', description: 'The ID the page gave the same event on its Pixel.', required: true },
                    { name: 'url', in: 'body', description: 'The page’s address, on the same origin as the request. Its query and fragment are not passed on.', required: true },
                    { name: 'fbp', in: 'body', description: 'The `_fbp` cookie.' },
                    { name: 'fbc', in: 'body', description: 'The `_fbc` cookie, or the ad click the visitor arrived with.' },
                    { name: 'value', in: 'body', description: 'The amount, taken only together with `currency`.' },
                    { name: 'currency', in: 'body', description: 'Three capital letters.' },
                    { name: 'contentIds', in: 'body', description: 'The catalogue item IDs the event is about (a product page’s items, what went in the cart, what was bought), up to 50. Passed on as `content_ids` with `content_type` `product`, which is how Meta matches the event to the site’s catalogue.' },
                ],
                returns: '202, without waiting for Meta. Nothing is sent for a site without a Pixel. The visitor’s address passed on is the one Cloudflare gives (`cf-connecting-ip`), else the platform’s own reading of its proxies.',
                errors: [[400, 'No site, or not an event.'], [403, 'The request is not from the site’s own address.'], [413, 'Body too large.'], [429, 'More than 120 events a minute from one visitor.']],
                notes: ['No answer is given for a platform that cannot say which addresses are a site’s own: the endpoint then takes nothing (404).'],
            },
        ],
    },
    {
        id: 'meta-catalog',
        title: 'Meta catalogue feed and WhatsApp webhook',
        intro:
            'Provided by the Meta plugin. Meta fetches the catalogue feed, and sends the changes of a site’s WhatsApp message templates to the webhook. The platform’s Meta app holds the verify token and the secret.',
        endpoints: [
            {
                method: 'GET',
                path: '/meta-catalog/feed',
                summary: 'The site’s products as a CSV feed, for Commerce Manager to fetch.',
                audience: 'public',
                parameters: [{ name: 'site', in: 'query', description: 'The site’s slug.', required: true }],
                returns: 'The CSV.',
                errors: [[400, 'No `site`, no source collection, or the site has no website address to make product links from.'], [404, 'No such site, or Commerce Catalog is not on for it.']],
            },
            {
                method: 'GET',
                path: '/meta-webhook',
                summary: 'Meta’s check of the webhook address: it sends a challenge and the verify token typed into the platform’s Meta app.',
                audience: 'public',
                parameters: [
                    { name: 'hub.mode', in: 'query', description: '`subscribe`.', required: true },
                    { name: 'hub.verify_token', in: 'query', description: 'Must be the verify token of the platform’s Meta app.', required: true },
                    { name: 'hub.challenge', in: 'query', description: 'Echoed back as the body.', required: true },
                ],
                returns: 'The challenge, as plain text.',
                errors: [[403, 'The token is wrong, or none is set.']],
            },
            {
                method: 'POST',
                path: '/meta-webhook',
                summary: 'Meta reports a change of a WhatsApp message template (approved, rejected, paused, recategorised, quality or parts changed). The platform raises the matching event for each site that connected that business account.',
                audience: 'signed',
                parameters: [{ name: 'x-hub-signature-256', in: 'header', description: 'HMAC-SHA256 of the raw body under the Meta app’s secret.', required: true }],
                returns: '200 with how many events were handled.',
                errors: [[400, 'The body is not JSON.'], [401, 'The signature is wrong.'], [500, 'Not every event could be handled: Meta sends it again.'], [503, 'The Meta app is not set on this platform.']],
            },
        ],
    },
    {
        id: 'platform-sign-in',
        title: 'Signing in to the platform with Facebook',
        intro:
            'Provided by the Meta plugin when the Meta app is configured. The person must already have an account: signing in with Facebook never creates one. A Facebook account is joined to a platform account when the emails are the same.',
        endpoints: [
            {
                method: 'GET',
                path: '/meta-login/status',
                summary: 'Whether the "Continue with Facebook" button should be shown (Meta is set up on this server).',
                audience: 'public',
                returns: '`{ enabled }`.',
            },
            {
                method: 'GET',
                path: '/meta-login/start',
                summary: 'Sends the browser to Facebook, asking only for the person\'s name and email, and sets a one-time cookie that guards against forged sign-ins.',
                audience: 'public',
                returns: 'A 302 redirect to Facebook.',
                errors: [[429, 'Too many attempts.']],
            },
            {
                method: 'GET',
                path: '/meta-login/callback',
                summary: 'Where Facebook sends the browser back. Signs the person in, or returns them to the login page with a reason.',
                audience: 'public',
                parameters: [
                    { name: 'code', in: 'query', description: 'The code Facebook issued.', required: true },
                    { name: 'state', in: 'query', description: 'Must match the one-time cookie set by `/start`.', required: true },
                ],
                returns: 'A 302 redirect to `/admin` with the session cookie, or to `/admin/login?fb_error=<code>` where the code is `denied`, `state`, `no_email`, `no_account`, `suspended`, `not_allowed` (the platform owner), `two_factor` (the account uses two-factor sign-in), `conflict`, `not_configured` or `failed`.',
                notes: ['An account that is suspended is refused, and one already joined to a different Facebook account is not overwritten. The platform owner (super-admin) and any account with two-factor sign-in on are refused too: they sign in with email, password and, if on, a code.'],
            },
            {
                method: 'POST',
                path: '/meta-login/unlink',
                summary: 'A signed-in person disconnects their own Facebook account.',
                audience: 'signed-in',
                returns: '`{ unlinked: true }`.',
                errors: [[401, 'Not signed in.']],
            },
        ],
    },
]
