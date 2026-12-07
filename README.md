# emdash-plugin-plausible

Native [EmDash](https://emdashcms.com) plugin that adds [Plausible Analytics](https://plausible.io) to
the public site. The domain, the Plausible host and the tracking options are set in the EmDash admin:
no code change in the site's layout, no rebuild when a setting changes.

Supported EmDash versions: 1.7 and later on the 1.x line. Works with Plausible Cloud and with a
self-hosted Plausible Community Edition.

## Installation

```sh
pnpm add emdash-plugin-plausible
```

In `astro.config.mjs`:

```js
import emdash from "emdash/astro";
import { plausiblePlugin } from "emdash-plugin-plausible";

export default defineConfig({
	integrations: [
		emdash({
			plugins: [plausiblePlugin()],
		}),
	],
});
```

This is a native plugin, installed from npm. The EmDash plugin registry only lists sandboxed
plugins, and a sandboxed plugin cannot add a script to public pages: the `page:fragments` hook this
plugin uses is reserved to native plugins.

## Settings

Open **Plugins** in the admin, then the gear icon on the **Plausible Analytics** card. Editing the
settings requires the `plugins:manage` permission.

| Setting | Default | Effect |
| --- | --- | --- |
| Site domain | empty | Domain registered in Plausible, such as `example.com`. A pasted address is reduced to its domain: `https://Example.com/blog/` gives `example.com`. Several domains are separated by commas. Empty turns tracking off. |
| Plausible host | `https://plausible.io` | Address of the Plausible instance, without a path. |
| Relay events through the site | on | Sends events to the site, which forwards them to Plausible (see below). |
| Track outbound links | on | Sends an `Outbound Link: Click` event for links to other sites. |
| Track file downloads | on | Sends a `File Download` event for links to common file types. |
| Downloaded file types | empty | Extensions counted as downloads, such as `pdf, zip, epub`. They replace Plausible's list of common types; empty keeps that list. |
| Track form submissions | off | Sends a `Form: Submission` event when a visitor submits a form that passes its validation (see below). Plausible shows it once a goal of that name exists. |
| Hash-based routing | off | Counts a page view each time the URL fragment changes. |
| Stats API key | empty | Plausible key of type **Stats API**, used only to show the audience in the admin. Write-only: the form shows whether a key is set, never the key. |

The Stats API key is stored encrypted, so the server needs an `EMDASH_ENCRYPTION_KEY` environment
variable before the key can be saved. Generate one with `npx emdash secrets generate` and keep a
backup: a lost key makes the stored secret unreadable.

Elements with a `plausible-event-name=…` class always send a custom event when clicked, or when
submitted for a form: the tracker has no option to turn this off. A form carrying such a class, or
inside an element that does, sends its custom event instead of `Form: Submission`. A form submitted
by script with `form.submit()` fires no submit event, so it is not counted.

A change applies to the next page rendered. EmDash checks only the type of a setting when it is
saved, so an invalid value (a domain with a space, a host with a path) is accepted by the form. It
turns tracking off; the Audience page and widget then name each invalid setting and the reason, and
the server log reports the same.

## Audience in the admin

The plugin adds an **Audience** page to the admin menu and an **Audience** widget to the dashboard,
both readable with the `plugins:read` permission. Until the site domain and a Stats API key are set,
they explain what is missing.

- The widget shows the last 7 days: unique visitors, pageviews, bounce rate and visit duration, each
  compared with the 7 days before, and a chart of visitors and pageviews per day.
- The page shows the same figures over the last 7 days, 30 days or 12 months, the chart (per day, or
  per month over 12 months), and the top 10 pages, sources and countries.

![Audience page over the last 30 days: four figures, a daily chart and the top pages](docs/screenshots/audience-page.png)

![Audience widget on the dashboard, over the last 7 days](docs/screenshots/audience-widget.png)

The screenshots show test data from the fixture in `fixtures/`.

Create the key in Plausible: account settings, **API Keys**, **New API Key**, type **Stats API**,
with the team that owns the site selected. The figures come from Plausible's Stats API v2
(`POST <host>/api/v2/query`), queried by the server: the key never reaches the browser.

Plausible limits the Stats API to 600 requests per hour by default. The page costs 7 requests and
the widget 4, so each answer is kept 5 minutes in the plugin's KV store, one entry per report and
period. When Plausible is down, its host cannot be resolved or the limit is reached, the last
answers are shown for up to an hour, under a notice that gives their age. Otherwise the page explains the error: key refused, unknown
site, query rejected with Plausible's reason, Plausible down, limit reached or a local or private
host refused by EmDash.

Dates are calendar days in the site's time zone: Plausible tells the plugin what day it is there.
The previous period covers the same span just before: the 7 or 30 days before, or for 12 months the
same months one year earlier, up to the same day.

The key is stored encrypted with `EMDASH_ENCRYPTION_KEY`. If that variable changes, EmDash can no
longer decrypt the key: the page asks for it again, and tracking keeps working.

## How it works

The plugin adds one `<script>` to the `<head>` of every public page, through EmDash's
`page:fragments` hook. Admin pages are never tracked.

The script is Plausible's official tracker, [`@plausible-analytics/tracker`](https://www.npmjs.com/package/@plausible-analytics/tracker),
bundled into the plugin at build time and written inline in the page. Its settings are `data-*`
attributes on the same element, so the code is identical on every page and nothing is downloaded at
render time. EmDash refuses to serve JavaScript from a plugin route, which is why the script is
inline rather than served at its own URL.

With **Relay events through the site** on, the tracker sends events to `/_emdash/api/plugins/plausible/event`.
That route forwards each event to `<host>/api/event` with the visitor's IP address and user agent,
which Plausible needs to count unique visitors. It refuses events for any domain other than the
configured one, so it cannot relay traffic for other sites. No request from the visitor's browser
goes to the Plausible host, so blockers that filter that host let the events through.

With **Relay events through the site** off, the tracker sends events to `<host>/api/event` directly.

### Visitor IP address behind a proxy

On Cloudflare, EmDash reads the visitor's address from Cloudflare's headers. Elsewhere, behind a
reverse proxy such as Traefik, Caddy or nginx, it ignores forwarding headers unless they are
declared trusted. Without that, the relay cannot pass on the visitor's address and Plausible counts
every visitor as the server. Declare the header your proxy sets:

```js
emdash({
	trustedProxyHeaders: ["x-forwarded-for"],
	plugins: [plausiblePlugin()],
});
```

or set `EMDASH_TRUSTED_PROXY_HEADERS=x-forwarded-for` in the environment. Only declare a header that
your proxy overwrites: a header a visitor can set themselves lets them choose the address Plausible
records.

The relay sends the address in both `X-Forwarded-For` and `X-Plausible-IP`. Plausible Community
Edition reads `X-Plausible-IP` first, which matters when the Plausible instance itself sits behind
Cloudflare: Cloudflare replaces the forwarded address with the relaying server's.

### Content Security Policy

The inline script needs `script-src 'unsafe-inline'`, or a nonce the site adds itself. Events need
`connect-src 'self'` with the relay on, or the Plausible host in `connect-src` with it off.

## Limits

- The tracker version is the one bundled in the plugin release: a fix in
  `@plausible-analytics/tracker` reaches the site with the next plugin version.
- Besides page views and the enabled events, the tracker sends `engagement` events (scroll depth and
  time on page). Plausible Community Edition records them from version 3.0.
- The server reaches Plausible through EmDash's HTTP client, which refuses `localhost` and any host
  resolving to a private or reserved address. With a Community Edition instance reached only over a
  private network or the same Docker host, the relay and the Audience page fail; turn **Relay events
  through the site** off so that browsers send events to the host directly.
- Editors browsing their own site are counted. To exclude a browser, open the site's console and run
  `localStorage.plausible_ignore = "true"`.
- The admin shows a summary. Goals, custom properties, filters and real-time visitors stay in the
  Plausible dashboard.

## Development

```sh
pnpm install
pnpm check   # lint, types, tests, build
```

Releases are described in [RELEASING.md](RELEASING.md).

## License

MIT
