# Public subscription URLs behind a proxy

Set `subscribe_url` to the public HTTP(S) base URL, or a comma-separated list of public bases. This setting remains the source for randomly distributed subscription links. Numeric hostname ranges and `[uuid]` hostname patterns remain supported.

On subscription requests, a reverse proxy should overwrite `X-Xboard-Public-Origin` with the original public origin (scheme, hostname, optional port; no path or token). Pages does this only for the configured subscription route and removes client-supplied markers on other API routes.

The subscription renderer validates that origin against `subscribe_url`. It uses the matching public base for direct rules and embedded update URLs. Unknown, malformed or mismatched origins are rejected; the marker is not a general trusted-host override. The upstream Host is never used as the public base when subscription URLs are configured. Older proxies without the marker use a configured public base until updated.

Clash, ClashMeta, Stash, Surge and Surfboard use the same request-local resolver. Clash's public profile website header also uses the public base. The existing `app_url` value is not changed, including its use in node installation commands.

For integrated deployments with an empty `subscribe_url`, `app_url` (or the request origin when unset) remains the base. API-only deployments require an explicit public `subscribe_url` instead of falling back to the hidden API origin.

After changing domain configuration, test each entry with the actual client formats in use. Already downloaded configurations only change after the client refreshes its subscription.

Run the pure resolver checks with `php tests/subscription-url.php`.
