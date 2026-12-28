# Supported operations and what they modify
| Action | Command | Modifies |
|---|---|---|
| Create bench | `bench init` | new directory under chosen parent |
| Create site | `bench new-site` | site dir + new database |
| Migrate | `bench --site S migrate` | site database schema/data |
| Backup | `bench --site S backup [--with-files]` | adds files in site/private/backups |
| Restore | `bench --site S restore FILE` (+ optional safety backup first) | **overwrites site database** (and files if chosen) |
| Delete site | `bench drop-site S` | **drops database, archives/removes site dir** |
| Clear cache | `bench --site S clear-cache` | redis cache |
| Get app | `bench get-app` | clones into bench `apps/` |
| Install/Uninstall app | `bench --site S install-app / uninstall-app` | site database |
| Build assets | `bench build` | `sites/assets` |
| Dev server | `bench start` | spawns processes; ports from common_site_config |
| Git fetch | `git fetch --prune origin` | remote-tracking refs only |
Read-only: discovery, status, branches, commits, config viewing (secrets masked), list-apps.
The app never runs `git reset/clean/checkout` or arbitrary commands.
