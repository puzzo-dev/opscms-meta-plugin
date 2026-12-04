/**
 * What Disconnect writes. These are the values the Facebook login stored for
 * one site: tokens, Page, Instagram, catalog, Pixel, and WhatsApp. The site
 * row itself, its label, and the shop URL template stay, so the owner can
 * connect a different Facebook account without retyping the site. With
 * `keepPixel` (the site set its Pixel up through the Business Extension) the
 * Pixel and its business stay too.
 */
export function clearedMetaUserConnection(options: { keepPixel?: boolean } = {}): Record<string, string | false | null> {
    const cleared: Record<string, string | false | null> = {
        accessToken: null,
        oauthUserAccessToken: null,
        oauthExpiresAt: null,
        facebookPageId: null,
        facebookPageName: null,
        instagramBusinessAccountId: null,
        instagramUsername: null,
        businessManagerId: null,
        pixelId: null,
        pixelEnabled: false,
        catalogId: null,
        catalogEnabled: false,
        whatsappPhoneNumberId: null,
        whatsappBusinessAccountId: null,
        whatsappEnabled: false,
        authMethod: 'manual',
        connectionStatus: 'disconnected',
    }
    // A Pixel the Business Extension set up belongs to that connection, not this login: removing it is the Business Extension's own step.
    if (options.keepPixel) {
        delete cleared.pixelId
        delete cleared.pixelEnabled
        delete cleared.businessManagerId
    }
    return cleared
}
