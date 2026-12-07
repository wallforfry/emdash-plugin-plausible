# Local test fixtures

A Plausible Community Edition and an EmDash site that loads the plugin from this repository, to
check the tracker, the relay and the Audience page by hand.

## Plausible

Create `plausible/.env` (ignored) with `SECRET_KEY_BASE`, generated with `openssl rand -base64 48`,
then start it:

```sh
docker compose -f fixtures/plausible/compose.yml up -d
```

Open <http://localhost:8000>, register, add the site `fixture.localhost`, and create a key of type
**Stats API** under account settings, **API Keys**.

## EmDash site

Create `site/.env` (ignored) with `EMDASH_ENCRYPTION_KEY`, generated with
`pnpm --dir fixtures/site exec emdash secrets generate`, then:

```sh
pnpm build
pnpm install
pnpm --dir fixtures/site dev
```

The site uses a copy of the built plugin, which `pnpm install` does not always refresh. After a
change, rebuild, delete the copy, reinstall and restart the site:

```sh
pnpm build
rm -rf node_modules/.pnpm/emdash-plugin-plausible@file*
pnpm install
```

The site
answers at <http://fixture.localhost:4380>. Plausible's tracker skips the hostname `localhost`
only, so `fixture.localhost` is counted. Sign in through
`/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin`, then
`/_emdash/api/auth/dev-bypass`.

## Reaching Plausible from the plugin

EmDash's HTTP client refuses `localhost` and private addresses, so `http://localhost:8000` as the
Plausible host shows the "host refused" banner. To see real figures, expose Plausible at a public
address for the duration of the test, for example with a Cloudflare quick tunnel:

```sh
cloudflared tunnel --url http://localhost:8000
```

Set the printed `https://….trycloudflare.com` address as the Plausible host, and stop the tunnel
when done: while it runs, anyone with the address reaches the instance.
