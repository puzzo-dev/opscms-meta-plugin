/**
 * Types of the site's Pixel: what the storefront is told to load, and what a visitor's browser reports to this server.
 */

/** A tag the host serves with the site's analytics integrations; the storefront loads it for visitors who allow marketing cookies. */
export interface SitePixelTag {
    id: string
    label: string
    provider: 'meta'
    /** The Pixel ID (public: it is in every page that loads the Pixel). */
    trackingId: string
    /** Where the page sends the server copy of each event. Absent when the CMS does not know its own address. */
    serverUrl?: string
    isActive: true
}

/** The site a tag is asked for. */
export interface TagSite {
    id: string | number
    slug: string
}

/** One event as a page reported it, after checking. */
export interface PixelEvent {
    eventName: string
    /** The same ID the page gave its Pixel, by which Meta counts the pair once. */
    eventId: string
    /** The page's address without its query or fragment, which can carry what a visitor typed. */
    url: string
    /** The Pixel's own browser cookie. */
    fbp?: string
    /** The ad click the visitor came from. */
    fbc?: string
    value?: number
    currency?: string
    /** The catalogue IDs of the products the event is about (a product page, what went in the cart, what was bought): Meta matches the event to the catalogue's items by them. */
    contentIds?: string[]
    /** What is known of the person: what a form gave, or the details of the customer who is signed in. Hashed before it goes to Meta; never kept. */
    contact?: PixelContact
    /** The ID the page knows the person by: the customer's own, or else a random one kept for the visitor. */
    externalId?: string
}

/** Who an event is about, as the page's form had it. */
export interface PixelContact {
    email?: string
    phone?: string
    firstName?: string
    lastName?: string
}
