# opscms-meta-plugin

A self-contained **Payload CMS 3.x plugin** for connecting multi-tenant sites to Meta's network (Facebook, Instagram, WhatsApp).

Modeled on the official "Meta for WooCommerce"/"Facebook for WordPress" plugins, but **modular per-channel and per-site** — a site enables only the Meta channels it actually needs, instead of every site being wired to one hardcoded product line. A B2B services site might only want the Pixel + Conversions API; an e-commerce site might want Pixel + Commerce Catalog + WhatsApp.

It provides:

- **Meta Connection Configuration** per site (multi-tenant) with encrypted credentials — same architecture as [`opscms-erpnext-plugin`](../opscms-erpnext-plugin).
- **"Connect to Meta Business" OAuth flow** — the same connector UX as the official Meta for WordPress plugin: authorize once, pick a Facebook Page you manage, its linked Instagram Business account is auto-detected, then select an existing Pixel or create a new one. **Manual credential entry stays fully available side by side** — OAuth is a convenience, not a requirement.
- **Threads connect flow** — separate from the Facebook/Instagram connector (Threads is its own API/host, see [Connecting Facebook, Instagram, and Threads](#connecting-facebook-instagram-and-threads)), also with manual token entry as a fallback.
- **Server-Side Conversions API** — a `sendConversionEvent()` helper and a `meta-conversion-event` action registered into the CMS workflow engine, so any Workflow can fire a "Trigger Meta Conversion Event" step (order created → `Purchase`, contact form submitted → `Lead`, etc.).
- **Set up with Meta (Meta Business Extension)** — Meta's own window makes or picks the business and Pixel, and gives a server token for the Conversions API.
- **Commerce Catalog** — sends the site's products to a Meta catalog on save, with a **Sync** button for all of them. `GET /api/meta-catalog/feed?site=<slug>` also serves them as a CSV feed.
- **WhatsApp Business** — choose the site's number after Facebook login. Message templates are sent to Meta for approval, and Meta's webhook reports the result.
- **Continue with Facebook** on the platform's login page, for people who already have an account.
- **Connection Health Check** — verifies the stored access token against the Graph API and records connection status, same UX as `ErpnextConfig`'s auto-fetch.

> [!NOTE]
> This plugin does **not** duplicate WhatsApp webhook receiving or outbound sending — the host CMS already has a generic `webhooks` collection (`payload-cms/src/collections/Webhooks.ts`) + `webhookReceiver.ts` for inbound, and `lib/whatsapp.ts`'s `sendWhatsApp()` (Meta Cloud API provider) for outbound. See [Why Not Rebuild WhatsApp?](#why-not-rebuild-whatsapp) below.

> [!WARNING]
> In Development mode, Meta only allows OAuth for users added as Testers, Admins, or Developers on the App. Real customers cannot connect until the App is Live and App Review has granted the scopes you use. Set `META_ENCRYPTION_KEY` before connecting a live account; without it the plugin refuses to boot in production unless `ALLOW_PLAINTEXT_META_CREDS=true`, which stores tokens in plain text.
>
> Check Meta's current Graph API version (`GRAPH_API_VERSION` in `utils/metaGraphClient.ts`, currently `v21.0`) if any call returns a deprecation error — Meta bumps this periodically.

---

## Table of Contents

- [What This Plugin Actually Does](#what-this-plugin-actually-does)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Connecting Facebook, Instagram, and Threads](#connecting-facebook-instagram-and-threads)
- [Configuration](#configuration)
- [The `meta-config` Collection](#the-meta-config-collection)
- [Conversions API / Workflow Steps](#conversions-api--workflow-steps)
- [Commerce Catalog Feed](#commerce-catalog-feed)
- [Endpoints](#endpoints)
- [Why Not Rebuild WhatsApp?](#why-not-rebuild-whatsapp)
- [Security](#security)
- [What's Not Built Yet](#whats-not-built-yet)
- [License](#license)

---

## What This Plugin Actually Does

Before this plugin existed, "Meta integration" on this platform meant a hand-typed Pixel ID in a CMS global and a client-side `fbq()` call scattered per-site — no server-side tracking, no Commerce Catalog, no real connection health check, and it existed on exactly one site.

This plugin is the deliberate fix for that: **one place, per site, to connect to Meta**, with **each event sent from the browser and from the server** under one event ID. iOS 14.5+ ad-tracking loss and ad-blockers silently drop browser Pixel events; the server's copy (Conversions API) still arrives, and Meta counts the pair once.

**Why this matters for the business**: every Lead, Purchase, and AddToCart that reaches Meta's ad systems reliably is a signal Meta's algorithm uses to find more people like that customer. Client-only tracking under-reports these events — often by 20–30% depending on ad-blocker prevalence and iOS share — which directly degrades ad targeting and inflates cost-per-acquisition. Fixing the *reliability* of the signal is usually a bigger lever than fixing the ad creative.

---

## Installation

```bash
npm install opscms-meta-plugin
# or
pnpm add opscms-meta-plugin
```

Install the published package by semver. `prepublishOnly` builds `dist/` (gitignored) before `npm publish` uploads the tarball. Version history is in `CHANGELOG.md`.

### In OpsCMS

This is a classic plugin: the platform's own migrations make its tables (`meta_config`, `meta_approvals`, the `users.facebook_id` column). A new field or admin component needs a platform release, not only a new package.

To put a new version on production:

1. Publish the package (`npm publish`).
2. In `payload-cms/package.json`, set `opscms-meta-plugin` to the new version.
3. Run `pnpm install --lockfile-only`, then `pnpm install --frozen-lockfile`.
4. When the plugin adds or moves an admin component, run `payload generate:importmap`.
5. When a field changes, write and register a platform migration.
6. Deploy the platform.

In development, a super-admin can also update it from the admin (**Plugins → Install & update plugins → Platform plugins**). This needs `PLUGIN_RUNTIME_INSTALL=true`. The platform runs the new copy only when it asks for exactly the same tables and admin screens as the built-in copy. A version that changes a field is refused, because it needs a platform release. The admin update does not work in the production image.

---

## Quick Start

### 1. Add the plugin to `payload.config.ts`

```typescript
import { buildConfig } from 'payload'
import { metaPlugin } from 'opscms-meta-plugin'
import { actionRegistry } from './lib/actionRegistry' // your host application's registry

export default buildConfig({
  // ... your config
  plugins: [
    metaPlugin({
      registry: actionRegistry, // optional — omit to skip registering the Conversions API workflow action
    }),
  ],
})
```

### 2. Set the encryption key and the platform Meta App

```bash
# .env
META_ENCRYPTION_KEY=$(openssl rand -hex 32)
```

The Meta App itself is **not** set in the environment: the host CMS passes it in (`metaPlugin({ app: () => ({ appId, appSecret, webhookVerifyToken }) })`), from wherever it keeps its own settings (OpsCMS: Platform Settings → Meta app). A host that passes no `app` has Meta Connect, Facebook login and the webhook switched off.

Without `META_ENCRYPTION_KEY`, credentials are stored in plain text (allowed in development; the plugin **fails fast at startup in production** unless you explicitly set `ALLOW_PLAINTEXT_META_CREDS=true`, which you should not do).

The App ID and secret the host passes are the **one Meta App for the whole deployment** — same pattern as Buffer/Hootsuite/Zapier: every tenant site connects through this single App, they never create their own. There's no API to create a Meta App programmatically (unlike, say, ERPNext's OAuth Client doctype), so this is a one-time manual step:

1. Create an App at [developers.facebook.com](https://developers.facebook.com), add the **Facebook Login for Business** product (and **Threads API** if you'll connect Threads).
2. Add `{PAYLOAD_PUBLIC_SERVER_URL}/api/meta-oauth/callback` and `{PAYLOAD_PUBLIC_SERVER_URL}/api/threads-oauth/callback` as **Valid OAuth Redirect URIs**.
3. Switch the App to **Live** mode and request **Advanced Access** (via App Review) for whichever scopes you need — `pages_show_list`, `pages_read_engagement`, `instagram_basic`, `business_management`, `ads_management`, etc. In Development mode, OAuth only works for users added as Testers/Admins/Developers on the App itself — real tenant site owners won't be able to connect until this is done. Meta may also require **Business Verification** for the ads/marketing-adjacent scopes.
4. Give the host the App ID and App secret from that App's Settings → Basic page (OpsCMS: Platform Settings → Meta app). It is used at once; no restart.

Site owners never see or enter these — the admin UI shows only a masked, read-only App ID (`GET /api/meta-oauth/app-info`) so they can confirm a platform App is configured before clicking Connect.

### 3. Create a `Meta Config` in the Payload Admin

Go to **Meta Business Suite → Meta Config**:

- Select the site/tenant.
- **🔑 Connection tab**: either paste a long-lived Access Token manually, **or** click **Connect to Meta Business** and log in — see [Connecting Facebook, Instagram, and Threads](#connecting-facebook-instagram-and-threads) for the full walkthrough. Either way, save — the plugin verifies the token against the Graph API a couple of seconds later and updates **Connection Status**.
- Enable and configure only the channel tabs this site needs:
  - **📊 Pixel & Conversions API** — Pixel ID (paste one, or use **Select / Create Pixel**).
  - **🛍️ Commerce Catalog** — pick or create a catalog, set the item page URL template, and sync. See [Commerce Catalog](#commerce-catalog-feed).
  - **💬 WhatsApp Business** — phone number ID + Business Account ID (outbound sending is already live via the host CMS's notification system once these are set — see [Why Not Rebuild WhatsApp?](#why-not-rebuild-whatsapp)).
  - **🧵 Threads** — click **Connect Threads** (its own, separate OAuth flow).
- Mark **Active** and save.

### 4. Wire a Conversions API event into a Workflow

Go to **Automation → Workflows**:

- Create or edit a workflow (e.g. triggered on order creation).
- In **Steps**, add a **Trigger Meta Conversion Event** block.
- Pick the event name (`Purchase`, `Lead`, `AddToCart`, etc.) and map `value`/`currency`/`content_name`/`email`/`phone` using `{{var}}` references into the workflow context — same templating syntax as the ERPNext plugin's `trigger_erp` step. `email`/`phone` are optional but recommended: they're SHA-256 hashed before ever leaving the server and significantly improve Meta's event match quality.
- Trigger collection is just as generic as any other Workflow — e.g. watch `form-submissions` (`collection_change` / `afterCreate`) to fire `Lead` on every contact-form or job-application submission, no plugin-specific wiring required.

---

## Connecting Facebook, Instagram, and Threads

Two ways to connect, fully interchangeable — pick whichever suits a given site. Both populate the exact same `accessToken`/`pixelId` fields, so nothing downstream (Conversions API, Catalog feed) needs to know which path was used.

### Option A — Manual

Paste a long-lived Page or System User access token directly into `accessToken` on the **🔑 Connection** tab. Useful if a site owner already has a token from elsewhere, or wants to skip the OAuth consent screen. Fully supported indefinitely — not a legacy fallback.

### Option B — Connect to Meta Business (OAuth)

Uses the one platform-level Meta App the host passes in (see [Set the encryption key and the platform Meta App](#2-set-the-encryption-key-and-the-platform-meta-app) — that's a one-time deployment setup step, not something each site does). Once that's configured:

1. On the `meta-config` document's 🔑 Connection tab, the panel shows a masked, read-only **Platform Meta App** ID confirming it's configured.
2. Click **Connect to Meta Business** — you'll be redirected to Meta's OAuth consent screen requesting `business_management`, `pages_show_list`, `pages_read_engagement`, `instagram_basic`, `ads_management`, `catalog_management`, and `whatsapp_business_management` (trim the scope list in `metaOAuth.ts` if your App's review doesn't cover all of them — Meta simply omits ungranted permissions from the resulting token rather than failing the whole flow).
3. After consenting, you land back on the `meta-config` edit page. Click **Load My Pages**, pick the Facebook Page this site should use, then **Use This Page** — the linked Instagram Business account (if any) is detected automatically. The panel then shows a summary of what's connected: Business Manager ID, Facebook Page (name + ID), and Instagram handle.
4. On the **📊 Pixel & Conversions API** tab, use **Load Existing Pixels** to pick one, or **Create New Pixel** to make one in the connected business. Choosing a Pixel saves the Business Manager ID it was listed under.

Each step of the panel saves on the server. After a step, the panel reads the saved settings and gives them to the open form, as a reload would. The fields they switch on (Pixel ID, the catalog fields, the WhatsApp IDs) show at once. They are not marked as unsaved changes, and a field the person is typing in is not changed.

### Option C — Set up with Meta (Meta Business Extension)

On the **📊 Pixel & Conversions API** tab, click **Set up with Meta**. Meta's own window opens:

1. It makes or picks the business and the Pixel.
2. It takes the owner through Meta's terms.
3. It returns through `/api/meta-oauth/callback`.

The plugin saves the Pixel and Meta's server token (`capiAccessToken`, encrypted) for the site. The Conversions API sends with this token first, and with the Page token when there is none. **Manage in Meta** opens Meta's window again. **Remove** takes the setup away, and Meta no longer sends the site's events. **Disconnect** on the Connection tab keeps a Pixel that was set up this way.

Meta must approve the platform's app for this window first (App Review, then Meta's allow list). Until then, connect with Option B and pick the Pixel by hand.

### Connecting Threads

Threads is a **separate product/API** from Facebook and Instagram — its own OAuth host (`threads.com`, not `facebook.com`), its own token host (`graph.threads.com`, not `graph.facebook.com`), its own token/profile shape, and **its own app ID and secret**: the *Threads app ID* and *Threads app secret* Meta shows for an app with the Threads API use case. A host gives them as `threadsAppId` and `threadsAppSecret` of `metaPlugin({ app })`; the Meta app's ID does not work in their place.

1. Add the **Threads API** product to the same Meta App (see setup step above), and register `{PAYLOAD_PUBLIC_SERVER_URL}/api/threads-oauth/callback` as its redirect URI.
2. On the **🧵 Threads** tab, click **Connect Threads** — separate consent screen (`threads_basic` only), separate callback, separate stored token (`threadsAccessToken`). Connecting Threads does not affect or require the Facebook/Instagram connection above, or vice versa.

### CSRF Protection Without a Session Store

Payload endpoints are stateless REST — there's no server-side session to carry a `configId` through the redirect to Meta's (or Threads') servers and back. Instead, `signOAuthState()`/`verifyOAuthState()` (`utils/metaCrypto.ts`) HMAC-sign `configId:timestamp` (10-minute TTL) into the `state` param, verified on callback with a constant-time comparison — tamper or replay it and the callback rejects with "Invalid or expired connect request."

```typescript
export interface MetaPluginOptions {
  /** CMS action registry — enables the `meta-conversion-event` workflow action. */
  registry?: ActionRegistryRef
  /** Reserved for future host bindings. Unused today. */
  host?: Record<string, unknown>
}
```

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| *(the host's `app` option)* | For OAuth Connect | The one Meta App for the whole deployment (developers.facebook.com) — every tenant site's Connect button uses this. Not required if every site only ever uses manual Access Token entry. Not an environment variable, and never entered by a site owner; see [Set the encryption key and the platform Meta App](#2-set-the-encryption-key-and-the-platform-meta-app). |
| `META_ENCRYPTION_KEY` | Production: yes | 32-byte hex key (`openssl rand -hex 32`) for AES-256-GCM credential encryption. Separate from `opscms-erpnext-plugin`'s `ERPNEXT_ENCRYPTION_KEY` — rotating one doesn't affect the other. |
| `ALLOW_PLAINTEXT_META_CREDS` | No | Set to `true` to explicitly allow plain-text credential storage in production. Do not set this unless you understand the risk (a DB dump/backup leaks every tenant's Meta access token). |
| `PAYLOAD_PUBLIC_SERVER_URL` | For Catalog feed + OAuth | Used to build absolute image URLs in the Commerce Catalog feed, and the OAuth callback redirect URIs (`/api/meta-oauth/callback`, `/api/threads-oauth/callback`). Already set for the host CMS's other public-facing needs. |
| `META_OAUTH_STATE_SECRET` | No | HMAC key for signing the OAuth `state` param. Falls back to `META_ENCRYPTION_KEY` if unset — only set this separately if you want state-signing and credential-encryption keys to rotate independently. |

---

## The `meta-config` Collection

One document per site. `appId`/`appSecret` are **not** fields here — they're the one platform-level Meta App the host passes in, never per-site. Every other credential field is directly editable (manual entry) — the Connect buttons are a convenience layer on top, not a replacement:

| Tab | Fields | Notes |
|---|---|---|
| 🔑 Connection | `accessToken` (encrypted, required), `businessManagerId`, `connectionStatus` (read-only), `authMethod` (read-only, informational), masked **Platform Meta App** readout, **Connect to Meta Business** button, `facebookPageId`/`facebookPageName`/`instagramBusinessAccountId`/`instagramUsername` (read-only, set by Connect, shown as a connected-account summary), `oauthUserAccessToken` (hidden, encrypted, internal) | `connectionStatus` updates ~2 seconds after save via a background Graph API `/me` check. See [Connecting Facebook, Instagram, and Threads](#connecting-facebook-instagram-and-threads). |
| 📊 Pixel & Conversions API | `pixelEnabled`, `pixelId`, **Select / Create Pixel** panel, **Set up with Meta** panel, `fbeExternalBusinessId` (read-only), `capiAccessToken` (hidden, encrypted) | Enables `sendConversionEvent()` / the `meta-conversion-event` workflow action for this site. |
| 🛍️ Commerce Catalog | `catalogEnabled`, `catalogId` (both set by choosing a catalog), `catalogSourceCollection` (default `catalogue-items`), `catalogItemUrlTemplate`, **Sync** panel | Sends products to the Meta catalog, and enables `GET /api/meta-catalog/feed?site=<slug>`. |
| 💬 WhatsApp Business | `whatsappEnabled`, `whatsappPhoneNumberId`, `whatsappBusinessAccountId` | Populates the host CMS's existing `lib/whatsapp.ts` `metaCloud` provider — no plugin code needed for outbound sending. |
| 🧵 Threads | `threadsEnabled`, **Connect Threads** button, `threadsUserId`/`threadsUsername` (read-only, set by Connect), `threadsAccessToken` (hidden, encrypted) | Independent OAuth flow — see [Connecting Facebook, Instagram, and Threads](#connecting-facebook-instagram-and-threads). |

Credentials (`accessToken`, `oauthUserAccessToken`, `capiAccessToken`, `threadsAccessToken`) are AES-256-GCM encrypted at rest and masked in the admin UI (`••••1234`) for any authenticated non-internal request — the same pattern `ErpnextConfig` uses for `apiKey`/`apiSecret`. The app secret is not a field of this collection. The host passes it in with `metaPlugin({ app })`.

---

## Conversions API / Workflow Steps

`sendConversionEvent(creds, input, log?)` posts a single event to `graph.facebook.com/v21.0/{pixel_id}/events`. Exported directly for host-app code that wants to call it outside the workflow engine:

```typescript
import { getMetaCredentials, sendConversionEvent } from 'opscms-meta-plugin'

const creds = await getMetaCredentials(payload, 'thatofadagirl')
if (creds?.pixelId) {
  await sendConversionEvent(creds, {
    eventName: 'Purchase',
    customData: { value: 12500, currency: 'NGN' },
  })
}
```

A server-only event like this one has no browser copy. If the same thing is also reported by the site's Pixel (a Purchase, a Lead), give both the same `eventId`, or leave this step out: otherwise it counts twice.

### The site's Pixel

A host makes the Pixel appear on a site with two options of `metaPlugin({ host })`, and takes the server copies with two more:

| Host option | What it is for |
|---|---|
| `addSiteTag(key, tag)` | The plugin offers `{ provider: 'meta', trackingId, serverUrl }` for a site with an active connection and a Pixel switched on. The host serves it with the site's analytics integrations. |
| `isSiteOrigin(payload, siteSlug, origin)` | Whether an `Origin` is one of the site's own addresses. |
| `rateLimit` | The per-visitor limit and the visitor's address. |

`serverUrl` is `<PAYLOAD_PUBLIC_SERVER_URL>/api/meta-events?site=<slug>`. The storefront loads the Pixel (after the visitor allows marketing cookies), fires each event with an `eventID`, and posts the same event to `serverUrl` as a plain-text JSON body (`eventName`, `eventId`, `url`, and optionally `fbp`, `fbc`, `value`, `currency`, `contentIds`, `contact` and `externalId`).

- `contentIds` (up to 50) are the catalogue item IDs the event is about. The server copy sends them as `content_ids` with `content_type: "product"`, so Meta can match ViewContent, AddToCart, InitiateCheckout and Purchase to the catalog.
- `contact` (`email`, `phone`, `firstName`, `lastName`) and `externalId` say who the event is about: what a form gave, or the details of the customer who is signed in, and the ID the page knows them by (the customer's own, or a random one kept in the visitor's cookie). The server copy hashes them with SHA-256 into `em`, `ph`, `fn`, `ln` and `external_id`, and does not keep or log the clear values. A value that cannot be used is left out. A phone number typed without its country code takes `WHATSAPP_DEFAULT_COUNTRY_CODE` (234 when it is not set). They raise Event Match Quality.
- The server copy carries the visitor's IP address. It comes from Cloudflare's `cf-connecting-ip` header when that is a valid address, and otherwise from the address the host reads. This raises Event Match Quality.

`ConversionEventInput.userData` accepts pre-hashed `emailHash`/`phoneHash`/`firstNameHash`/`lastNameHash`/`externalIdHash` (SHA-256, caller hashes before calling — never pass raw PII here) for better event match quality. The workflow step below does this hashing for you.

The **Trigger Meta Conversion Event** workflow step (`trigger_meta_conversion` block) is the no-code path — see [Quick Start](#quick-start) step 4. It reads `event_name`/`value`/`currency`/`content_name`/`event_source_url`/`email`/`phone` off the step, resolves `{{var}}` templates against the workflow context, hashes the person's details (SHA-256) before they ever reach Meta, and calls `sendConversionEvent()` under the hood (`metaConversionEventHandler` in `actions/metaActions.ts`).

**The person is read from the workflow when the step does not name them.** A Lead with no one to match it to shows "0.0/10" in Events Manager and cannot be used for ads. When the step's `email`/`phone` are blank (or name a value the workflow does not have, such as `{{doc.email}}` on a form whose answers are under `doc.values`), the step reads the email, phone (as digits with the country code; a number written "0803…" takes `WHATSAPP_DEFAULT_COUNTRY_CODE`, 234 by default), first and last name and the record's ID from the workflow: the form's answers, the record itself, or the customer on it. All are sent as SHA-256 hashes (`em`, `ph`, `fn`, `ln`, `external_id`). The event ID is `<event>.<record id>`, so the same record run again is one event to Meta.

**Any collection can trigger it** — the Workflow engine's trigger isn't Meta-specific. Watching `form-submissions` on `afterCreate` is the common case: a contact form or job application becomes a `Lead` event with zero extra plugin code, using the site's connected Pixel from the Connect flow above.

### Migrating from the old `analytics-integrations`/`meta-capi` path

Earlier, Meta Conversions API had a second, unrelated implementation: the host CMS's generic `send_analytics_event` workflow block (`analytics_provider: 'meta'`) reading credentials from an `analytics-integrations` collection row (`provider: 'meta-capi'`). That path is retired — `send_analytics_event` is GA4-only now. If you were using it, recreate the same event as a **Trigger Meta Conversion Event** step instead; the site's Pixel/token now come from `meta-config` (via Connect or manual entry above), not a second credential entry.

---

## Commerce Catalog Feed

### Sending products to a Meta catalog

On the **🛍️ Commerce Catalog** tab:

1. Click **Load catalogs from my Facebook**. Pick a catalog, or create one.
2. Set **Catalog Item Url Template** to the address of an item's page on the live site, and save.
3. Click **Sync commerce products now** to send every product.

After this first sync, saving a `catalogue-items` document sends it to Meta. Deleting one removes it from the catalog. A draft is not sent.

A shop's **product bundles** (the E-Commerce plugin) are sent as products too, one for each variant, and each variant also gets a product set holding the products in it. The set carries the reference `bundle-item-<number of the catalogue item>`; the plugin never changes or removes a set without such a reference. A bundle's page link takes its `bundle_slug` where the template uses `{category.slug}`, since a bundle has no category.

The template must contain a placeholder, because Meta refuses an item with no link:

| Placeholder | Filled with | Use it when | Example |
|---|---|---|---|
| `{slug}` | The item's slug, or its number when it has none | Each item has its own page | `https://thatofadagirl.com/menu/{slug}` |
| `{category.slug}` | The slug of the item's category | Each page is a category, and its items are sizes of it | `https://avrilbeetails.com/adun/{category.slug}` |

An item whose `{category.slug}` cannot be filled is left out. Sync refuses an empty template, or one with no placeholder, and says what to add.

### The public CSV feed

`GET /api/meta-catalog/feed?site=<slug>` — public, unauthenticated (Meta's Commerce Manager crawler doesn't send custom auth headers), site-scoped.

Generic by design: reads whichever collection `catalogSourceCollection` designates, tolerating a few common field-name variations so it isn't hardcoded to any one site's schema:

| Feed column | Source field(s) tried, in order |
|---|---|
| `title` | `title`, `name`, `heading` |
| `description` | `description`, `excerpt`, `body` (HTML stripped) |
| `price` | `price`, `price_from`, `priceFrom` |
| `image_link` | `image`, `featuredImage`, `photo` (resolved to an absolute URL) |
| `link` | `catalogItemUrlTemplate` with `{slug}` (the item's slug, else its number) and/or `{category.slug}` (the slug of the item's category) substituted; an item whose `{category.slug}` cannot be filled is left out |

Items missing a `title` or `price` are skipped rather than emitted as invalid rows — Meta rejects the whole feed on malformed entries, so a few incomplete source documents shouldn't take down catalog sync for everything else.

---

## Endpoints

The admin endpoints (`/meta-oauth/*`, `/meta-fbe/*`, `/meta-catalog/*` except the feed, `/meta-whatsapp/*`, `/threads-oauth/start`) require an authenticated `admin`/`super-admin` session. The `*-oauth/callback` endpoints are hit by Meta's or Threads' redirect (not called directly) and verify the signed `state` param instead.

| Method | Path | Description |
|--------|------|-------------|
| `GET`  | `/api/meta-catalog/feed?site=<slug>` | Public, unauthenticated. Commerce Catalog CSV feed. |
| `GET`  | `/api/meta-catalog/catalogs` | Lists the catalogs the connected Facebook account can use. |
| `POST` | `/api/meta-catalog/create` | Creates a catalog in the connected business. |
| `POST` | `/api/meta-catalog/select` | Saves the chosen catalog for the site. |
| `POST` | `/api/meta-catalog/sync` | Sends every product of the site to the catalog. |
| `POST` | `/api/meta-events?site=<slug>` | Public. The server copy of a Pixel event (see [The site's Pixel](#the-sites-pixel)). |
| `GET`  | `/api/meta-oauth/app-info` | The masked platform App ID. |
| `GET`  | `/api/meta-oauth/start?configId=<id>` | Redirects to Meta's OAuth2 authorize screen. |
| `GET`  | `/api/meta-oauth/callback` | Facebook/Instagram OAuth2 callback, also the return of Set up with Meta. Stores the long-lived user token. |
| `GET`  | `/api/meta-oauth/me` | The connected Facebook account. |
| `POST` | `/api/meta-oauth/disconnect` | Removes the Facebook connection. Keeps a Pixel set up with Meta. |
| `GET`  | `/api/meta-oauth/pages?configId=<id>` | Lists Facebook Pages reachable by the connected account. |
| `POST` | `/api/meta-oauth/select-page` | Body `{ configId, pageId }` — fetches that Page's token + linked Instagram account, stores both. |
| `GET`  | `/api/meta-oauth/pixels?configId=<id>` | Lists the Pixels the connected account can use. |
| `POST` | `/api/meta-oauth/pixels` | Body `{ configId, name }` — creates a new Pixel in the business. |
| `POST` | `/api/meta-oauth/select-pixel` | Saves the chosen Pixel and the business it was listed under. |
| `GET`  | `/api/meta-fbe/start` | Opens Set up with Meta (Meta Business Extension). |
| `GET`  | `/api/meta-fbe/manage` | Opens Meta's window for an existing setup. |
| `POST` | `/api/meta-fbe/uninstall` | Removes the Set up with Meta setup. |
| `GET`  | `/api/meta-whatsapp/numbers` | Lists the WhatsApp numbers of the connected business. |
| `POST` | `/api/meta-whatsapp/select` | Saves the chosen number and subscribes its business account to the app. |
| `GET`, `POST` | `/api/meta-webhook` | Meta's webhook: the verify handshake, then signed deliveries. |
| `GET`  | `/api/meta-login/status`, `/start`, `/callback` | Continue with Facebook on the platform's login page. |
| `POST` | `/api/meta-login/unlink` | A signed-in person disconnects their own Facebook account. |
| `GET`  | `/api/threads-oauth/start?configId=<id>` | Redirects to Threads' OAuth2 authorize screen. |
| `GET`  | `/api/threads-oauth/callback` | Threads OAuth2 callback — exchanges the code, stores the long-lived Threads token + profile. |

---

## Why Not Rebuild WhatsApp?

The host CMS already has real, generic, multi-tenant WhatsApp infrastructure:

- **Outbound**: `payload-cms/src/lib/whatsapp.ts`'s `sendWhatsApp()` supports the official Meta Cloud API provider (`metaCloud: { phoneNumberId, accessToken }`) alongside OpenWA, resolved per-site via `notificationService.ts`. Filling in `whatsappPhoneNumberId`/`whatsappBusinessAccountId` on `meta-config` is enough — no plugin code needed.
- **Inbound**: `payload-cms/src/collections/Webhooks.ts` + `webhookReceiver.ts` (`POST /api/webhooks/:id`) is a fully generic, per-site, HMAC-verified webhook receiver with replay protection and job-queue dispatch — its own admin description cites "WhatsApp Bot" as an example use case.

The one real gap: Meta's WhatsApp Cloud API webhook subscription requires a `GET` `hub.challenge`/`hub.verify_token` handshake before it will start sending `POST`s, and the generic receiver only handles `POST`+HMAC today. That's a small, targeted extension to the *host CMS's* existing `Webhooks` collection/`webhookReceiver.ts` — not something this plugin should duplicate with its own parallel WhatsApp-specific route. (An earlier, unrelated attempt at a WhatsApp webhook route lived directly in one frontend site, hardcoded and non-functional; it's been deleted.)

---

## Security

- Credentials (`accessToken`) are AES-256-GCM encrypted at rest (`META_ENCRYPTION_KEY`), masked in the admin UI, and only decrypted server-side when actually needed (e.g. `getMetaCredentials()`, the connection-health check). The app secret is not a field of `meta-config`. The host passes it in with `metaPlugin({ app })`.
- `accessToken` is only writable by `admin`/`super-admin` roles (`adminOrAboveField` field-level access) — editors can see the masked config but can't rotate credentials or repoint a connection.
- `getMetaCredentials()` never falls back across sites — a lookup for one site's slug will never return another tenant's credentials, even on a partial/missing config.
- The Commerce Catalog feed is intentionally public (Meta's crawler needs unauthenticated access) but strictly site-scoped — it can never return another site's data, and only returns docs that already belong to the requested site.
- The OAuth `state` param is HMAC-signed with a 10-minute TTL and verified with a constant-time comparison (`signOAuthState`/`verifyOAuthState` in `utils/metaCrypto.ts`) — the callback endpoints reject a forged, tampered, or replayed-after-expiry state before doing anything else.
- `/meta-oauth/select-page` and the Pixel endpoints only ever accept a `configId` + an identifier (`pageId`, pixel `name`) from the browser — the actual page/pixel access token is always re-fetched fresh from Graph server-side, never trusted from the client.
- OAuth endpoints (`/meta-oauth/*`, `/threads-oauth/start`) require an authenticated `admin`/`super-admin` session — same role gate as manual credential entry.

---

## What's Not Built Yet

- **WhatsApp webhook verify-token handshake** — belongs on the host CMS's `Webhooks` collection/`webhookReceiver.ts`, not this plugin (see [Why Not Rebuild WhatsApp?](#why-not-rebuild-whatsapp)).
- **App Review** — the plugin runs on production, but Meta grants the scopes and Set up with Meta to real site owners only after App Review. See the warning at the top of this README.

See `payload-cms/docs/future-features.md` in the host monorepo for the full, up-to-date plan and status.

---

## License

MIT


## Webhook (template approvals and account events)

Meta reports what happens on its side to one callback address per app. Register
`https://<your CMS>/api/meta-webhook` as the callback of the platform's Meta app, for the
**WhatsApp Business Account** topic, with the verify token the host passes in (`webhookVerifyToken`).
The app secret must also be set: every delivery is signed with it, and a
delivery with a missing or wrong signature is refused with 401.

Each site's business account is subscribed to the app when the site chooses its WhatsApp
number (and unsubscribed when it disconnects), so its events arrive at the callback. Template
changes are handed to the host as events; see the changelog for their names. The host is
passed as `metaPlugin({ host: { emitSystemEvent } })`. Without it the webhook still answers
and checks deliveries but has nobody to tell.


## WhatsApp templates and approval

Meta must approve the exact wording of a WhatsApp message before it can be sent. The plugin does this for the
notification templates a site actually sends by WhatsApp, with no extra setup:

1. A workflow with a *send notification* step that includes WhatsApp is saved (or such a template's text is edited), and the
   site has connected its WhatsApp number through Meta.
2. The plugin submits the template's message text to the site's WhatsApp business account.
3. Meta approves it (the webhook or the five-minute check finds out), and from then on the message is sent by template name.
   If Meta does not approve it, the owner is told through the host's automation and the message is not sent by WhatsApp.

The host needs the `meta-approvals` collection's migration, and `metaPlugin({ host })` with `emitSystemEvent` and
`ensureEventHandler`. A site whose WhatsApp goes through another service (OpenWA) is not touched.

## Signing in to the platform with Facebook

The plugin adds "Continue with Facebook" to the platform's login page, using the same Meta app customers connect through.

- **Who gets in:** someone who already has a platform account. Their Facebook email must be the same as their platform email to join the
  two; after that they sign in by Facebook id. Signing in never creates an account, and an account is never matched on a different email.
- **Setup:** the Meta app given to the plugin by the host, the Facebook Login product on the Meta app, and
  `<PAYLOAD_PUBLIC_SERVER_URL>/api/meta-login/callback` listed as a valid OAuth redirect URI. Only `email` and `public_profile` are
  requested, which need no App Review.
- **Database:** the plugin adds a unique `facebookId` field to the users collection; the platform needs a migration for the column.
- **Admin screen:** the button is a component of the plugin (`opscms-meta-plugin/components/MetaLoginButton`); the platform's import map
  has to be regenerated (`payload generate:importmap`) after the plugin is updated.
- **Endpoints:** `GET /api/meta-login/status`, `/start`, `/callback`; `POST /api/meta-login/unlink` (a signed-in person disconnects their own
  Facebook account).
