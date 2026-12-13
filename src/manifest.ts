import { definePluginManifest } from 'opscms-sdk'

/**
 * What the platform shows of the plugin on its Plugins page. The key (`meta-ads`) and the name (Meta Business Suite) stay as sites know them. A site that has the plugin under its
 * earlier package name (`opscms-meta-plugin`) keeps its settings, because that name is a legacy key.
 */
export const metaManifest = definePluginManifest({
    key: 'meta-ads',
    name: 'Meta Business Suite',
    description: 'Facebook and Instagram pages, WhatsApp Business messaging, ad campaigns, and Meta Pixel / Conversions API tracking.',
    category: 'marketing',
    icon: 'icon.svg',
    legacyKeys: ['opscms-meta-plugin'],
    releases: [
        {
            version: '1.0.2',
            date: '2026-12-13',
            notes: [
                '"Continue with Facebook" on the sign-in page is a Facebook-blue button again (a link the platform draws as a button, SDK 0.2.1). On a platform that does not draw it so, it is the plain link.',
                'Version 1.0.1 was published with a manifest that still said 1.0.0, so the platform could not load it. Use 1.0.2.',
            ],
        },
        {
            version: '1.0.0',
            date: '2026-12-12',
            notes: [
                'The plugin is installed from the Plugins page. It is no longer part of the platform, so an update does not need a deploy. It needs a platform that installs plugin bundles (opscms-sdk 0.2.0).',
                'The connect panel, the Pixel list, the catalogue panel, the Threads panel, "Set up with Meta" and the "Continue with Facebook" button are drawn by the platform. When you log in with Facebook and there is exactly one Page, catalogue, Pixel or WhatsApp number to choose, the Page and the choices after it are made for you once the login window closes. If the login ends in the same tab instead, press "Use this Page" yourself.',
                'The tokens are encrypted under the site\'s own key, as every other secret of the platform. Tokens saved before are moved by the platform\'s re-key script, and the plugin cannot read one until then.',
                'The platform\'s Meta app (App ID, secret, webhook token, Threads app) is asked of the platform. The plugin keeps no copy and reads none from the server\'s environment.',
                'The plugin asks the shop (E-Commerce) for the shop\'s currency and for the products in a bundle\'s variant. It reads none of the shop\'s records except the products it sends to the catalogue.',
                'Removed: the endpoints the panel used (`/meta-oauth/pages`, `/select-page`, `/pixels`, `/select-pixel`, `/disconnect`, `/me`, `/meta-catalog/catalogs`, `/create`, `/select`, `/sync`, `/meta-whatsapp/*`, `/meta-fbe/uninstall`). They served only the admin\'s own panels, which are now screens and actions. The plugin no longer takes a timezone or currency option for "Set up with Meta": the timezone is Africa/Lagos and the currency the shop\'s.',
                'The plugin creates its tables when installed (migration meta-ads:20261212_120000_create_tables). A site that has them already keeps them. The unused column `meta_config.catalog_item_url_template` is dropped.',
            ],
        },
        {
            version: '0.12.0',
            date: '2026-12-09',
            notes: ['Every product links to <website>/item/<number>. The Catalog Item Url Template setting is removed, and a site with no Website URL is told so.'],
        },
    ],
})
