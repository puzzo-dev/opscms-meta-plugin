import { bundleFromPlugin } from 'opscms-sdk'

import { metaPlugin } from './index'
import { keepCapabilities } from './shop'
import { businessExtensionActions, businessExtensionScreen } from './screens/businessExtension'
import { connectActions, connectScreen } from './screens/connect'
import { loginScreen } from './screens/login'
import { catalogScreen, panelActions, pixelScreen, threadsScreen } from './screens/panels'
import { ROLES } from './screens/shared'

/** The file the platform installs (`dist/plugin.js`). */
export default bundleFromPlugin(metaPlugin, {
    manifest: {
        // Meta's Graph API and Threads' own API, and nothing else: the plugin calls no other address.
        network: ['graph.facebook.com', 'graph.threads.net', 'graph.threads.com', 'www.facebook.com', 'threads.com'],
        provides: {},
    },
    // Kept to ask the shop, when one is installed, for its currency and the products in a bundle.
    capabilities: (service) => keepCapabilities(service),
    screens: [
        { id: 'connect', fn: connectScreen, roles: ROLES },
        { id: 'business-extension', fn: businessExtensionScreen, roles: ROLES },
        { id: 'pixel', fn: pixelScreen, roles: ROLES },
        { id: 'catalog', fn: catalogScreen, roles: ROLES },
        { id: 'threads', fn: threadsScreen, roles: ROLES },
        { id: 'login', fn: loginScreen, public: true },
    ],
    actions: [
        ...Object.entries({ ...connectActions, ...businessExtensionActions, ...panelActions }).map(([id, fn]) => ({ id, fn, roles: ROLES, rateLimitPerMinute: id === 'connect-start' || id.startsWith('create') || id.endsWith('-create') ? 20 : 60 })),
    ],
    slots: { login: [{ screen: 'login' }] },
})
