# Releasing

Pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`: first the CI workflow, then `npm publish` through
npm trusted publishing (OIDC, no stored token, provenance attached by npm), then a GitHub release whose notes
are the matching section of `CHANGELOG.md`.

The workflow refuses to publish if the tag is not `v` followed by the `package.json` version, or if
`CHANGELOG.md` has no dated section for that version. A version already on npm is not published again, and
the workflow goes straight to the GitHub release.

## One-time setup

npm only attaches a trusted publisher to a package that already exists on the registry
([`npm trust`](https://docs.npmjs.com/cli/v11/commands/npm-trust/)). The first version is therefore published
by hand.

1. From a clean clone of `main`, logged in with `npm login`:

   ```sh
   pnpm install --frozen-lockfile
   npm publish --access public
   ```

   `prepublishOnly` runs `pnpm check` (lint, types, tests, build) before uploading.

2. On GitHub, in **Settings > Environments**, create the `npm` environment. Restricting its deployment tags to
   `v*.*.*` prevents any other ref from publishing.
3. Tag that commit and push the tag: `git tag v0.1.0 && git push origin v0.1.0`. The workflow finds 0.1.0 on
   npm, skips the publish and creates the GitHub release.
4. When the next version is ready, and not before (see the note below), open the package on npmjs.com, then
   **Settings > Trusted publishing**, choose **GitHub Actions** and enter:

   | Field             | Value                    |
   | ----------------- | ------------------------ |
   | Organization/user | `wallforfry`             |
   | Repository        | `emdash-plugin-plausible` |
   | Workflow filename | `release.yml`            |
   | Environment       | `npm`                    |

   With npm 11.15.0 or later, the command line does the same:
   `npm trust github emdash-plugin-plausible --repo wallforfry/emdash-plugin-plausible --file release.yml --env npm --allow-publish`.

5. In the same settings, under **Publishing access**, choose **Require two-factor authentication and disallow
   tokens**. Only the workflow can then publish.

A trusted publisher that publishes nothing within two days expires and must be deleted and created again
([trusted publishers](https://docs.npmjs.com/trusted-publishers/)). Create it on the day the next version's
tag is pushed.

## For each version

1. Move the entries under a new `## X.Y.Z (YYYY-MM-DD)` heading in `CHANGELOG.md` and commit.
2. Bump the version, which creates the commit and the `vX.Y.Z` tag:

   ```sh
   npm version patch   # or minor, or major
   ```

3. Push the commit and the tag:

   ```sh
   git push --follow-tags
   ```

4. Follow the **Release** run in the Actions tab. Once green, the version is on npm with its provenance and the
   GitHub release exists.

If the run fails before `npm publish`, fix the cause, delete the tag (`git push origin :vX.Y.Z` and
`git tag -d vX.Y.Z`) and push it again. If it fails after, rerun the failed job: the publish is skipped and the
release is created.
