# opscms-meta-plugin

Meta Business Suite for an OpsCMS platform. It connects each site to its own Facebook Page, Instagram account, Pixel, product catalogue, WhatsApp number and Threads account.

The plugin is one file. A super-admin installs it from the **Plugins** page, and updates it there. An update needs no deploy.

It provides:

- **A connection to Meta** for each site. The tokens are saved under the site's own key.
- **Log in with Facebook.** A person logs in once. The plugin lists the Pages, catalogues, Pixels and WhatsApp numbers that login can reach, and saves the choice. A token typed by hand works too.
- **Set up with Meta** (Meta Business Extension). Meta's own window makes or picks the business and the Pixel, and gives the plugin a server token for the Conversions API.
- **A Pixel for the storefront.** A site that has a Pixel switched on is served it with its other analytics, for visitors who allow marketing cookies.
- **Server-side Conversions API.** `POST /api/meta-events` takes the server copy of each browser event. The workflow step "Trigger Meta Conversion Event" sends an event from a workflow.
- **A product catalogue.** Products of the shop are sent to the chosen catalogue when they are saved. A button sends them all. `GET /api/meta-catalog/feed?site=<slug>` serves them as a CSV feed.
- **WhatsApp.** The site's own number is a delivery service for the platform's WhatsApp messages. Message templates are sent to Meta for approval, and Meta's webhook reports the result.
- **Threads**, with its own login.
- **Continue with Facebook** on the platform's sign-in page, for people who already have an account.

The plugin calls two hosts: `graph.facebook.com` and `graph.threads.com`.

> [!NOTE]
> The App ID and secret of the Meta app are the platform's. The platform owner enters them in Platform Settings. The plugin asks for them each time and keeps no copy. Each site still logs in to Meta for its own Page, Pixel and number.

---

## Table of Contents

- [Install](#install)
- [Set up a site](#set-up-a-site)
- [Workflow step](#workflow-step)
- [Events](#events)
- [Security](#security)
- [Endpoints](#endpoints)
- [What the plugin asks of the platform](#what-the-plugin-asks-of-the-platform)
- [Develop](#develop)
- [License](#license)

---

## Install

1. Publish the package (`npm publish`).
2. In the admin, open **Plugins → Install & update plugins**.
3. Install `opscms-meta-plugin`, or update it.
4. Switch the plugin on for each site that uses Meta.

The plugin makes its tables when it is installed (`meta_config`, `meta_approvals` and the table of the workflow step). A database that has the tables already keeps them. The version history is in `CHANGELOG.md`.

The plugin needs a platform that installs plugin bundles (opscms-sdk 0.2.0).

> [!WARNING]
> Tokens saved before the plugin was installed from npm were encrypted under the server's `META_ENCRYPTION_KEY`. The plugin cannot read them. The platform's re-key script moves them to each site's own key. Until it has run, such a site must log in with Facebook again.

In development mode, Meta allows a login only for people who are Testers, Admins or Developers of the Meta app. Customers can connect after the app is Live and App Review has granted the permissions.

---

## Set up a site

1. Open **Meta Business Suite → Meta Configs** and make a connection for the site. Save it.
2. Press **Log in with Facebook**. Meta opens a window. Log in with the account that manages the site's Page.
3. When the login can reach exactly one Page, catalogue, Pixel or WhatsApp number, the plugin chooses it. If there is more than one, choose from the lists under the button.
4. Or press **Set up with Meta** on the Pixel & Conversions API tab. Meta's window makes or picks the business and the Pixel.
5. Switch on what the site uses: the Pixel, the catalogue, WhatsApp, Threads.

If the login ends in the same tab instead of the window, press **Use this Page** yourself.

**Product links.** Every product in the catalogue links to `<Website URL>/item/<number>`. The site needs its Website URL, and the shop must answer that address.

**The shop.** The plugin asks the shop, when one is installed, for the shop's currency and for the products in a bundle's variant. A site with no shop sends no prices, and no currency is guessed: an event goes without its value, and the feed and catalogue leave the products out. Each bundle variant gets a product set in the catalogue. Only sets the plugin made are changed or removed.

---

## Workflow step

**Trigger Meta Conversion Event** (`trigger_meta_conversion`) sends one event to the Conversions API. Whatever the step leaves out, the plugin reads from the workflow: the email, phone, first and last name, the record's ID and the currency. Only SHA-256 hashes of the contact reach Meta. The event ID is made from the event's name and the record's ID, so the same record is not counted twice.

---

## Events

The plugin raises these events about a site's WhatsApp message templates. A workflow can start on any of them.

| Event | When |
| --- | --- |
| `meta.template.status_changed` | Meta approved, rejected, paused or disabled a template |
| `meta.template.needs_attention` | A template was not approved, so the owner must act |
| `meta.template.category_changed` | Meta changed the category of a template |
| `meta.template.quality_changed` | Meta changed the quality rating of a template |
| `meta.template.components_changed` | Meta changed the parts of a template |

---

## Security

- Tokens are encrypted under the key of the site they belong to. The plugin never sees a key.
- A token is never sent to the browser. The screens show only a masked App ID.
- The login's `state` is signed with a key the platform keeps for the plugin. The Facebook sign-in also sets a one-time cookie that only the browser that started it can match.
- A person acts only on a connection of a site they may access. The platform refuses the platform owner and any account with two-factor sign-in at the Facebook sign-in.
- Meta's webhook is checked with the app secret before its body is read.
- The Pixel endpoint takes events only from the origin of one of the platform's sites.

---

## Endpoints

All paths are under `/api`.

| Path | Use |
| --- | --- |
| `GET /meta-oauth/start`, `/meta-oauth/callback` | The Facebook login of a connection |
| `GET /meta-fbe/start`, `/meta-fbe/manage` | Set up with Meta, and Meta's page for it |
| `GET /threads-oauth/start`, `/threads-oauth/callback` | The Threads login |
| `GET /meta-login/status`, `/start`, `/callback`, `POST /unlink` | Continue with Facebook, and Disconnect Facebook |
| `POST /meta-events` | The server copy of a browser Pixel event |
| `GET /meta-catalog/feed` | The products as a CSV feed |
| `GET, POST /meta-webhook` | Meta's handshake, and its template and account events |

The choices a person makes on the connection page (Page, catalogue, Pixel, number, Disconnect, Sync) are actions of the platform's screens, not endpoints.

---

## What the plugin asks of the platform

The plugin asks the platform for: secrets (encrypt and decrypt), the site check, the rate limit, events and event handlers, the Meta app, the signing key, the sign-in session and the Pixel tag of a site. It asks the shop for `commerce.shopCurrency` and `commerce.bundleContents`. A platform or a shop that does not offer one leaves that feature off.

---

## Develop

```bash
npm install
npm test
npm run build   # dist/plugin.js, the file the platform installs
```

The plugin imports only Node's built-ins and `opscms-sdk`. The build refuses anything else.

## License

See `LICENSE`.
