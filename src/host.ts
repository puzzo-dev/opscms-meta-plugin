import { platform } from 'opscms-sdk'

import type { MetaHost } from './types/host'

/**
 * What the plugin asks of the platform beyond Payload, in the shape the plugin's code takes it (`MetaHost`), made from the platform's services when it is asked.
 * A test passes its own instead.
 */
export function platformHost(): MetaHost {
    return {
        emitSystemEvent: (payload, eventName, event, req) => platform().automation.emitSystemEvent(payload, eventName, event, req),
        ensureEventHandler: (payload, eventName, site) => platform().automation.ensureEventHandler(payload, eventName, site),
        rateLimit: {
            check: async (key, maxRequests, windowMs) => ({ allowed: (await platform().rateLimit.check(key, maxRequests, windowMs)).allowed }),
            clientIp: (req) => platform().rateLimit.clientIp(req),
        },
        // A platform without the check answers false: no Pixel event is taken from a browser it cannot vouch for.
        isSiteOrigin: async (payload, siteSlug, origin) => (await platform().sites.originAllowed?.(payload, origin, siteSlug)) ?? false,
    }
}
