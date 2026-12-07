# Changelog

## 0.1.0 (2026-12-07)

### Added

- Plausible tracker added to every public page through `page:fragments`, configured from the
  generated settings form: site domain, Plausible host, outbound links, file downloads, tagged
  events and hash-based routing.
- Optional relay: the tracker is embedded inline, cached for 24 hours in the plugin KV store, and
  events go through `/_emdash/api/plugins/plausible/event` with the visitor's IP address and user
  agent. Events for another domain are refused.
