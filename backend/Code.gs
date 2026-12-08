/**
 * PRETEXT — backend (Google Apps Script)
 * ------------------------------------------------------------------
 * The website's pact page posts sign-ups here. This script also makes the
 * daily check-in form, rebuilds the public numbers every 15 minutes, and can
 * post reminders to Slack.
 *
 * Run `setup()` once and it:
 *   1. Creates a PRIVATE admin spreadsheet (it holds emails, so never share it).
 *   2. Creates a PUBLIC spreadsheet (view-only link) that the website reads.
 *      It never contains emails, and only lists people who ticked "list me publicly".
 *   3. Creates the DAILY CHECK-IN Google Form, with answers saved to the admin sheet.
 *   4. Adds triggers: stats rebuild every 15 minutes, plus optional Slack messages.
 *
 * Then deploy it as a web app so the pact page can post to it (README.md has
 * the click-by-click steps):
 *   Deploy > New deployment > type "Web app" > Execute as "Me" > Who has access "Anyone".
 *   Copy the URL that ends in /exec into js/config.js as APPS_SCRIPT_URL.
 *
 * Functions you might run by hand later:
 *   printLinks()   print every link and the values for js/config.js
 *   rebuild()      recompute the public numbers now (also runs every 15 minutes)
 *   suggestPods()  fill the "Pods (suggested)" tab with pods of four
 *   testSlack()    send a test message to your Slack webhook
 */

const CONFIG = {
  PROGRAM_NAME: 'Pretext',
  START_DATE: '2026-12-21',        // Day 1 (a Monday). YYYY-MM-DD.
  WEEKS: 4,                        // 21 Dec 2026 to 17 Jan 2027.
  POD_SIZE: 4,
  WORD_CAP_PER_PIECE: 5000,        // Max words one piece adds to the word totals.
  LONG_PIECE_WORDS: 2000,          // A piece this long counts as two.
  ORGANISER_EMAIL: 'maxblackbourn@college.harvard.edu',           // Gets a copy of each new sign-up if filled in.
  WEBSITE_URL: 'https://www.pretextwriting.com',               // Once the site is live, e.g. https://pretext.blog
  SLACK_INVITE_URL: '',            // Optional. Included in the welcome email.
  SEND_WELCOME_EMAIL: true,        // Emails each signer the check-in link straight away.
  SLACK_WEBHOOK_URL: '',           // Optional. Slack incoming-webhook URL for reminders.
  REMINDER_HOUR: 20,               // Daily Slack reminder hour, in the script's timezone.
  FREE_DAYS: ['2026-12-25', '2027-01-01'], // Count as checked in for everyone, no check-in needed.
};

const SIGNUP_HEADERS = ['Timestamp', 'Name', 'Email', 'Blog URL', 'Timezone', 'Floor', 'Target', 'Stretch', 'Pod', 'Public listing'];

// ------------------------------------------------------------------ SETUP

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ADMIN_SS_ID')) {
    throw new Error('Already set up. Run printLinks() to see the links, or resetSetup() to start again.');
  }

  const admin = SpreadsheetApp.create(CONFIG.PROGRAM_NAME + ' admin (PRIVATE, has emails)');
  const pub = SpreadsheetApp.create(CONFIG.PROGRAM_NAME + ' public data (read by the website)');

  ensureSheet_(admin, 'Signups', SIGNUP_HEADERS);
  const checkin = buildCheckinForm_();
  checkin.setDestination(FormApp.DestinationType.SPREADSHEET, admin.getId());
  renameResponseSheet_(admin, checkin, 'Checkins');
  ensureSheet_(admin, 'Highlights', ['Week', 'Name', 'Title', 'URL', 'Why it was picked']);
  ensureSheet_(admin, 'Status', ['(rebuilt automatically)']);
  ensureSheet_(admin, 'Pods (suggested)', ['(run suggestPods)']);
  ensureSheet_(admin, 'Unmatched check-ins', ['(rebuilt automatically)']);
  removeDefaultSheet_(admin);

  ['Summary', 'People', 'Posts', 'Highlights'].forEach(function (n) { ensureSheet_(pub, n, ['(rebuilt automatically)']); });
  removeDefaultSheet_(pub);
  DriveApp.getFileById(pub.getId()).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  props.setProperties({
    ADMIN_SS_ID: admin.getId(),
    PUBLIC_SS_ID: pub.getId(),
    CHECKIN_FORM_ID: checkin.getId(),
  });

  ScriptApp.newTrigger('rebuild').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('dailySlack').timeBased().atHour(CONFIG.REMINDER_HOUR).everyDays(1).create();
  ScriptApp.newTrigger('weeklySlack').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).create();

  rebuild();
  printLinks();
}

function printLinks() {
  const p = PropertiesService.getScriptProperties().getProperties();
  if (!p.ADMIN_SS_ID) throw new Error('Run setup() first.');
  const checkin = FormApp.openById(p.CHECKIN_FORM_ID);
  let webapp = '';
  try { webapp = ScriptApp.getService().getUrl() || ''; } catch (e) {}
  Logger.log([
    '================ ' + CONFIG.PROGRAM_NAME + ' links ================',
    'CHECK-IN FORM (share with writers):  ' + checkin.getPublishedUrl(),
    'Edit check-in form:                  ' + checkin.getEditUrl(),
    'ADMIN sheet (private, has emails):   ' + SpreadsheetApp.openById(p.ADMIN_SS_ID).getUrl(),
    'PUBLIC sheet (view-only link):       ' + SpreadsheetApp.openById(p.PUBLIC_SS_ID).getUrl(),
    '',
    'Paste into js/config.js:',
    '  PUBLIC_SHEET_ID: "' + p.PUBLIC_SS_ID + '",',
    '  APPS_SCRIPT_URL: "' + (webapp || '<deploy as a web app first, then run printLinks again>') + '",',
    '',
    'Web app: Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.',
  ].join('\n'));
}

function resetSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  PropertiesService.getScriptProperties().deleteAllProperties();
  Logger.log('Triggers and saved IDs cleared. The old form and sheets are still in your Drive; delete them by hand if you like.');
}

// ------------------------------------------------------------------ SIGN-UPS (web app)

/** Health check: open the /exec URL in a browser and you should see {"ok":true}. */
function doGet() {
  return json_({ ok: true, program: CONFIG.PROGRAM_NAME });
}

/** Receives the pact from pact.html (form-encoded POST). */
function doPost(e) {
  const p = (e && e.parameter) || {};
  if (p.website) return json_({ ok: true });                 // honeypot: bots fill the hidden field
  const d = {
    name: clean_(p.name, 80),
    email: clean_(p.email, 120).toLowerCase(),
    blog: clean_(p.blog, 300),
    timezone: clean_(p.timezone, 80),
    floor: Number(p.floor), target: Number(p.target), stretch: Number(p.stretch),
    pod: /^yes/i.test(p.pod || '') ? 'Yes' : 'No',
    public: /^yes/i.test(p.public || '') ? 'Yes' : 'No',
  };
  const err = validate_(d);
  if (err) return json_({ ok: false, error: err });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties().getProperties();
    const admin = SpreadsheetApp.openById(props.ADMIN_SS_ID);
    const sh = ensureSheet_(admin, 'Signups', SIGNUP_HEADERS);
    sh.appendRow([new Date(), d.name, d.email, d.blog, d.timezone, d.floor, d.target, d.stretch, d.pod, d.public]
      .map(function (v) { return typeof v === 'string' ? safeCell_(v) : v; }));
  } finally {
    lock.releaseLock();
  }

  try { welcome_(d); } catch (e2) { console.warn('Welcome email failed', e2); }
  try { rebuild(); } catch (e3) { console.warn('Rebuild failed', e3); }
  return json_({ ok: true });
}

function validate_(d) {
  if (!d.name) return 'name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return 'email';
  if (d.blog && !/^https?:\/\/[^\s.]+\.[^\s]{2,}/i.test(d.blog)) return 'blog';
  const ok = function (n) { return Number.isInteger(n) && n >= 1 && n <= 14; };
  if (!ok(d.floor) || !ok(d.target) || !ok(d.stretch)) return 'tiers';
  if (!(d.floor <= d.target && d.target <= d.stretch)) return 'tiers';
  return '';
}

function welcome_(d) {
  const p = PropertiesService.getScriptProperties().getProperties();
  const checkinUrl = FormApp.openById(p.CHECKIN_FORM_ID).getPublishedUrl();
  if (CONFIG.SEND_WELCOME_EMAIL && MailApp.getRemainingDailyQuota() > 5) {
    const mail = welcomeEmail_(d, checkinUrl);
    MailApp.sendEmail({ to: d.email, subject: mail.subject, body: mail.text, htmlBody: mail.html,
      name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined });
  }
  if (CONFIG.ORGANISER_EMAIL) {
    MailApp.sendEmail(CONFIG.ORGANISER_EMAIL, 'New Pretext signer: ' + d.name,
      [d.name, d.email, d.blog, d.timezone, 'Tiers ' + d.floor + ' / ' + d.target + ' / ' + d.stretch, 'Pod ' + d.pod, 'Public ' + d.public].join('\n'));
  }
}

/** Sends one sample welcome email to ORGANISER_EMAIL, without creating a sign-up. Run it by hand from the editor. */
function sendTestWelcome() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const mail = welcomeEmail_({ name: 'Max Blackbourn', floor: 1, target: 3, stretch: 5, pod: 'Yes' }, FormApp.openById(p.CHECKIN_FORM_ID).getPublishedUrl());
  MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: '[Test] ' + mail.subject, body: mail.text, htmlBody: mail.html, name: CONFIG.PROGRAM_NAME });
  Logger.log('Test welcome email sent to ' + CONFIG.ORGANISER_EMAIL);
}

/** The welcome email, as HTML plus a plain-text fallback. Pure string-building, so it can be previewed outside Apps Script. */
function welcomeEmail_(d, checkinUrl) {
  const site = CONFIG.WEBSITE_URL || 'https://www.pretextwriting.com';
  const esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const first = esc(String(d.name).trim().split(/\s+/)[0]);
  const posts = function (n) { return n + (Number(n) === 1 ? ' post' : ' posts'); };
  const pod = /^yes/i.test(d.pod || '');
  const INK = '#141217', MUTE = '#6b6472', PLUM = '#5a1f6e', LINE = '#ece7ee';
  const serif = "Georgia,'Times New Roman',serif", sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const h = function (t) { return '<p style="margin:34px 0 10px;font-style:italic;font-weight:400;font-size:22px;line-height:1.3;font-family:' + serif + ';color:' + PLUM + '">' + t + '</p>'; };
  const para = function (t) { return '<p style="margin:0 0 14px;font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK + '">' + t + '</p>'; };
  const tier = function (label, n, note) {
    return '<tr><td style="padding:12px 0;border-top:1px solid ' + LINE + ';font-weight:600;font-size:15px;font-family:' + sans + ';color:' + INK + ';width:90px">' + label + '</td>' +
      '<td style="padding:12px 0;border-top:1px solid ' + LINE + ';font-style:italic;font-weight:400;font-size:20px;font-family:' + serif + ';color:' + PLUM + ';width:120px">' + posts(n) + '</td>' +
      '<td style="padding:12px 0;border-top:1px solid ' + LINE + ';font-weight:400;font-size:14px;line-height:1.5;font-family:' + sans + ';color:' + MUTE + '">' + note + '</td></tr>';
  };
  const steps = [
    "<b>Before the 21st:</b> if you don't have somewhere to publish yet, a free Substack takes a few minutes. It also helps to jot down a list of things you might write about.",
    pod ? '<b>In week one:</b> check in on at least five of the first seven days and you\'ll be placed in a pod of four from week two.'
        : "<b>In week one:</b> you chose to go solo, which is completely fine. If you change your mind, reply to this email and we'll find you a pod.",
  ];
  if (CONFIG.SLACK_INVITE_URL) steps.push('<b>Join the Slack</b> to meet everyone else: <a href="' + esc(CONFIG.SLACK_INVITE_URL) + '" style="color:' + PLUM + '">join here</a>.');

  const html =
    '<!doctype html><html><body style="margin:0;padding:0;background:#f4f1f3">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1f3"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fbfafa;border-radius:18px;overflow:hidden">' +
    '<tr><td><a href="' + site + '"><img src="' + site + '/img/email-header.png" width="600" alt="pretext" style="display:block;width:100%;height:auto;border:0;font-family:Georgia,serif;font-style:italic;font-size:28px;color:#141217;padding:0"></a></td></tr>' +
    '<tr><td style="padding:12px 44px 40px">' +
    '<p style="margin:0 0 6px;font-style:italic;font-weight:400;font-size:34px;line-height:1.2;font-family:' + serif + ';color:' + INK + '">Welcome, ' + first + '.</p>' +
    para('Your pact is signed. Pretext runs from <b>Monday 21 December</b> to <b>Sunday 17 January</b>, and you\'ll be writing alongside everyone else who signed.') +
    h('Your weekly goals') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
      tier('Floor', d.floor, 'What you\'ll manage even in a bad week.') +
      tier('Target', d.target, 'About 70% likely.') +
      tier('Aspirational', d.stretch, 'A week you\'d be very proud of.') +
    '</table>' +
    h('Checking in') +
    para('One check-in every day, by midnight your time with twelve hours\' grace. Rest days are one tap, and you can log them ahead of time (Christmas, a trip away), so you won\'t need to check in on those days.') +
    para('I\'ll email you the check-in link just before we start.') +
    h('What happens next') +
    steps.map(function (t) { return para(t); }).join('') +
    para('Any questions, just reply to this email.') +
    '<p style="margin:30px 0 0;font-style:italic;font-weight:400;font-size:20px;font-family:' + serif + ';color:' + INK + '">Max</p>' +
    '<p style="margin:2px 0 0;font-weight:400;font-size:13px;font-family:' + sans + ';color:' + MUTE + '">Organiser, Pretext</p>' +
    '</td></tr></table>' +
    '<p style="margin:18px 0 0;font-weight:400;font-size:12px;font-family:' + sans + ';color:#9a93a0">You\'re getting this because you signed the pact at <a href="' + site + '" style="color:#9a93a0">pretextwriting.com</a>.</p>' +
    '</td></tr></table></body></html>';

  const text = [
    'Welcome, ' + String(d.name).trim().split(/\s+/)[0] + '.', '',
    'Your pact is signed. Pretext runs from Monday 21 December to Sunday 17 January.', '',
    'Your weekly goals', 'Floor: ' + posts(d.floor) + '. Target: ' + posts(d.target) + '. Aspirational: ' + posts(d.stretch) + '.', '',
    'Checking in', 'One check-in every day, by midnight your time with twelve hours\' grace. Rest days are one tap, and you can log them ahead of time (Christmas, a trip away), so you won\'t need to check in on those days.',
    'I\'ll email you the check-in link just before we start.', '',
    'What happens next',
    steps.map(function (t) { return '- ' + t.replace(/<[^>]+>/g, ''); }).join('\n'), '',
    'Any questions, just reply to this email.', '', 'Max', 'Organiser, Pretext',
  ].join('\n');

  return { subject: 'Welcome to Pretext, ' + String(d.name).trim().split(/\s+/)[0], html: html, text: text };
}

// ------------------------------------------------------------------ CHECK-IN FORM

function buildCheckinForm_() {
  const f = FormApp.create(CONFIG.PROGRAM_NAME + ' daily check-in');
  f.setTitle(CONFIG.PROGRAM_NAME + ' daily check-in')
    .setDescription(CHECKIN_DESCRIPTION)
    .setConfirmationMessage('Logged. The website updates within 15 minutes. Go and cheer on someone in your pod.');

  const email = FormApp.createTextValidation().requireTextIsEmail().setHelpText('Use the email you signed the pact with.').build();
  const url = FormApp.createTextValidation().requireTextIsUrl().setHelpText('Please paste the full public link.').build();
  const words = FormApp.createTextValidation().requireNumberGreaterThanOrEqualTo(500)
    .setHelpText('Pieces need 500+ words. Under 500? Go back and log a progress note instead.').build();

  f.addTextItem().setTitle('Email').setHelpText('The one you signed the pact with.').setRequired(true).setValidation(email);
  f.addDateItem().setTitle('Check-in date').setHelpText('Your local date for the day you are logging.').setRequired(true);
  const kind = f.addMultipleChoiceItem().setTitle('What are you logging?').setRequired(true);

  const pagePublished = f.addPageBreakItem().setTitle('You published a piece');
  f.addTextItem().setTitle('Post link').setRequired(true).setValidation(url);
  f.addTextItem().setTitle('Post title').setRequired(true);
  f.addTextItem().setTitle('Word count').setRequired(true).setValidation(words);

  const pageUpdate = f.addPageBreakItem().setTitle('Progress note');
  f.addParagraphTextItem().setTitle('Progress update').setHelpText(PROGRESS_HELP).setRequired(true);

  const pageComments = f.addPageBreakItem().setTitle('Comments (optional)');
  f.addParagraphTextItem().setTitle('Comment links')
    .setHelpText('Links to thoughtful comments you left on other writers\' work today, one per line.');

  const pageRest = addRestPage_(f);
  kind.setChoices([
    kind.createChoice('I published a piece', pagePublished),
    kind.createChoice('Progress note', pageUpdate),
    kind.createChoice(REST_CHOICE, pageRest),
  ]);
  pageUpdate.setGoToPage(pageComments);
  return f;
}

const CHECKIN_DESCRIPTION = 'Once a day, by midnight your time (with twelve hours of grace).\nPublished something? Paste the link. Didn\'t? A line on how it went. Taking the day off? Pick rest day and you\'re done.';
const PROGRESS_HELP = 'A line or two is plenty: what you worked on, or what got in the way.';
const REST_CHOICE = 'Rest day';

/** Adds the rest-day section at the end of the form. Its page break also sends the comments section straight to submit. */
function addRestPage_(f) {
  const page = f.addPageBreakItem().setTitle('Rest day')
    .setHelpText('Enjoy it. Nothing else to fill in.')
    .setGoToPage(FormApp.PageNavigationType.SUBMIT);
  f.addDateItem().setTitle('Back on')
    .setHelpText('Optional. Away for a while? Put the day you\'ll be back and every day until then counts as checked in.');
  return page;
}

/** One-off: brings the live check-in form up to date (rest-day option, no word minimum). Safe to run twice. */
function upgradeCheckinForm() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const f = FormApp.openById(p.CHECKIN_FORM_ID);
  f.setDescription(CHECKIN_DESCRIPTION);
  const items = f.getItems();
  const find = function (title) { return items.filter(function (i) { return i.getTitle() === title; })[0]; };
  const progress = find('Progress update');
  if (progress) progress.asParagraphTextItem().clearValidation().setHelpText(PROGRESS_HELP);
  const note = find('Progress note');
  const comments = find('Comments (optional)');
  const pageRest = find('Rest day') ? find('Rest day').asPageBreakItem() : addRestPage_(f);
  const kind = find('What are you logging?').asMultipleChoiceItem();
  kind.setChoices([
    kind.createChoice('I published a piece', find('You published a piece').asPageBreakItem()),
    kind.createChoice('Progress note', note.asPageBreakItem()),
    kind.createChoice(REST_CHOICE, pageRest),
  ]);
  note.asPageBreakItem().setGoToPage(comments.asPageBreakItem());
  Logger.log('Check-in form updated: ' + f.getPublishedUrl());
}

// ------------------------------------------------------------------ STATS

function rebuild() {
  const p = PropertiesService.getScriptProperties().getProperties();
  if (!p.ADMIN_SS_ID) throw new Error('Run setup() first.');
  const admin = SpreadsheetApp.openById(p.ADMIN_SS_ID);
  const pub = SpreadsheetApp.openById(p.PUBLIC_SS_ID);
  const tz = admin.getSpreadsheetTimeZone();
  const model = buildModel_(admin, tz);
  const people = model.people;
  const curWeek = model.curWeek;
  const totalDays = CONFIG.WEEKS * 7;

  // Public: People (only those who opted in; no emails, ever)
  const peopleRows = people.filter(function (x) { return x.isPublic; })
    .sort(function (a, b) { return b.pieces - a.pieces || b.words - a.words || (a.joined < b.joined ? -1 : 1); })
    .map(function (x) {
      const latest = x.posts.length ? x.posts[x.posts.length - 1] : null;
      return [x.name, x.blog, x.floor, x.target, x.stretch, x.pieces, x.words, x.comments, x.checkinDays, x.streak,
        curWeek >= 0 ? x.weekPieces[curWeek] : 0, latest ? latest.title : '', latest ? latest.url : '', latest ? latest.date : ''];
    });
  writeTable_(pub, 'People', ['Name', 'Blog', 'Floor', 'Target', 'Stretch', 'Pieces', 'Words', 'Comments',
    'CheckinDays', 'Streak', 'ThisWeekPieces', 'LatestTitle', 'LatestUrl', 'LatestDate'], peopleRows);

  // Public: Posts (newest first)
  const posts = [];
  people.forEach(function (x) {
    if (!x.isPublic) return;
    x.posts.forEach(function (po) { posts.push([po.date, x.name, po.title, po.url, po.words]); });
  });
  posts.sort(function (a, b) { return a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0; });
  writeTable_(pub, 'Posts', ['Date', 'Name', 'Title', 'URL', 'Words'], posts.slice(0, 300));

  // Public: Summary (everyone counts in the totals, listed or not)
  const sum = function (k) { return people.reduce(function (s, x) { return s + x[k]; }, 0); };
  const dayNum = model.todayIdx < 0 ? 0 : Math.min(model.todayIdx + 1, totalDays);
  writeTable_(pub, 'Summary', ['Key', 'Value'], [
    ['program', CONFIG.PROGRAM_NAME],
    ['start', CONFIG.START_DATE],
    ['weeks', CONFIG.WEEKS],
    ['day', dayNum],
    ['writers', people.length],
    ['pieces', sum('pieces')],
    ['words', sum('words')],
    ['comments', sum('comments')],
    ['checked_in_today', people.filter(function (x) { return x.checkedInToday; }).length],
    ['updated', Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm z')],
  ]);

  // Public: Highlights (copied from the admin tab you fill in by hand)
  const hl = admin.getSheetByName('Highlights').getDataRange().getValues().slice(1)
    .filter(function (r) { return r[1] && r[3]; })
    .map(function (r) { return [r[0], r[1], r[2], r[3], r[4]]; });
  writeTable_(pub, 'Highlights', ['Week', 'Name', 'Title', 'URL', 'Why'], hl);

  // Admin: Status
  const statusRows = people.map(function (x) {
    let status;
    if (!x.wantsPod) status = 'Solo (opted out of pods)';
    else if (x.missesThisWeek >= 2) status = 'FLAG: 2+ missed days this week';
    else if (x.last7 >= 3) status = 'OK, pod-eligible';
    else status = 'Not yet pod-eligible (needs 3 check-ins in the last 7 days)';
    return [x.name, x.email, x.wantsPod ? 'yes' : 'no', x.target, x.tz, x.last7, x.missesThisWeek, x.streak,
      x.pieces, curWeek >= 0 ? x.weekPieces[curWeek] : 0, x.checkedInToday ? 'yes' : 'no', status];
  }).sort(function (a, b) { return a[11] < b[11] ? -1 : 1; });
  writeTable_(admin, 'Status', ['Name', 'Email', 'Wants pod', 'Target', 'Timezone', 'Check-ins last 7 days',
    'Missed this week (before today)', 'Streak', 'Pieces', 'Pieces this week', 'Checked in today', 'Status'], statusRows);

  writeTable_(admin, 'Unmatched check-ins', ['Timestamp', 'Email used', 'Date', 'Note'],
    model.unmatched.map(function (u) { return [u.ts, u.email, u.date, 'Email not found in Signups: ask them to re-sign or fix the email']; }));
}

function buildModel_(admin, tz) {
  const signups = readSheet_(admin.getSheetByName('Signups'));
  const checkins = readSheet_(admin.getSheetByName('Checkins'));
  const todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const todayIdx = dayIndex_(todayStr);
  const totalDays = CONFIG.WEEKS * 7;
  const curWeek = todayIdx < 0 ? -1 : Math.min(Math.floor(todayIdx / 7), CONFIG.WEEKS - 1);

  const byEmail = {};
  signups.rows.forEach(function (r) {
    const email = String(signups.get(r, 'Email') || '').trim().toLowerCase();
    if (!email) return;
    const prev = byEmail[email];
    byEmail[email] = { // a later signature from the same email replaces the earlier one
      joined: prev ? prev.joined : String(signups.get(r, 'Timestamp')),
      name: String(signups.get(r, 'Name') || '').replace(/^'/, '').trim() || email.split('@')[0],
      email: email,
      blog: String(signups.get(r, 'Blog URL') || '').replace(/^'/, '').trim(),
      tz: String(signups.get(r, 'Timezone') || ''),
      stretch: toNum_(signups.get(r, 'Stretch')),
      target: toNum_(signups.get(r, 'Target')),
      floor: toNum_(signups.get(r, 'Floor')),
      wantsPod: /^yes/i.test(String(signups.get(r, 'Pod') || '')),
      isPublic: /^yes/i.test(String(signups.get(r, 'Public listing') || '')),
      days: {}, posts: [], urls: {},
      pieces: 0, words: 0, comments: 0,
      weekPieces: zeros_(CONFIG.WEEKS), weekCheckins: zeros_(CONFIG.WEEKS),
    };
  });

  const unmatched = [];
  checkins.rows.forEach(function (r) {
    const email = String(checkins.get(r, 'Email') || '').trim().toLowerCase();
    const raw = checkins.get(r, 'Check-in date');
    const date = raw instanceof Date ? Utilities.formatDate(raw, tz, 'yyyy-MM-dd') : String(raw || '');
    const x = byEmail[email];
    if (!x) { unmatched.push({ ts: checkins.get(r, 'Timestamp'), email: email, date: date }); return; }
    const di = dayIndex_(date);
    if (di < 0 || di >= totalDays) return; // outside the programme window (test entries)
    const w = Math.floor(di / 7);
    markDay_(x, di, todayIdx);
    const kind = String(checkins.get(r, 'What are you logging') || '');
    const back = checkins.get(r, 'Back on');
    if (back) { // away for a stretch: every day up to (not including) the return date counts
      const bi = dayIndex_(back instanceof Date ? Utilities.formatDate(back, tz, 'yyyy-MM-dd') : String(back));
      for (let d = di + 1; d < Math.min(bi, di + 15); d++) markDay_(x, d, todayIdx);
    }
    if (/^I published/i.test(kind)) {
      const url = String(checkins.get(r, 'Post link') || '').trim();
      if (url && !x.urls[url]) {
        x.urls[url] = true;
        const words = toNum_(checkins.get(r, 'Word count'));
        const credit = words >= CONFIG.LONG_PIECE_WORDS ? 2 : 1;
        x.pieces += credit;
        x.weekPieces[w] += credit;
        x.words += Math.min(words, CONFIG.WORD_CAP_PER_PIECE);
        x.posts.push({ date: date, title: String(checkins.get(r, 'Post title') || url), url: url, words: words });
      }
    }
    x.comments += String(checkins.get(r, 'Comment links') || '').split(/\s+/).filter(function (s) { return /^https?:\/\//.test(s); }).length;
  });

  const people = Object.keys(byEmail).map(function (k) { return byEmail[k]; });
  people.forEach(function (x) {
    (CONFIG.FREE_DAYS || []).forEach(function (fd) { markDay_(x, dayIndex_(fd), todayIdx); });
    x.posts.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    x.checkinDays = Object.keys(x.days).length;
    x.checkedInToday = !!x.days[todayStr];
    let s = 0, i = Math.min(x.checkedInToday ? todayIdx : todayIdx - 1, totalDays - 1);
    while (i >= 0 && x.days[dateForIndex_(i)]) { s++; i--; }
    x.streak = s;
    let last7 = 0;
    for (let d = todayIdx; d > todayIdx - 7; d--) { if (d >= 0 && d < totalDays && x.days[dateForIndex_(d)]) last7++; }
    x.last7 = last7;
    let misses = 0;
    if (curWeek >= 0) { for (let d = curWeek * 7; d < Math.min(todayIdx, totalDays); d++) { if (!x.days[dateForIndex_(d)]) misses++; } }
    x.missesThisWeek = misses;
  });
  return { people: people, unmatched: unmatched, todayIdx: todayIdx, curWeek: curWeek };
}

function markDay_(x, di, todayIdx) {
  if (di < 0 || di >= CONFIG.WEEKS * 7 || di > todayIdx) return; // future days are counted once they arrive
  const date = dateForIndex_(di);
  if (!x.days[date]) { x.days[date] = true; x.weekCheckins[Math.floor(di / 7)]++; }
}

// ------------------------------------------------------------------ PODS

/** Writes suggested pods of four to the "Pods (suggested)" tab. Review and edit before you announce them. */
function suggestPods() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const admin = SpreadsheetApp.openById(p.ADMIN_SS_ID);
  const m = buildModel_(admin, admin.getSpreadsheetTimeZone());
  const firstWeek = m.todayIdx <= 7;
  const eligible = m.people.filter(function (x) {
    if (!x.wantsPod) return false;
    if (firstWeek) return x.weekCheckins[0] >= 5;
    return x.last7 >= 3 && x.missesThisWeek < 2;
  }).sort(function (a, b) { return b.target - a.target || tzOffset_(a.tz) - tzOffset_(b.tz); });

  const n = eligible.length, groups = [];
  if (n > 0) {
    const g = Math.max(1, Math.round(n / CONFIG.POD_SIZE));
    let i = 0;
    for (let k = 0; k < g; k++) {
      const size = Math.floor(n / g) + (k < n % g ? 1 : 0);
      groups.push(eligible.slice(i, i + size));
      i += size;
    }
  }
  const rows = [];
  groups.forEach(function (grp, k) {
    grp.forEach(function (x, j) { rows.push(['pod-' + (k + 1), x.name, x.email, x.target, x.tz, grp[(j + 1) % grp.length].name]); });
  });
  writeTable_(admin, 'Pods (suggested)', ['Pod', 'Name', 'Email', 'Target', 'Timezone', 'Buddy (reads their work first)'], rows);
  Logger.log(n + ' eligible people, ' + groups.length + ' pods. See the "Pods (suggested)" tab.');
}

// ------------------------------------------------------------------ SLACK (optional)

function dailySlack() {
  if (!CONFIG.SLACK_WEBHOOK_URL) return;
  const p = PropertiesService.getScriptProperties().getProperties();
  const admin = SpreadsheetApp.openById(p.ADMIN_SS_ID);
  const m = buildModel_(admin, admin.getSpreadsheetTimeZone());
  const total = CONFIG.WEEKS * 7;
  if (m.todayIdx < 0 || m.todayIdx >= total) return;
  const checked = m.people.filter(function (x) { return x.checkedInToday; }).length;
  const checkinUrl = FormApp.openById(p.CHECKIN_FORM_ID).getPublishedUrl();
  postSlack_(':pencil2: *Day ' + (m.todayIdx + 1) + ' of ' + total + '.* ' + checked + ' of ' + m.people.length +
    ' have checked in so far today. Publish, or write a note on how it went. Rest counts if you say so.\n<' + checkinUrl + '|Check in here>');
}

function weeklySlack() {
  if (!CONFIG.SLACK_WEBHOOK_URL) return;
  const p = PropertiesService.getScriptProperties().getProperties();
  const admin = SpreadsheetApp.openById(p.ADMIN_SS_ID);
  const m = buildModel_(admin, admin.getSpreadsheetTimeZone());
  const w = m.curWeek - 1;
  if (w < 0 || w >= CONFIG.WEEKS) return;
  const pieces = m.people.reduce(function (s, x) { return s + x.weekPieces[w]; }, 0);
  const hit = m.people.filter(function (x) { return x.target > 0 && x.weekPieces[w] >= x.target; }).length;
  postSlack_(':calendar: *Week ' + (w + 1) + ' is done.* ' + pieces + ' pieces published, and ' + hit + ' people hit their target.\n' +
    'Pods: post your goals for week ' + (w + 2) + ' today.' + (CONFIG.WEBSITE_URL ? '\n<' + CONFIG.WEBSITE_URL + '|Pretext>' : ''));
}

function testSlack() { postSlack_('Test from ' + CONFIG.PROGRAM_NAME + ': the webhook works.'); }

function postSlack_(text) {
  if (!CONFIG.SLACK_WEBHOOK_URL) { Logger.log('No SLACK_WEBHOOK_URL set. Message would have been:\n' + text); return; }
  UrlFetchApp.fetch(CONFIG.SLACK_WEBHOOK_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ text: text }) });
}

// ------------------------------------------------------------------ HELPERS

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clean_(v, max) { return String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
/** Stops a value like "=IMPORTXML(...)" being run as a formula in the sheet. */
function safeCell_(s) { return /^[=+\-@]/.test(s) ? "'" + s : s; }

function readSheet_(sheet) {
  const values = sheet ? sheet.getDataRange().getValues() : [[]];
  const header = values[0].map(function (h) { return String(h); });
  const rows = values.slice(1).filter(function (r) { return r.some(function (c) { return c !== ''; }); });
  const cache = {};
  function col(prefix) {
    if (cache[prefix] === undefined) {
      cache[prefix] = header.findIndex(function (h) { return h.toLowerCase().indexOf(prefix.toLowerCase()) === 0; });
    }
    return cache[prefix];
  }
  return { rows: rows, get: function (r, prefix) { const i = col(prefix); return i < 0 ? '' : r[i]; } };
}

function writeTable_(ss, name, header, rows) {
  const sh = ensureSheet_(ss, name, header);
  sh.clearContents();
  const all = [header].concat(rows).map(function (r) {
    return r.map(function (c) { return c === null || c === undefined ? '' : String(c); });
  });
  const rng = sh.getRange(1, 1, all.length, header.length);
  rng.setNumberFormat('@');
  rng.setValues(all);
  sh.setFrozenRows(1);
}

function ensureSheet_(ss, name, header) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, header.length).setValues([header]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function removeDefaultSheet_(ss) {
  ss.getSheets().forEach(function (sh) {
    if (ss.getSheets().length > 1 && /^(Sheet|Feuille|Hoja|Tabelle|Foglio)\s?1$/i.test(sh.getName()) && !sh.getFormUrl() && sh.getLastRow() === 0) {
      ss.deleteSheet(sh);
    }
  });
}

function renameResponseSheet_(ss, form, name) {
  for (let attempt = 0; attempt < 10; attempt++) {
    SpreadsheetApp.flush();
    const hit = SpreadsheetApp.openById(ss.getId()).getSheets().filter(function (sh) {
      const u = sh.getFormUrl();
      return u && u.indexOf(form.getId()) > -1;
    })[0];
    if (hit) { hit.setName(name); return; }
    Utilities.sleep(1500);
  }
  throw new Error('Could not find the response sheet for ' + form.getTitle() + '. Rename it to "' + name + '" by hand in the admin sheet.');
}

function dayIndex_(dateStr) {
  const a = Date.UTC.apply(null, ymd_(CONFIG.START_DATE));
  const b = Date.UTC.apply(null, ymd_(dateStr));
  return Math.round((b - a) / 86400000);
}

function dateForIndex_(i) {
  const s = ymd_(CONFIG.START_DATE);
  return Utilities.formatDate(new Date(Date.UTC(s[0], s[1], s[2] + i)), 'UTC', 'yyyy-MM-dd');
}

function ymd_(s) {
  const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? [Number(m[1]), Number(m[2]) - 1, Number(m[3])] : [1970, 0, 1];
}

function toNum_(v) { const n = Number(String(v).replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n; }
function zeros_(n) { const a = []; for (let i = 0; i < n; i++) a.push(0); return a; }
function tzOffset_(s) {
  const m = String(s).match(/UTC([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 99;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0));
}
