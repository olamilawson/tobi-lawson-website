# Editorial desk and evidence inbox

## Activate

1. Open the existing site's Supabase project. In SQL Editor run all of deploy/studio.sql together. The existing public.is_site_admin() and site_admins allowlist from supabase_schema.sql must already exist. No additional user, key, Edge Function or scheduled Supabase job is needed. Do not paste the service key into the browser.
2. Confirm Storage shows debt-inbox as private and essay-media as public. Check the project's upload limit permits 12 MB. The Data API needs the existing public schema. Test with an allowed user. The setup SQL refuses to change an existing bucket's privacy.
3. After pushing this code, deploy using HANDOFF.md section 6. From the VPS root web terminal run the following. The installer uses /etc/tobi-debt.env and the existing tobi-debt user. It installs ClamAV, FreshClam, Poppler and unzip. Allow enough memory for signature loading. If the initial signatures are still downloading, wait for FreshClam to finish and rerun the installer.

```bash
cd /var/www/tobilawson.com && bash deploy/install-studio.sh
```

4. In /admin/ open Debt inbox. Confirm the reports have arrived and compare the actual page with the proposed value. Use Analytics after a real visit to the production site. No historical traffic is reconstructed.

## Daily workflow

Upload an official PDF and cite a permanent publisher URL without query parameters. Use one positive reported amount per submission, its unit, page number, coverage and actual reporting dates. Stock is a point in time. The scanner runs every five minutes, four items per run, checks the digest and publisher host, scans before text extraction and looks for a numeric match on that page. This cannot authenticate an uploaded document, establish the figure's meaning, verify the denominator or establish that a report is the latest revision. Review the original at the official source. Unreadable scans need a text PDF or manual review outside this workflow. Reject incorrect submissions and submit corrected evidence. Retry transient errors after fixing the scanner or storage. Never open a flagged file.

The daily NBS worker checks the newest package in catalogue 172 at 08:20 UTC and recognises the quarterly PDF names, page layout, naira stock units and methodology tested on the first two 2026 quarters. Format changes fail closed. NBS uses DMO data. It is another publication of the stock figure, not independent corroboration. No stock series replaces debt service. CBN, Budget Office, World Bank, DMO and NBS documents can be submitted manually. Compare flags exact matches or discrepancies only across distinct documents and publishers with identical measure, period, coverage and units. Resolve differences and check fiscal definitions yourself.

Accept evidence keeps it private. Publish fact and citation explicitly releases only the selected fields in the supplemental ledger. Withdraw removes it from future responses. The pinned chart and the existing CLI approval queue are separate. Downloads for viewing use short-lived signed URLs. Keep the private bucket, database and /var/lib/tobi-debt backed up. Rejected files, failed uploads and unreferenced public images can remain in Storage. Review these manually before removal.

```bash
systemctl list-timers --all --no-pager 'debt*'
journalctl -u debt-inbox.service -u debt-nbs.service -u clamav-freshclam -n 40 --no-pager
systemctl start debt-nbs.service && systemctl start debt-inbox.service
```

To pause the new jobs run `systemctl disable --now debt-inbox.timer debt-nbs.timer`. The main collector remains independent.

## Writing and readership

Writing opens first. A local recovery draft is stored per essay, account and browser, plus one new-essay slot. Ctrl/Cmd+S saves locally. Use Publish changes to publish. Closing a modal retains recovery text. On shared devices clear site data after publishing. Images uploaded via the Image dialog are **public immediately**, even in a draft. Use plain HTTPS links for audio and supported video links. Source accepts {sup:2}, {sub:2}, {mark:text}, {u:text}, {s:text}, @audio(https://example.org/voice.mp3) and simple pipe tables. P.S. appends a formatted paragraph.

Analytics records daily Lagos-time totals without visitor IDs. It ignores Do Not Track, Global Privacy Control, automation and nonproduction hosts. Internal paths omit queries. External links and referrals retain hostnames only. Read counts require 30 active page seconds and 50% essay depth. Finishes require 30 seconds and 90%. Active time is estimated in 15-second intervals and pauses after a minute without interaction. These are engagement estimates. Counts include repeat visits and can be affected by blockers, bots or fabricated requests to the public increment function. They are unsuitable for billing. Review your site's privacy notice and retention needs before activation. The dashboard shows up to 90 days. The database retains daily aggregates until removed.

## DMO enquiry draft

Please can you advise on an authorised machine-readable feed or stable download links for total public debt, domestic debt service and external debt service? The listings load successfully, but the official PDF links return HTTP 403 from multiple networks. We use them for a public data explorer with source attribution and editorial review. We would appreciate any guidance on access, revision notices and permitted polling frequency.

Use https://www.dmo.gov.ng/contact-us to send the enquiry if desired.
