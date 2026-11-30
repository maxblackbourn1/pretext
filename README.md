# Pretext

Live at **https://www.pretextwriting.com**.

A free, remote winter writing sprint for people who take AI risk seriously, running from 21 December 2026 to 17 January 2027.

This repository is the whole website. It is plain HTML, CSS and JavaScript with no build step, so GitHub Pages can serve it as it is.

```
index.html        homepage (intro animation, ribbons, futures chart, FAQ)
pact.html         the sign-up pact
css/              site.css (shared), home.css, pact.css
js/config.js      the only file you need to edit
js/ribbons.js     ribbon engine (draw-in and glow)
js/brand.js       the ribbon under the "pretext" wordmark
js/futures.js     the "Why write now" chart
js/live.js        reads live numbers from the public Google Sheet
js/home.js        homepage choreography
js/pact.js        pact typing, stamp, celebration and share card
fonts/            self-hosted fonts (no Google Fonts requests)
img/              favicon and the link-preview card (og.png)
backend/Code.gs   Google Apps Script: receives sign-ups, check-in form, stats
tools/og.html     re-renders img/og.png if you change the card
```

The site shows nothing invented. Until sign-ups exist, the live count and the "Already signed" list stay hidden, and they appear on their own once the public sheet has rows.

## 1. Put it on GitHub Pages (about 5 minutes)

1. Create a new public repository on GitHub, for example `pretext`.
2. Upload the contents of this folder so that `index.html` sits at the top level of the repository. You can drag the files in through **Add file > Upload files**, or push them with git.
3. In the repository, open **Settings > Pages**. Under "Build and deployment", choose **Deploy from a branch**, then branch `main` and folder `/ (root)`, and click **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/pretext/`.

Until step 2 below is done, the pact page works as a preview. People can fill it in and see the celebration, but nothing is saved, and a small notice on the page says so.

## 2. Connect sign-ups (about 10 minutes)

Use a personal Google account, because school accounts often block "anyone with the link" sharing.

1. Go to <https://script.google.com>, click **New project**, delete the sample code, and paste in all of `backend/Code.gs`.
2. In the `CONFIG` block at the top, fill in `ORGANISER_EMAIL` and `WEBSITE_URL`, plus `SLACK_INVITE_URL` if you have one. Click **Save**.
3. Choose `setup` in the function dropdown and click **Run**. Approve the permissions; Google will warn that the app is unverified, so click **Advanced** and then **Go to project**. This creates:
   - a **private admin sheet**, which holds emails, so never share it;
   - a **public data sheet**, view-only and without emails, which the website reads;
   - the **daily check-in Google Form**;
   - a trigger that rebuilds the public numbers every 15 minutes.
4. Click **Deploy > New deployment**. Choose the type **Web app**, set "Execute as" to **Me** and "Who has access" to **Anyone**, then click **Deploy**. Copy the URL that ends in `/exec`.
5. Run `printLinks` and open **Execution log**. It prints `PUBLIC_SHEET_ID` and every other link.
6. Fill in `js/config.js`:

   ```js
   SITE_URL: "https://<your-username>.github.io/pretext",
   PUBLIC_SHEET_ID: "…from printLinks…",
   APPS_SCRIPT_URL: "https://script.google.com/macros/s/…/exec",
   CONTACT_EMAIL: "you@example.com",
   SLACK_URL: "https://join.slack.com/…"   // optional
   ```

7. Commit the change. GitHub Pages redeploys within a minute.

**Test it.** Open the `/exec` URL in a browser and you should see `{"ok":true,…}`. Then sign the pact on the live site. A new row should appear in the admin sheet's **Signups** tab, you should receive the welcome email, and the homepage should show "1 person has signed" within a few seconds of reloading.

If you edit `Code.gs` later, use **Deploy > Manage deployments > Edit > Version: New version** so the same `/exec` URL keeps working.

## 3. Link previews

`og:image` is currently the relative path `img/og.png`. Some sites, including Slack, X and LinkedIn, need a full URL. Once you know the address, change the line in both `index.html` and `pact.html` to the full URL, for example:

```html
<meta property="og:image" content="https://<your-username>.github.io/pretext/img/og.png">
```

## 4. Optional: your own domain

Buy the domain and add a `CNAME` file containing just the domain (for example `pretext.blog`). Then set the DNS records GitHub lists under **Settings > Pages > Custom domain**, tick **Enforce HTTPS**, and update `SITE_URL` and the `og:image` URLs.

## 5. During the programme

| When | What to do |
| --- | --- |
| Before 21 Dec | Share the check-in form link (the welcome email already includes it) and the Slack invite. |
| Daily | Nothing; stats rebuild every 15 minutes. If you set `SLACK_WEBHOOK_URL`, a reminder posts at 20:00. |
| End of week 1 | Run `suggestPods()`, review the **Pods (suggested)** tab, then create the pod channels. |
| Weekly | Check the admin **Status** tab for people with two or more missed days. Add favourite posts to **Highlights**. |

## Not built yet

- **Leaderboard and posts feed.** The public sheet already has `People`, `Posts` and `Highlights` tabs with pieces, words, streaks and latest posts. The website reads only the sign-up count and names for now. A leaderboard page reading those tabs is the obvious next addition once check-ins start on 21 December.
- **Editing a pact.** Signing again with the same email replaces the earlier tiers and choices in the stats.

## Notes

- **Reduced motion.** Visitors who ask their system for reduced motion skip the intro and see the ribbons fully drawn, without animation.
- **Intro replay.** The intro plays once per browser session. To see it again, open the page in a new tab or window.
- **Privacy.** Emails stay in the private admin sheet. The public sheet only lists people who chose "List me publicly".
- **Credit.** Pretext is inspired by [Inkhaven](https://www.inkhaven.blog/) and is not affiliated with it.
