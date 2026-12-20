/* The only file you need to edit. Fill these in after running the Apps Script setup
   (see README.md). Leave a value empty and the site simply hides whatever depends on it. */
window.PRETEXT = {
  // Where the site lives once published, e.g. "https://pretext.blog" or "https://yourname.github.io/pretext"
  SITE_URL: "https://www.pretextwriting.com",

  // Programme dates (local dates, YYYY-MM-DD)
  START_DATE: "2026-12-21",
  END_DATE: "2027-01-17",

  // Printed by setup() in the Apps Script log
  PUBLIC_SHEET_ID: "1JvocpCPeM0IbfK7LJZyFfWuZtyTe185s-WpYBmK-xKc",

  // The web app URL from Apps Script: Deploy > New deployment > Web app
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbwXt1YS4nV1FhwI4loR8GV_qKoR1jkJv_rql0jlw9uAueyI7cyAUxuKd0V6Lh4-VSws/exec",

  // The plain check-in form (fallback for /checkin when a personal link can't load)
  CHECKIN_FORM_URL: "https://docs.google.com/forms/d/e/1FAIpQLSdJCTPzsbG3o7c3ykaMPpBoLJzTOrqx1txjKthr_WY7mOGHSg/viewform",

  // Shown in the FAQ and footer
  CONTACT_EMAIL: "maxblackbourn@college.harvard.edu",

  // Optional: Slack invite link, shown after someone signs
  SLACK_URL: "https://join.slack.com/t/pretext-workspace/shared_invite/zt-4lgevf7p0-KpVurfXOGiPwXqtvrGmSUg",

  // Show the sign-up count and the "Signed so far" list on the homepage. Off until the numbers are worth showing.
  SHOW_SIGNUPS: true,
  // Test or fake sign-ups to keep off the site (also taken off the count). Deleting the row in the admin sheet is the permanent fix.
  HIDE_NAMES: ["asdsad"]
};
