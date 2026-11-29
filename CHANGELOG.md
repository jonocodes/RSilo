# Changelog

Notable changes to RSilo, newest first. Versions follow [semantic versioning](https://semver.org/); before 1.0 a minor version may change configuration or require a migration, and its entry says so.

## Unreleased

- Shows what is running. The footer of the home page and of every `/account` page names the release and the commit it was deployed from (`RSilo v0.4.1 · 45dc044`, with the deploy time on hover), and `GET /health` adds `version`, `commit` and `deployedAt`. `bun run deploy` tags each Worker Version with its commit (`WORKERS_CI_COMMIT_SHA` on Workers Builds, else `git rev-parse HEAD`, with `-dirty` for uncommitted changes), and a new `version_metadata` binding reads the tag back. There's no migration and no configuration change.

## 0.4.1 — 2026-11-28

A fix to local tooling and the Docker image. The deployed Worker behaves the same, and there's no migration or configuration change.

- `dev-token` issues tokens only for the Account the server serves ([#72](https://github.com/jonocodes/RSilo/issues/72)). It reads `ACCOUNT_USERNAME` the way its target server does (shell or `.dev.vars` offline; `wrangler.toml` `[vars]` or `.dev.vars` with `--d1`), defaults the username to it (rather than a hard-coded `alice`), and exits with an error naming the Account for any other username, instead of creating a user and a token that storage refuses with 403. A lone scopes argument is taken as the scopes: `bun run dev-token '*:rw'`. Quoted values in `.dev.vars` (`KEY="value"`) are now unquoted, as wrangler does, by the offline server too.

## 0.4.0 — 2026-11-28

RSilo now implements the current remoteStorage draft, 27, and Cloudflare Access can be set up without the dashboard. There's no migration and no configuration change: upgrade with `bun run deploy` (see [Upgrading an existing deployment](docs/self-hosting.md#upgrading-an-existing-deployment)).

- `bun run setup` sets up Cloudflare Access itself ([#61](https://github.com/jonocodes/RSilo/issues/61)). Given a Cloudflare API token that may edit Access (setup links to the token form, pre-filled), it creates or fixes the self-hosted Access application for `<host>/account`: an Allow policy for `OWNER_EMAIL` and the One-time PIN login method. Re-runs never create a second application, and `bun run setup --owner-email=…` now changes the sign-in email in one step. Without a token, setup prints the dashboard steps as before.
- Deploy-button Instances can set up Cloudflare Access too: while Access is missing, the finish-setup page on `/account` takes a pasted Cloudflare API token and creates the Access application for the Worker's own address and `OWNER_EMAIL`. The token is never stored. The manual steps stay below it.
- Implements remoteStorage draft 27 ([#69](https://github.com/jonocodes/RSilo/issues/69)). WebFinger advertises `draft-dejong-remotestorage-27` and the PKCE code flow (§10.1: authorization and token endpoints, `S256`) next to the implicit flow, so clients that support PKCE use it and get refresh tokens. GETs in Public folders send `Cache-Control: no-cache, public`. Documents and folder listings no longer send `Content-Encoding: identity`. Passes the [api-test-suite](https://github.com/remotestorage/api-test-suite/pull/52) at draft 27 with no failures or skips.

## 0.3.0 — 2026-11-05

The first tagged release. Everything before it was untagged development on `main`; a deployment from that time upgrades with `bun run deploy` (see [Upgrading an existing deployment](docs/self-hosting.md#upgrading-an-existing-deployment)).

### What it does

- A [remoteStorage](https://remotestorage.io/protocol.html) server on one Cloudflare Worker: WebFinger, OAuth (authorization code with PKCE S256, and the implicit flow remoteStorage.js uses), and storage with ETags, conditional requests, ranges and public sharing.
- One Account per Instance ([ADR-0002](docs/adr/0002-instances-are-single-user.md)), with `OWNER_EMAIL` the only required setting.
- `/account`: a dashboard (storage address, quota, connected apps you can revoke), a file manager and the consent page, all behind Cloudflare Access ([ADR-0001](docs/adr/0001-delegate-human-auth-to-cloudflare-access.md)).
- Files in R2, or in any S3-compatible bucket such as Backblaze B2's free tier ([ADR-0005](docs/adr/0005-s3-compatible-storage-backend.md)).
- Deploy with the Deploy to Cloudflare button, `bun run setup`, or Workers Builds. `bun run deploy` applies D1 migrations safely and prints rollback commands.
- Opaque bearer tokens stored only as hashes ([ADR-0003](docs/adr/0003-opaque-bearer-tokens-only.md)), native rate limits on failed auth, unauthenticated public reads and the token endpoint, and security logs.
- An offline server (SQLite and a local directory) for development and test suites, published as the multi-arch image `ghcr.io/jonocodes/rsilo`.
- A generated API reference at `/api` and in [docs/api.md](docs/api.md).

### Release tooling

- Pushing a tag `v<version>` publishes the Docker image as `:<version>` and `:latest`; the tag must match `package.json`.
- `hono` ≥ 4.12.18 and `@hono/node-server` ≥ 2.0.5, clearing the advisories `bun audit --prod` reported (none affected RSilo's use of them).
