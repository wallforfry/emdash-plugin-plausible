# Changelog

## 0.2.1 (2026-12-07)

### Fixed

- **Site domain** accepts a pasted address: the scheme, path, query and fragment of each entry are
  dropped, so `https://example.com/` gives `example.com` instead of turning tracking off.
- **Plausible host** ignores surrounding spaces.
- The Audience page and widget name each invalid setting by its label and give the reason, such as
  `Site domain: "not a domain" is not a domain name`, instead of a generic message. The server log
  uses the same wording.

## 0.2.0 (2026-12-07)

### Added

- **Track form submissions** setting: sends a `Form: Submission` event when a visitor submits a
  form that passes its validation.
- **Downloaded file types** setting: the extensions counted as file downloads, replacing
  Plausible's default list when set.
- `dist/THIRD_PARTY_LICENSES.md`, the MIT notice of the bundled tracker.
- **Audience** admin page and dashboard widget, built with Block Kit from Plausible's Stats API v2:
  unique visitors, pageviews, bounce rate and visit duration compared with the previous period, a
  chart per day or per month, and the top 10 pages, sources and countries. The page offers the last
  7 days, 30 days or 12 months; the widget shows the last 7 days.
- **Stats API key** setting, stored encrypted as a secret field. Answers are cached 5 minutes in the
  plugin KV store, and the last answers are shown for up to an hour, with their age, when Plausible
  is down or rate limited. Periods end on today in the site's time zone.

### Changed

- **Serve through the site** is renamed **Relay events through the site**; the stored setting is
  unchanged.
- The tracker is Plausible's official `@plausible-analytics/tracker` 0.4.7, bundled into the plugin
  and always written inline. The relay setting now only chooses where events go: the site's relay
  or the Plausible host. The script is no longer downloaded from the Plausible host nor cached in
  the plugin KV store.
- The script cache left by 0.1.0 in the plugin KV store is deleted on the first page render after
  the upgrade.
- Elements with a `plausible-event-name=…` class always send their custom event.
- The tracker also sends `engagement` events (scroll depth, time on page), relayed like the others.

### Removed

- **Track tagged events** setting, now always on.
- `scriptUrl` export.

## 0.1.0 (2026-12-07)

### Added

- Plausible tracker added to every public page through `page:fragments`, configured from the
  generated settings form: site domain, Plausible host, outbound links, file downloads, tagged
  events and hash-based routing.
- Optional relay: the tracker is embedded inline, cached for 24 hours in the plugin KV store, and
  events go through `/_emdash/api/plugins/plausible/event` with the visitor's IP address and user
  agent. Events for another domain are refused.
