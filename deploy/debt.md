# Nigeria Debt Explorer operations

The original report stays at /debt/data.json. Its chart, source images and CSV belong to the October 2026 edition. The separate /debt/live/monitor.json drives the IMF comparison, exchange rate context, review notices and publication ledger. The checked-in monitor.json is a dated fallback. Back up /var/lib/tobi-debt independently of Git.

## First installation on Ubuntu

After deploying this revision using HANDOFF.md, run as root from /var/www/tobilawson.com. Use a system-wide Node installation (18.19+), curl and Poppler. The installer creates the unprivileged tobi-debt user, a private archive and a writable public output directory. The service can read the application and write only its own state, output and temporary files.

```bash
apt-get install -y poppler-utils
bash deploy/install-debt.sh
journalctl -u debt.service -n 40 --no-pager
systemctl list-timers debt.timer
curl -fsS https://tobilawson.com/debt/live/monitor.json -o /dev/null
```

The first run starts in the background. Partial collection returns success with a warning in the journal. A complete outage of all seven feeds, a failed archive write or a Supabase error returns nonzero. Look at the ledger and journal, then retry with systemctl start debt.service. The timer runs at 06:15, 12:15 and 18:15 Lagos time. Only due feeds are fetched. Failed sources become eligible after five hours, then after 24 hours from the third failure and 48 hours from the seventh. A successful retrieval resets the delay. The CBN rate runs daily, reports weekly and IMF every 30 days. Ola flags sources after three consecutive failed collection attempts. A successful retrieval clears the alert. If the primary stock listing fails, the collector checks the alternate DMO public debt index. Blocked reports remain unpublished. Only the first matching document on each ordered listing is fetched. For the Budget Office this is the newest year folder. Check for intervening publications after outages. Raw responses live in the archive under their SHA-256 names. Monitor disk space. Stop the schedule with systemctl disable --now debt.timer.

## Review from the web terminal

```bash
cd /var/www/tobilawson.com
review_debt() {
  sudo -u tobi-debt env DEBT_STATE=/var/lib/tobi-debt node scripts/debt-update.mjs "$@"
}
review_debt review
# Substitute the actual key and full digest printed by review.
review_debt approve imf DIGEST
review_debt approve budget DIGEST /var/lib/tobi-debt/rows.json
review_debt reject budget DIGEST
# Only for a discovered URL that the publisher did not let the collector download.
review_debt import stock /var/lib/tobi-debt/report.pdf
```

Run only the action you intend. An import enters review. Check that the file matches the listed publication, date and period before approving. The command rechecks the archived digest. A rejected digest stays suppressed until the source changes. Use refresh --force to recheck all feeds. Review actions publish locally immediately. The scheduled service mirrors the latest public state on its next run if enabled.

The collector extracts candidate text lines with page numbers into DIGEST.lines.json when pdftotext is available. A reviewer must inspect the actual PDF including footnotes, units, revisions, revenue denominator and government coverage. Never approve unverified chart values as actuals. Missing values remain absent. For PDF approval supply a JSON array of records with year and page as integers, value as a nonnegative number, measure, unit, scope and method as strings and status as actual, estimate, projection or approximation. Include the exact quarter in scope for partial years. Ensure the service user can read the file.

Only a World Bank actual for a completed year with measure "Total debt service / revenue", unit "%" and scope "Consolidated government" qualifies for the updated headline. Other observations appear in the ledger. Conflicting historical IMF values, date regressions, same-day rate revisions and dollar rate changes over 10% require review. A new adjacent IMF year can append automatically within 15 percentage points of the previous year. These are editorial thresholds. The IMF feed may include estimates and projections. It gives no per-point observed flag. CBN central rates are contextual, separate from the illustrative exchange shock.

## Optional Supabase mirror

Apply deploy/debt.sql once in the intended project. Configure DEBT_SUPABASE_URL and DEBT_SUPABASE_KEY (a dedicated sb_secret_ key or legacy service_role JWT) in /etc/tobi-debt.env owned by root with mode 0600. Use the project URL from Connect and create a dedicated secret under Settings → API Keys. The Data API must expose the public schema. Never put credentials in the checkout. Only public snapshots go to Supabase. The local private queue remains authoritative. Ola's desk checks the public queue count and failure flags every five minutes while the briefing is open. No external messages are sent.

## Checks

Run node scripts/check-debt.mjs for offline checks. Use node scripts/debt-update.mjs refresh --force for a real collection run on a development machine. Its default private archive is ~/.tobi-debt. Do not run the development command as root on the VPS.

For private evidence, the NBS source and analytics, see [Studio setup](studio.md).
