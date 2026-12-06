import type { Endpoint, PayloadRequest } from 'payload'

import { sendConversionEvent } from '../sync/conversionsApi'
import { hashContact } from '../sync/leadContact'
import { readPixelEvent } from '../sync/pixelEvent'
import type { LogFn } from '../types'
import type { MetaHost } from '../types/host'
import type { PixelEvent } from '../types/pixel'
import { getMetaCredentials } from '../utils/metaCredentials'

/**
 * The server copy of what a visitor's browser reports to a site's Pixel.
 *
 *   POST /api/meta-events?site=<slug>      a JSON body sent as plain text, so the browser needs no preflight request
 *
 * The page fires an event on its Pixel and sends the same event here with the same event ID; it is passed to Meta's Conversions API with the visitor's address and
 * browser, and Meta counts the pair once. It is public, as the Pixel itself is, and held to the site's own address (Origin), a short list of event names, a few small
 * values and a per-visitor limit. The answer does not wait for Meta.
 */

const VISITOR_LIMIT = { max: 120, windowMs: 60_000 }
const MAX_BODY = 4096
const SLUG = /^[a-z0-9-]{1,80}$/i
const IP = /^[0-9a-fA-F:.]{3,45}$/

const refuse = (status: number, error: string): Response => Response.json({ error }, { status })

/** What the event says beyond who sent it: its value, and the catalogue products it is about (Meta matches the event to the site's catalogue by these IDs). */
function eventCustomData(event: PixelEvent): Record<string, unknown> | undefined {
    const data: Record<string, unknown> = {}
    if (event.currency) {
        data.value = event.value
        data.currency = event.currency
    }
    if (event.contentIds) {
        data.content_ids = event.contentIds
        data.content_type = 'product'
    }
    return Object.keys(data).length ? data : undefined
}

/**
 * The visitor's address, for Meta to match the event with. Cloudflare, in front of the platform, gives it in `cf-connecting-ip` and replaces any value a caller
 * sent; without Cloudflare the host's own reading of its proxies is used. It is only passed to Meta with the visitor's own event; the limit per visitor keeps
 * to the host's reading.
 */
function visitorAddress(req: PayloadRequest, hostReading: string): string | undefined {
    const cloudflare = req.headers.get('cf-connecting-ip')?.trim()
    if (cloudflare && IP.test(cloudflare)) return cloudflare
    return IP.test(hostReading) ? hostReading : undefined
}

/** Passes one checked event to Meta. A page view a visit is far too many to log, so only what went wrong is written down. */
async function deliver(payload: PayloadRequest['payload'], siteSlug: string, event: PixelEvent, ip: string | undefined, userAgent: string | undefined): Promise<void> {
    const creds = await getMetaCredentials(payload, siteSlug)
    if (!creds?.pixelId) return
    const log: LogFn = (level, message) => {
        if (level !== 'info') payload.logger.warn(`${message} (site ${siteSlug})`)
    }
    const customData = eventCustomData(event)
    await sendConversionEvent(
        creds,
        {
            eventName: event.eventName,
            eventId: event.eventId,
            eventSourceUrl: event.url,
            userData: {
                clientIpAddress: ip,
                clientUserAgent: userAgent,
                fbp: event.fbp,
                fbc: event.fbc,
                // Who it is about, hashed here; the clear values are not kept or logged.
                ...(event.contact || event.externalId ? hashContact({ ...event.contact, externalId: event.externalId }, process.env.WHATSAPP_DEFAULT_COUNTRY_CODE ?? '234') : {}),
            },
            ...(customData ? { customData } : {}),
        },
        log,
    )
}

export function createMetaPixelEventsEndpoint(host?: MetaHost): Endpoint {
    return {
        path: '/meta-events',
        method: 'post',
        handler: async (req) => {
            // Without the host's list of a site's addresses and its limiter there is nothing to hold a public endpoint to, so it takes nothing.
            if (!host?.isSiteOrigin || !host.rateLimit) return refuse(404, 'Not available')

            const siteSlug = typeof req.query?.site === 'string' && SLUG.test(req.query.site) ? req.query.site : null
            if (!siteSlug) return refuse(400, 'Missing site')

            const origin = req.headers.get('origin')
            if (!origin || !(await host.isSiteOrigin(req.payload, siteSlug, origin))) return refuse(403, 'Not this site’s page')

            const visitor = host.rateLimit.clientIp(req)
            const verdict = await host.rateLimit.check(`meta-event:${visitor}`, VISITOR_LIMIT.max, VISITOR_LIMIT.windowMs)
            if (!verdict.allowed) return refuse(429, 'Too many events')

            if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return refuse(413, 'Too large')
            const text = req.text ? await req.text() : ''
            if (text.length > MAX_BODY) return refuse(413, 'Too large')
            const event = readPixelEvent(text, origin)
            if (!event) return refuse(400, 'Not an event')

            const userAgent = req.headers.get('user-agent')?.slice(0, 500) || undefined
            void deliver(req.payload, siteSlug, event, visitorAddress(req, visitor), userAgent).catch((err) =>
                req.payload.logger.warn(`[MetaPixelEvents] ${event.eventName} for ${siteSlug} was not sent: ${err instanceof Error ? err.message : String(err)}`),
            )
            return new Response(null, { status: 202 })
        },
    }
}
