# Changelog

## 1.0.2

- **Use this instead of 1.0.1.** 1.0.1 was published with the plugin's own manifest still saying 1.0.0, so the platform refused to load it. 1.0.2 is the same change with the manifest right.
- **"Continue with Facebook" is a Facebook-blue button again** (a link the platform draws as a button, SDK 0.2.1). On an older platform it is the plain link.

## 1.0.1 (withdrawn: its manifest said 1.0.0)

- **"Continue with Facebook" on the sign-in page is a Facebook-blue button again.** The 1.0.0 screen drew it as a plain link. It needs a platform that draws a link as a button (SDK 0.2.1); on an older platform it is the plain link.

## 1.0.0

- **The plugin is installed from the Plugins page.** It is no longer part of the platform, so an update does not need a deploy. It needs a platform that installs plugin bundles (opscms-sdk 0.2.0).
- **The panels are drawn by the platform.** The connect panel, the Pixel list, the catalogue panel, the Threads panel, "Set up with Meta" and the "Continue with Facebook" button are screens of the plugin. When you log in with Facebook and there is exactly one Page, catalogue, Pixel or WhatsApp number to choose, it is chosen for you once the login window closes. If the login ends in the same tab, press "Use this Page" yourself.
- **Tokens are encrypted under the site's own key.** Tokens saved before are moved by the platform's re-key script. The plugin cannot read one until then, and a site with such a token logs in with Facebook again.
- **The platform's Meta app** (App ID, secret, webhook token, Threads app) is asked of the platform. The plugin reads none from the server's environment.
- **The shop is asked, not read.** The plugin asks the shop for the shop's currency and for the products in a bundle's variant.
- **Removed:** the endpoints the old panels used (`/meta-oauth/pages`, `/select-page`, `/pixels`, `/select-pixel`, `/disconnect`, `/me`, `/meta-catalog/catalogs`, `/create`, `/select`, `/sync`, `/meta-whatsapp/*`, `/meta-fbe/uninstall`). They are now actions of the screens.
- **Removed:** the timezone and currency options of "Set up with Meta". The timezone is Africa/Lagos and the currency is the shop's.
- **No currency is guessed.** Version 0.11.1 used naira when it could not read the shop's currency. Now the shop plugin's currency is used when the site has a shop, and otherwise: the catalogue feed answers that the site has no shop (409), a catalogue item is left out rather than priced, "Set up with Meta" does not tell Meta a currency, and a conversion event is sent without its value (the log says why), because Meta refuses a value with no currency.
- **The plugin makes its tables when installed.** A site that has them keeps them. The unused column `meta_config.catalog_item_url_template` is dropped.

## 0.12.0

- The plugin names its own events and declares them to the platform, which offers them to workflows from the plugin itself.
- **Product links are made by the plugin.** Every product links to `<Website URL>/item/<number>`. The **Catalog Item Url Template** setting is gone.
- **Before you update:** the shop's website must answer `/item/<number>`, and the site must have its Website URL. After the update, press **Sync commerce products now** once, so that Meta takes the new links.
- The database column of the old setting stays, unused, until the plugin carries its own database changes.

## 0.11.1

- **Trigger Meta Conversion Event takes the currency by itself.** Left empty, the step's Currency box means the order's currency, else the shop's. It is no longer filled with `NGN`. A box that was filled that way still says `NGN` until the platform clears it.

## 0.11.0

- **Catalogue prices carry the shop's currency** (E-Commerce 1.16.0), in the sync and in the feed. They were always sent as naira. The host passes `shopCurrency` in the plugin's options; without it, naira as before. After a shop changes its currency, press **Sync** so Meta takes the prices again.
- **Set up with Meta** tells Meta the shop's currency too, unless the platform names one in `businessExtension.currency`.

## 0.10.0

### Added

- **Each variant of a product bundle (E-Commerce 1.15.0) gets a product set in the Meta catalog**, holding the products in that variant, named as its catalogue item is titled ("Berry Blast · 250ml · Alcoholic"). It is made and rewritten when the bundle is saved and by the **Sync** button, and removed when the variant or the bundle is removed. The variant itself is sent as a product with its own price, as any catalogue item is.
- Only sets this plugin made are changed or removed (they carry the reference `bundle-item-<number>`). A set made by hand in Commerce Manager is left alone.
- A bundle has no category, so where the item page URL template uses `{category.slug}`, a bundle's link takes the bundle's own page name.

Meta refuses two sets with the same products, so of two bundles that differ only in quantities, the second gets no set (the Sync button says so). Meta also keeps a set that a live ad uses.

## 0.9.5

### Fixed

- **A Lead sent from a site's form had only the visitor's browser and address to match on (Events Manager: IP address, user agent, `fbp` and `fbc` at 100%, nothing else).** The server copy of a Pixel event (`POST /api/meta-events`) now takes who the event is about and sends it to Meta as SHA-256 hashes: `contact` (email, phone, first and last name) as `em`, `ph`, `fn`, `ln`, and `externalId` as `external_id`. It does so on any event, because a customer who is signed in is a person on every event, and a visitor who is not signed in is known by an ID of their own. A value that is not usable (an email without an `@`, a phone number that is not 7 to 15 digits, an ID with other characters than letters, digits and `._:-`) is left out. The clear values are not kept or logged. A phone number typed without its country code takes the site's (`WHATSAPP_DEFAULT_COUNTRY_CODE`, 234 when it is not set).

- **A Lead sent from a workflow had no one to match it to (Events Manager: "0.0/10").** The Trigger Meta Conversion Event step sent only the email and phone written on the step. A step saved with them blank, or with `{{doc.email}}` on a form whose answers are under `doc.values`, sent nothing about the person (or hashed the text `{{doc.email}}`). The step now reads the email, phone, first and last name and the record's ID from the workflow when the step does not name them, and sends them as SHA-256 hashes (`em`, `ph`, `fn`, `ln`, `external_id`). A value that is not usable is left out instead of hashed.
- **The same record run through the step twice counted as two events.** The event now has an ID made from its name and the record's ID.

## 0.9.4

### Changed

- **The Facebook login no longer asks for `pages_manage_metadata`.** Nothing in the plugin changes a Page: it lists the Pages, and reads the Instagram account linked to the chosen Page. Meta grants `pages_manage_metadata` for changes such as subscribing a Page to webhooks, so Meta's permission screen asked for more than the plugin uses. The plugin's webhook is on the WhatsApp business account and needs `whatsapp_business_management`. A connection made with 0.9.3 or earlier keeps working.

## 0.9.3

### Fixed

- **The buttons in the connect steps did not line up with their fields.** In the Page, catalog, Pixel and WhatsApp steps, a button sat above or below the select or text box beside it. Payload adds a bottom margin to a field and a top and bottom margin to a button, and the row did not remove them. Now the row is as tall as the field, the button has the same height, and neither has the extra margin.
- **Button labels broke onto a second line.** "Create catalog", "Create New Pixel" and "Use this catalog" shrank when the text box was wide. A button label now stays on one line, and the field is the part that shrinks.
- **Disconnect said "Disconnecting…" while a Page, catalog, Pixel or number was saving.** The button now shows that text only while it disconnects.

## 0.9.2

### Fixed

- **Fields stayed hidden after connecting with Facebook until the page was reloaded.** The connect steps (Facebook login, Page, catalog, Pixel, WhatsApp number, Set up with Meta) save on the server. The form then got only some of the values, and Payload did not check again which fields to show. Catalog Id, Catalog Source Collection and Catalog Item Url Template stayed hidden on the Commerce Catalog tab, Pixel Id on the Pixel tab, the WhatsApp IDs on the WhatsApp tab, and the Access Token stayed empty. After each step the panel now reads the saved settings and gives them to the form, as a reload would. Payload then shows the fields they switch on. The saved values are not marked as unsaved changes, "Last Modified" is correct, and a field the person is typing in is not changed.
- **Choosing a Pixel did not save its business.** The Business Manager ID was set only in the form, so it was kept only if the person saved afterwards. Choosing a Pixel now saves the business it was listed under, as choosing a catalog does.
- **Sync products reported every product skipped when the link template had no placeholder.** A saved item page URL template without `{slug}` or `{category.slug}` gives no product a link. Sync now refuses it and says what to add: `{category.slug}` when each page is a category and its items are sizes of it (Avril Beetails: `https://avrilbeetails.com/adun/{category.slug}`), or `{slug}` when each item has its own page.

### Changed

- The README describes Set up with Meta, sending products to a catalog and the link template, the Pixel's product IDs and IP address, every endpoint, and how a new version reaches production.

## 0.9.1

### Fixed

- **The catalogue match rate stayed at 0%.** A Pixel event can carry the products it is about (`contentIds`, up to 50, the catalogue item IDs). They are sent to the Conversions API as `content_ids` with `content_type: "product"`, so Meta can match ViewContent, AddToCart, InitiateCheckout and Purchase to the catalogue.
- **Server events had no visitor IP address.** The Conversions API copy now carries the visitor's address from Cloudflare's `cf-connecting-ip` header when it is a valid IP, and otherwise from the address the platform reads. This raises Event Match Quality.

## 0.9.0

### Added

- **Set up with Meta (Meta Business Extension) on the Pixel tab.** Meta's own window makes or picks the business and the Pixel, and takes the owner through Meta's terms. The Pixel and Meta's server token are saved for the site. The Conversions API sends with that token first, and with the Page token when there is none. **Manage** opens Meta's window again, and **Remove** takes the setup away. The window returns through the existing `/api/meta-oauth/callback`. Disconnect keeps a Pixel that was set up this way.
- New fields `fbeExternalBusinessId` and `capiAccessToken` (encrypted). The host needs a migration for the columns `meta_config.fbe_external_business_id` and `meta_config.capi_access_token`.

## 0.8.3

### Fixed

- **A WhatsApp message stayed "waiting for Meta" for ever when the send to Meta got no answer** (the network, a time-out, a process ended half way). Such a message is sent again by the scheduled check, a few minutes after the try, and the owner is not told about it. When Meta refuses a first send because it already holds the template (the earlier answer was lost), that template is taken up.
- **Meta refused every message that used the same value twice** ("component of type BODY is missing expected field(s)"): the same name was used for both places, and Meta wants each name once. Each place has its own name now, filled from the same value.

## 0.8.2

### Fixed

- **A WhatsApp message that was switched off was still sent to Meta for approval.** Only a template that is not switched off is submitted now (one that never had the switch set counts as on, as it does when a message is sent).

## 0.8.1

### Fixed

- **Connect Threads ended on "Authorization Failed: No app ID was sent with the request".** Threads signs in with its own app ID and secret (Meta shows them for an app with the Threads API use case), and the plugin sent the
  Meta app's. A host gives them as `threadsAppId` and `threadsAppSecret` of `metaPlugin({ app })`; without them the panel says what to enter. Sign-in now goes to `threads.com` and its Graph API to `graph.threads.com`, as
  Meta documents them, and only `threads_basic` is asked for (nothing is published to Threads, and a permission the app has not added is refused).

## 0.8.0

### Added

- **The site's Pixel needs nothing added to the site, and every event reaches Meta twice with one ID.** With a Pixel switched on, a host that offers `addSiteTag` serves it with the site's analytics
  integrations (`provider: 'meta'`), so the storefront loads it. `POST /api/meta-events?site=<slug>` takes the browser's copy of each event (PageView, ViewContent, AddToCart, InitiateCheckout, Purchase, Lead,
  CompleteRegistration) and sends it to the Conversions API with the same event ID, the visitor's address and browser, and the `_fbp`/`_fbc` cookies. Meta counts each pair once. The endpoint is public, as a
  Pixel is, and takes events only from the site's own address (`host.isSiteOrigin`), within a per-visitor limit (`host.rateLimit`), with the query of the page address left off. Without those host options it
  takes nothing.
- `sendConversionEvent` takes `userData.fbp` and `userData.fbc`.

## 0.7.1

### Fixed

- **The panel said "Failed to create the Pixel" and nothing else.** When Meta refused a call, the plugin answered with status 502, and the proxy in front of the CMS (Cloudflare) replaces the body of
  a 5xx answer with its own error page, so the panel could not read the reason and could only say "Failed to ...". Those answers (a Pixel, a catalogue, a WhatsApp call that Meta refused) are now
  status 424, which is passed through with its message, and the panel reads an answer that is not JSON as an error with the status in it instead of throwing.
- **No product was ever sent to a Meta catalogue.** The batch call named its items `item_type: PRODUCT`, which Meta no longer accepts ("This value of item_type is not currently supported"), so every sync
  reported "Sent 0 products" with that message and nothing reached the catalogue. It names them `PRODUCT_ITEM` (checked against Meta: that value is accepted).

## 0.7.0

### Added

- **A catalogue item's page address can use the slug of its category: `{category.slug}`.** A shop whose pages are one per category, with the items sizes of it (AvrilBeetails: `/adun/<flavour>`), has no
  slug on its items, so `{slug}` gave every link the item's number and a page that does not exist. The template may now be `https://avrilbeetails.com/adun/{category.slug}`. Both `{slug}` and
  `{category.slug}` may be used together. An item whose category has no slug is left out of the sync and the feed (with a link that leads nowhere Meta would only warn).

### Changed

- **A failed call to Meta says what to do.** Meta's own message for a person is shown when it gives one, and a Pixel that cannot be created because the business has not accepted Meta's Pixel
  terms (error 10, subcode 1784018: "Application does not have permission for this action") says so and where to accept them. A failed Pixel creation is also written to the log.
- **The Pixel terms are accepted from the panel.** When creating a Pixel is refused because the business has not accepted them, the panel shows an "Accept Meta's Pixel terms" button that opens the
  business's Events Manager in a popup (a Meta page cannot be shown inside another site's page, and no call can accept the terms for a person), and creates the Pixel again when the popup is closed. If
  the browser blocks the popup the panel gives the address. The create call answers `termsRequired` and `termsUrl` for this case.

## 0.6.1

### Fixed

- **An organization admin (and an editor) could not create a Meta connection, so no site could be connected.** The create rule refused unless the request already named a
  site, but the admin screen asks "may this person create one?" before there is a document, so the answer was always no and "Create New" never appeared (only a
  super-admin saw it). An admin or editor may now start one. Nothing else is looser: the site is still a required field, an editor is still pinned to their own site,
  and a site that is submitted is still checked against the admin's organization.

## 0.6.0

### Changed (breaking)

- **The platform's Meta app comes from the host, and only from the host.** `metaPlugin({ app: () => ({ appId, appSecret, webhookVerifyToken }) })`: the
  plugin asks for it when it needs it, so a host that keeps the app in its own settings needs nothing on the server, and a change is used at once.
  `META_APP_ID`, `META_APP_SECRET` and `META_WEBHOOK_VERIFY_TOKEN` are **no longer read**: one place to set the app, no second value that can disagree.
  A host that passes no `app` has Meta Connect, Facebook login and the webhook switched off. (`META_ENCRYPTION_KEY` and `META_OAUTH_STATE_SECRET` are
  not part of this: they protect what is stored and signed, so they stay on the server.)

## 0.4.2

### Fixed

- **An admin's page load no longer fires a dozen of the heaviest queries at once.** To scope an admin to the sites of their organization, each
  collection's access rule looked the sites up, reading whole site rows (every menu, footer column and translation) just to keep the ids, and
  all of a request's rules did so at the same moment, each sending its own copy. For an admin with several sites that was enough to time the
  database out ("Failed query: select ... from sites ..."). The lookup now asks for the ids alone and the rules of one request share one query.

## 0.4.1

### Changed

- **Facebook sign-in is closed to two kinds of account.** The platform owner (super-admin) signs in with email and password only, and
  an account that has two-factor sign-in switched on cannot be signed in by Facebook (Facebook cannot give a one-time code, so it
  would be a way round the second factor). Both are checked before any account is linked. The login page explains why with two new
  messages (`not_allowed`, `two_factor`).

## 0.4.0

### Added

- **Sign in to the platform with Facebook.** The login page gets a "Continue with Facebook" button (shown only when the Meta app
  is configured). Facebook is asked for the person's name and email only. If an account already uses that Facebook account, they are
  signed in; otherwise an account whose email is the same as their Facebook email is joined to it, and from then on they sign in by
  Facebook id. Nobody is ever signed in on a different email, and signing in never creates an account (accounts are made by
  invitation). A suspended account is refused, and an account already joined to a different Facebook account is not overwritten.
  The session is the same one a password login creates (the platform's own sign-in hooks run, so audit rows and the sign-in event
  behave as usual). Endpoints: `GET /api/meta-login/status`, `/start`, `/callback`, and `POST /api/meta-login/unlink` for a person
  to disconnect their own Facebook account. A one-time cookie guards against forged sign-ins. The host gains one column on its
  users collection (`facebookId`, unique): it needs a migration. Register `<server>/api/meta-login/callback` as a valid OAuth
  redirect URI in the Meta app's Facebook Login settings. New optional `host.rateLimit` throttles the endpoints.
- The plugin delivers the WhatsApp notification channel itself. A site that
  connected an official WhatsApp number on its Facebook login sends the host
  CMS's notifications from that number, through the Cloud API. The plugin
  registers the service with the host's notification channel registry when it
  is added to the config, so the host needs no Meta code of its own.
- A message goes out as an approved template when the host names one
  (`template: { name, languageCode, bodyParameters }`) and as free text when it
  does not. Building that reference from the user's template is the host's job.
- `META_PHONE_NUMBER_ID` and `META_ACCESS_TOKEN` in the environment are the
  fallback for a host with no connected site.

- **Template approval.** When a workflow that sends a notification template by
  WhatsApp is saved, and the site's WhatsApp carrier is Meta, the plugin submits
  that template's message text to Meta for approval. It is the same plain-text
  message SMS sends: there is no separate "Meta template". The wording is
  converted to Meta's format (the user's `{{doc.values.first_name}}` becomes a
  named placeholder Meta accepts, remembered so the value can be filled in at
  send time) and checked against Meta's rules first, so wording Meta would
  refuse is reported in plain words without being sent. Changing a template's
  wording submits it again; an unchanged one is never resubmitted.
- **Sending waits for approval.** A message goes out by naming the approved
  template and giving the values; Meta fills in its wording. While Meta is still
  reviewing, the message is held and sent once approved. If Meta rejects,
  pauses or disables it, or it could not be submitted, the message is not sent
  by WhatsApp and says why.
- **Alerts.** A template that is not approved raises the host event
  `meta.template.needs_attention` (once per problem), with the template key,
  Meta's reason and the site's name. The host's workflow tells the owner.
- **Status on the template.** The notification template shows a read-only
  "WhatsApp delivery through Meta" line with where each of the signed-in
  person's sites stands. It is computed, not stored, and reads through that
  person's own access.
- Approval status comes back by the webhook below, and a scheduled job
  (`meta-template-status`, every five minutes) asks Meta about templates still in
  review and retries the ones that could not be submitted, so nothing waits for
  ever if the callback is not registered yet. The bookkeeping lives in a hidden
  `meta-approvals` collection (host migration required).
- A webhook for Meta to call: `GET /api/meta-webhook` answers the handshake and
  `POST /api/meta-webhook` receives deliveries. Each delivery's signature
  (`X-Hub-Signature-256`, checked with `META_APP_SECRET`) is verified before
  the body is read. Template changes (approved, rejected, paused,
  recategorised, quality) become host events: `meta.template.status_changed`,
  `meta.template.category_changed`, `meta.template.quality_changed` and
  `meta.template.components_changed`, one per site that connected that
  business account, with a stable `eventId` so a repeat can be dropped. The
  plugin reports; the host's workflows decide what to do. Pass the engine as
  `metaPlugin({ host: { emitSystemEvent } })`.
- Choosing a WhatsApp number subscribes that business account to the app with
  the site's own token, and Disconnect removes the subscription, so Meta sends
  that account's events to the webhook.

### Removed

- The three templates written into the plugin (`ops_enquiry_guest`,
  `ops_enquiry_owner`, `ops_alerts_ready`), with their wording and their fixed
  variable paths, and everything built on them: filing them with Meta when a
  number is chosen, the `GET`/`POST /meta-whatsapp/templates` endpoints, the
  alert-status card on the connect screen, the `whatsapp-alert-approval` job
  and the `whatsappAlertsAnnouncedAt` field. Message templates are the user's,
  written in the host's automation; submitting those for Meta's approval is
  the next piece of work.
- `whatsappTemplateMessage`, `alertStatusForConfig`, `fileMissingAlertTemplates`
  and `WHATSAPP_ALERTS_READY_KEY` are no longer exported.
  `explainTemplateSendError` stays.
- The host no longer reads the older manual Cloud API fields from its own
  notification settings. The connection screen is the way to set up an
  official number.

## 0.3.2

### Fixed

- The workflow conversion step stays on the collection the plugin registers.
  The previous release wrote that step onto the original collection and returned
  a different object.

## 0.3.1

### Fixed

- An organization admin can configure Meta for every site in their organization.
  Their account has no single site, and the previous check rejected that account.

## 0.3.0

### Added

- Each site connects with its own Facebook login. The connection screen shows
  that account's name, and another site cannot reuse it.
- Commerce catalogue items sync to the site's Meta catalog when they are
  saved or deleted. A "Sync commerce products now" action sends the whole
  catalogue, the same way the WooCommerce Facebook plugin pushes products.
- After Facebook login, the same screen asks for the Page, catalog, and
  Pixel. A site with none can create the catalog or Pixel there.
- Official WhatsApp numbers on that Facebook login can be chosen for Payload
  notifications. The OpenWA bridge remains for sites that do not choose one.
- Choosing that number files the enquiry alert messages on the site's own
  WhatsApp account, including a short note that alerts are ready. The connect
  screen shows one status — preparing, Meta is reviewing (safe to leave),
  ready, or a single retry — and official alerts send as those messages once
  Meta approves them. The CMS keeps checking and tells the owner through a
  workflow when that happens.

## 0.2.2

### Added

- Test suite for credential encryption, OAuth state signing, Conversions API
  payloads, the catalog feed, and per-site access control.

### Fixed

- Resetting the encryption key in tests left the OAuth state secret cached, so
  a later test could accept a state token signed with the previous secret.

### Changed

- Removed unsafe casts in the plugin source.
- Documented the canonical sources for the mirrored `organizationField` and
  credential-crypto helpers.

## 0.2.1

### Fixed

- Removed a hardcoded fallback secret.

### Changed

- Widened the `@payloadcms/ui` peer dependency to `^3.84.1 || ^3.86.0`.

## 0.2.0

### Added

- One platform Meta App (`META_APP_ID` / `META_APP_SECRET`) for every tenant.
  Sites connect through it with OAuth. They do not create their own App, and
  the admin UI shows a masked App ID plus the connected Page and Instagram
  account.
- SHA-256 hashing of email and phone on the Trigger Meta Conversion Event
  step, so match data sent to Meta is never the raw value.

### Changed

- Commerce Catalog feed currency default is NGN.
- Production startup fails without `META_ENCRYPTION_KEY` unless
  `ALLOW_PLAINTEXT_META_CREDS=true`.

## 0.1.0

### Added

- Initial release. Per-site `meta-config` with encrypted credentials, Meta
  Business Login, Threads connect, server-side Conversions API, and a Commerce
  Catalog CSV feed.
