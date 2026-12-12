# XBoard repository layout

| Component | Source in this repository | Production today |
| --- | --- | --- |
| XBoard API | Repository root | Existing XBoard backend deployment |
| Admin frontend | `frontend/admin` | Cloudflare Pages project `xbord-admin`, previously `xboard-admin` / `main` |
| User frontend | `frontend/user` | Cloudflare Pages project `xboard-user`, previously `xboard-user` / `master` |

The Go node agent, its tags, downloads and publishing remain in the separate
[mydss-dev/Xboard-Node](https://github.com/mydss-dev/Xboard-Node) repository.
Nothing in this import changes production settings.

Both frontends build independently with `npm ci` and `npm run build:cloudflare`
from their own folder. Pages output is `dist` relative to that folder. Keep each
project's current Node version, build-time and runtime environment variables,
custom domains and proxy behavior. Do not copy environment values into Git.

Before changing the production Pages sources, verify an isolated deployment
from each folder against the existing public entry points: admin login, user
navigation, API proxy, subscription link and WebSocket path. Keep the previous
repository and deployments available for rollback.

The admin import preserves the existing public commit history. The user import
is an MIT-licensed snapshot of the deployed source, not a publication of the
old private repository or its history.
