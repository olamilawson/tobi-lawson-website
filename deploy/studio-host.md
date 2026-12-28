# Moving Studio to its own origin

Deploy this revision to the existing website first. Keep the existing Supabase project, accounts, administrator allowlist, RLS policies and debt services. No new SQL, API keys or password changes are required. The current password sign-in does not use an OAuth redirect.

## Prepare

Point studio.tobilawson.com at the website's VPS. Check that every A and AAAA record reaches that VPS and that ports 80 and 443 are reachable. In the Hostinger root terminal run

```bash
cd /var/www/tobilawson.com && bash deploy/studio-host.sh prepare
```

This installs a dedicated nginx virtual host with an explicit list of assets, a webroot certificate from Let's Encrypt and access to the same local monitor JSON. It checks the root and required modules over HTTPS. The public host keeps serving the old admin paths. No document or database migrations run.

Open https://studio.tobilawson.com/ and sign in with the same email and password. Check Writing, Analytics, Debt inbox and the Site settings menu. Sessions and recovery drafts belong to each browser origin. Before retiring the old address, recover or copy any unsaved work on each old browser. Published material is shared. Do not copy session tokens.

## Activate or reverse

After testing the login, run

```bash
cd /var/www/tobilawson.com && bash deploy/studio-host.sh activate
```

This finds the active public nginx file in sites-enabled by its exact server name, backs it up under /var/backups and installs temporary redirects for /admin, /admin.html and /admin/ including nested pages. It checks the config before reloading, tests all routes and reverts its edit on failure. If the vhost cannot be identified uniquely, it stops. The redirect does not forward query parameters. To reopen the previous address for recovery, run

```bash
cd /var/www/tobilawson.com && bash deploy/studio-host.sh restore
```

Restore keeps Studio running and removes the marked redirect. Normal website deployments update both origins. No need to run the host scripts for each release.

Local previews use separate ports. Run node .claude/serve.mjs 3042 --rendered after building the preview and node .claude/serve.mjs 3043 --studio in another terminal. The preview uses the configured Supabase project. Saving from an authenticated local console publishes to the live database.
