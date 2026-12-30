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
  SLACK_INVITE_URL: 'https://join.slack.com/t/pretext-workspace/shared_invite/zt-4lgevf7p0-KpVurfXOGiPwXqtvrGmSUg',            // Optional. Included in the welcome email.
  SEND_WELCOME_EMAIL: true,        // Emails each signer the check-in link straight away.
  SLACK_WEBHOOK_URL: '',           // Optional. Slack incoming-webhook URL for reminders.
  REMINDER_HOUR: 20,               // Daily Slack reminder hour, in the script's timezone.
  FREE_DAYS: [],                   // Days counted as off for everyone. Left empty: everyone books their own rest days.
  SKIP_EMAILS: ['jhhjhh@gsad.com'],                 // Test sign-ups that should never get program emails.
};

const SIGNUP_HEADERS = ['Timestamp', 'Name', 'Email', 'Blog URL', 'Timezone', 'Floor', 'Target', 'Stretch', 'Pod', 'Public listing', 'Token', 'Link sent'];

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
/** GET ?checkin=TOKEN returns the person's pre-filled check-in form link (used by pretextwriting.com/checkin). */
function doGet(e) {
  const q = (e && e.parameter) || {};
  if (q.me !== undefined) return json_(personPayload_(String(q.me || '').trim()));
  if (q.match !== undefined) return json_(matchPayload_(String(q.match || '').trim()));
  if (q.checkin !== undefined) {
    const token = String(q.checkin || '').trim();
    const email = token ? emailForToken_(token) : '';
    return json_({ ok: true, personal: !!email, url: email ? prefilledUrl_(email) : checkinFormUrl_() });
  }
  return json_({ ok: true, program: CONFIG.PROGRAM_NAME });
}

/** Receives the pact from pact.html (form-encoded POST). */
function doPost(e) {
  const p = (e && e.parameter) || {};
  if (p.website) return json_({ ok: true });                 // honeypot: bots fill the hidden field
  if (p.action === 'save') return json_(saveDay_(p));
  if (p.action === 'listing') return json_(setListing_(p));
  if (p.action === 'blog') return json_(setBlog_(p));
  if (p.action === 'match') return json_(saveMatch_(p));
  if (p.action === 'refresh') return json_(emailForToken_(String(p.id || '').trim()) ? refresh_() : { ok: false, error: 'link' });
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
    const cols = signupCols_(sh);
    d.token = tokenForEmail_(sh, cols, d.email) || newToken_();
    const row = [new Date(), d.name, d.email, d.blog, d.timezone, d.floor, d.target, d.stretch, d.pod, d.public]
      .map(function (v) { return typeof v === 'string' ? safeCell_(v) : v; });
    while (row.length < sh.getLastColumn()) row.push('');
    row[cols.token] = d.token;
    if (props.LINKS_SENT === 'yes') row[cols.sent] = 'in welcome email';
    sh.appendRow(row);
  } finally {
    lock.releaseLock();
  }

  try { welcome_(d); } catch (e2) { console.warn('Welcome email failed', e2); }
  try { refresh_(); } catch (e3) { console.warn('Rebuild failed', e3); }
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
  const checkinUrl = p.LINKS_SENT === 'yes' ? personalLink_(d.token) : '';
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
    pod ? '<b>In week one:</b> check in on at least five of the first seven days and you\'ll be matched with a writing partner from week two.'
        : "<b>In week one:</b> you chose to go solo, which is completely fine. If you change your mind, reply to this email and we'll find you a partner.",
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
    para('One check-in every day, by midnight your time with twelve hours\' grace. Rest days are one tap, and you can log them ahead of time (a holiday, a trip away), so you won\'t need to check in on those days.') +
    (checkinUrl ? para('Your personal check-in link (bookmark it): <a href="' + esc(checkinUrl) + '" style="color:' + PLUM + '">' + esc(checkinUrl.replace(/^https?:\/\//, '')) + '</a>')
      : para('I\'ll email you the check-in link just before we start.')) +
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
    'Checking in', 'One check-in every day, by midnight your time with twelve hours\' grace. Rest days are one tap, and you can log them ahead of time (a holiday, a trip away), so you won\'t need to check in on those days.',
    checkinUrl ? 'Your personal check-in link (bookmark it): ' + checkinUrl : 'I\'ll email you the check-in link just before we start.', '',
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


// ------------------------------------------------------------------ CHECK-IN FORM v2 (19 Dec)

const DAY_PUB_Q = 'Which day is this piece for?';
const DAY_PROG_Q = 'Which day are you logging?';
const DAY_REST_Q = 'Which day is your rest day?';
const FIRST_OFF_Q = 'First day off';
const LONG_Q = '2,000+ words?';
const PLAN_AHEAD = 'A later day (planning ahead)';
const LINKS_Q = 'Links to anything you published';
const LONG_COUNT_Q = 'How many of these are 2,000+ words?';
const WRITING_CHOICE = 'Writing day';
const CHECKIN_DESCRIPTION_V3 = 'Once a day, by midnight your time (with twelve hours\' grace).\n\n' +
  'This isn\'t a test of how much you wrote. On a writing day, say in a line what you did, and paste links if you published anything. Taking the day off? Log a rest day. Both count.';

/** One-off: merges "published" and "progress" into a single writing-day section. Safe to run twice. */
function upgradeCheckinFormV3() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const f = FormApp.openById(p.CHECKIN_FORM_ID);
  f.setDescription(CHECKIN_DESCRIPTION_V3);
  const find = function (title) { return f.getItems().filter(function (i) { return i.getTitle() === title; })[0]; };
  const indexOf = function (item) { return f.getItems().map(function (i) { return i.getId(); }).indexOf(item.getId()); };
  const move = function (item, to) { const from = indexOf(item); if (from !== to) f.moveItem(from, from < to ? to - 1 : to); };

  const kind = find('What are you logging?') || find('What kind of day was it?');
  const mc = kind.asMultipleChoiceItem();
  const pageWrite = (find('Progress') || find('Writing day')).asPageBreakItem();
  const pageRest = find('Rest day').asPageBreakItem();

  // Point the choices at the two remaining sections before removing the published section
  mc.setTitle('What kind of day was it?').setChoices([
    mc.createChoice(WRITING_CHOICE, pageWrite),
    mc.createChoice(REST_CHOICE, pageRest),
  ]);
  pageWrite.setGoToPage(FormApp.PageNavigationType.CONTINUE);
  pageRest.setGoToPage(FormApp.PageNavigationType.SUBMIT); // writing section ends the form

  ['You published a piece', DAY_PUB_Q, 'Post link', LONG_Q].forEach(function (t) { const it = find(t); if (it) f.deleteItem(it); });

  pageWrite.setTitle('Writing day').setHelpText('');
  const note = find('What did you do?');
  note.asParagraphTextItem().setHelpText('One line is plenty, e.g. "Drafted the intro", "Read two papers for my next post", or "Published my piece on evals and started the next one".');
  let links = find(LINKS_Q);
  if (!links) { f.addParagraphTextItem().setTitle(LINKS_Q); links = find(LINKS_Q); }
  links.asParagraphTextItem().setRequired(false)
    .setHelpText('Optional. One link per line. A piece counts if it\'s 500+ words and written by you.');
  move(links, indexOf(note) + 1);
  let long = find(LONG_COUNT_Q);
  if (!long) { f.addMultipleChoiceItem().setTitle(LONG_COUNT_Q); long = find(LONG_COUNT_Q); }
  long.asMultipleChoiceItem().setChoiceValues(['1', '2', '3']).setRequired(false)
    .setHelpText('Only if you pasted links. Each long piece counts as two posts.');
  move(long, indexOf(links) + 1);
  CacheService.getScriptCache().remove('prefill_base');
  Logger.log('Check-in form updated: ' + f.getPublishedUrl());
}
const CHECKIN_DESCRIPTION_V2 = 'Once a day, by midnight your time (with twelve hours\' grace).\n\n' +
  'This isn\'t a test of how much you wrote. Published something? Paste the link. Did something real (drafting, editing, reading for a piece)? Say what in a line. Didn\'t? Log a rest day. All three count.';

/** One-off: restructures the live check-in form. Safe to run twice. */
function upgradeCheckinFormV2() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const f = FormApp.openById(p.CHECKIN_FORM_ID);
  f.setDescription(CHECKIN_DESCRIPTION_V2)
    .setConfirmationMessage('Logged. See you tomorrow.')
    .setAllowResponseEdits(false);
  const find = function (title) { return f.getItems().filter(function (i) { return i.getTitle() === title; })[0]; };
  const indexOf = function (item) { return f.getItems().map(function (i) { return i.getId(); }).indexOf(item.getId()); };
  const move = function (item, to) { const from = indexOf(item); if (from !== to) f.moveItem(from, from < to ? to - 1 : to); };
  const del = function (title) { const it = find(title); if (it) f.deleteItem(it); };
  const today = function (item, extra) {
    const mc = item.asMultipleChoiceItem();
    mc.setChoiceValues(['Today', 'Yesterday'].concat(extra || [])).setRequired(true);
    return mc;
  };

  // Re-point navigation first, so nothing still jumps to the comments page we're removing
  const kind0 = find('What are you logging?').asMultipleChoiceItem();
  const pub0 = find('You published a piece').asPageBreakItem();
  const prog0 = find('Progress note') || find('Progress');
  const rest0 = find('Rest day').asPageBreakItem();
  kind0.setChoices([
    kind0.createChoice('I published a piece', pub0),
    kind0.createChoice('I made progress', prog0.asPageBreakItem()),
    kind0.createChoice(REST_CHOICE, rest0),
  ]);
  prog0.asPageBreakItem().setGoToPage(FormApp.PageNavigationType.SUBMIT);
  rest0.setGoToPage(FormApp.PageNavigationType.SUBMIT);

  // Drop what we no longer ask
  ['Check-in date', 'Post title', 'Word count', 'Comment links', 'Comments (optional)'].forEach(del);

  // Page 1
  const email = find('Email');
  email.asTextItem().setHelpText('Already filled in if you used your personal link.');
  const kind = find('What are you logging?').asMultipleChoiceItem();
  kind.setHelpText('');

  // Published section: day, link, long piece
  const pagePub = find('You published a piece').asPageBreakItem();
  pagePub.setTitle('You published a piece').setHelpText('');
  let dayPub = find(DAY_PUB_Q);
  if (!dayPub) { f.addMultipleChoiceItem().setTitle(DAY_PUB_Q); dayPub = find(DAY_PUB_Q); }
  move(dayPub, indexOf(pagePub) + 1);
  today(dayPub);
  const link = find('Post link').asTextItem();
  link.setTitle('Post link').setHelpText('500+ words, written by you. Published two pieces? Submit this form once for each.');
  move(link, indexOf(dayPub) + 1);
  let long = find(LONG_Q);
  if (!long) { f.addCheckboxItem().setTitle(LONG_Q); long = find(LONG_Q); }
  move(long, indexOf(link) + 1);
  long.asCheckboxItem().setChoiceValues(['Yes, 2,000 words or more (counts as two posts)']).setRequired(false);

  // Progress section
  const pageProg = (find('Progress note') || find('Progress')).asPageBreakItem();
  pageProg.setTitle('Progress').setHelpText('');
  let dayProg = find(DAY_PROG_Q);
  if (!dayProg) { f.addMultipleChoiceItem().setTitle(DAY_PROG_Q); dayProg = find(DAY_PROG_Q); }
  move(dayProg, indexOf(pageProg) + 1);
  today(dayProg);
  const note = find('Progress update') || find('What did you do?');
  note.asParagraphTextItem().setTitle('What did you do?').setHelpText('One line is plenty, e.g. "Drafted the intro" or "Read two papers for my next post".');
  move(note, indexOf(dayProg) + 1);

  // Rest section
  const pageRest = find('Rest day').asPageBreakItem();
  pageRest.setHelpText('Enjoy it.');
  let dayRest = find(DAY_REST_Q);
  if (!dayRest) { f.addMultipleChoiceItem().setTitle(DAY_REST_Q); dayRest = find(DAY_REST_Q); }
  move(dayRest, indexOf(pageRest) + 1);
  today(dayRest, [PLAN_AHEAD]);
  let first = find(FIRST_OFF_Q);
  if (!first) { f.addDateItem().setTitle(FIRST_OFF_Q); first = find(FIRST_OFF_Q); }
  move(first, indexOf(dayRest) + 1);
  first.asDateItem().setHelpText('Only if you\'re planning ahead.').setRequired(false);
  const back = find('Back on');
  back.asDateItem().setHelpText('Optional. Away for more than a day? Put the day you\'re back and every day until then is covered.');
  move(back, indexOf(first) + 1);

  // Branching: each section goes straight to submit
  kind.setChoices([
    kind.createChoice('I published a piece', pagePub),
    kind.createChoice('I made progress', pageProg),
    kind.createChoice(REST_CHOICE, pageRest),
  ]);
  pageProg.setGoToPage(FormApp.PageNavigationType.SUBMIT); // after the published section
  pageRest.setGoToPage(FormApp.PageNavigationType.SUBMIT); // after the progress section
  CacheService.getScriptCache().remove('prefill_base');
  Logger.log('Check-in form updated: ' + f.getPublishedUrl());
}

/** The local date a check-in row is for. Old rows used a date picker; new ones say Today, Yesterday or plan ahead. */
function checkinDate_(sheet, r, personTz, scriptTz) {
  const asDate = function (v) { return v instanceof Date ? Utilities.formatDate(v, scriptTz, 'yyyy-MM-dd') : String(v || ''); };
  const old = sheet.get(r, 'Check-in date');
  if (old) return asDate(old);
  const choice = String(sheet.get(r, DAY_PUB_Q) || sheet.get(r, DAY_PROG_Q) || sheet.get(r, DAY_REST_Q) || 'Today');
  if (choice === PLAN_AHEAD) {
    const first = sheet.get(r, FIRST_OFF_Q);
    if (first) return asDate(first);
  }
  const ts = sheet.get(r, 'Timestamp');
  const when = ts instanceof Date ? ts : new Date(ts);
  let local = Utilities.formatDate(when, scriptTz, 'yyyy-MM-dd');
  const zone = ianaZone_(personTz);
  if (zone) { try { local = Utilities.formatDate(when, zone, 'yyyy-MM-dd'); } catch (e) { /* unknown zone: keep script time */ } }
  if (/^Yesterday/i.test(choice)) {
    const m = ymd_(local);
    local = Utilities.formatDate(new Date(Date.UTC(m[0], m[1], m[2] - 1)), 'UTC', 'yyyy-MM-dd');
  }
  return local;
}

/** Sign-ups store e.g. "UTC+0 Europe/London". */
function ianaZone_(s) { const m = String(s || '').match(/([A-Za-z_]+\/[A-Za-z_\/+\-]+)/); return m ? m[1] : ''; }


// ------------------------------------------------------------------ CALENDAR PAGE (pretextwriting.com/me)

const LOG_HEADERS = ['Updated', 'Email', 'Date', 'Status', 'Note', 'Links', 'Long'];

function logSheet_(admin) {
  let sh = admin.getSheetByName('Log');
  if (!sh) {
    sh = admin.insertSheet('Log');
    sh.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]);
    sh.setFrozenRows(1);
    sh.getRange('C:C').setNumberFormat('@');
  }
  return sh;
}

function urlsIn_(text) { return (String(text || '').match(/https?:\/\/[^\s<>"]+/g) || []).map(function (u) { return u.replace(/[).,;]+$/, ''); }); }

/** All calendar-page entries: [{email, date, status, note, links, long}] */
function readLog_(admin) {
  const sh = admin.getSheetByName('Log');
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = admin.getSpreadsheetTimeZone();
  return sh.getRange(2, 1, sh.getLastRow() - 1, LOG_HEADERS.length).getValues().map(function (r, i) {
    return {
      row: i + 2,
      email: String(r[1]).trim().toLowerCase(),
      date: r[2] instanceof Date ? Utilities.formatDate(r[2], tz, 'yyyy-MM-dd') : String(r[2]).replace(/^'/, ''),
      status: String(r[3]), note: String(r[4]).replace(/^'/, ''), links: urlsIn_(r[5]), long: toNum_(r[6]),
    };
  }).filter(function (e) { return e.email && /^\d{4}-\d{2}-\d{2}$/.test(e.date); });
}

function signupFor_(admin, email) {
  const sh = admin.getSheetByName('Signups');
  const cols = signupCols_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const tzCol = header.indexOf('Timezone'), blogCol = header.indexOf('Blog URL');
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (String(r[cols.email]).trim().toLowerCase() === email) {
      return { name: String(r[cols.name]).replace(/^'/, '').trim(), floor: toNum_(r[cols.floor]), target: toNum_(r[cols.target]),
        stretch: toNum_(r[cols.stretch]), tz: tzCol > -1 ? String(r[tzCol]) : '', isPublic: cols.pub > -1 && /^yes/i.test(String(r[cols.pub])),
        blog: blogCol > -1 ? String(r[blogCol]).replace(/^'/, '').trim() : '' };
    }
  }
  return null;
}

/** One person's days, from the Google Form and the calendar page (the page wins on the same date). */
function personDays_(admin, email, personTz) {
  const tz = admin.getSpreadsheetTimeZone();
  const days = {};
  const sh = admin.getSheetByName('Checkins');
  if (sh) {
    const c = readSheet_(sh);
    c.rows.forEach(function (r) {
      if (String(c.get(r, 'Email') || '').trim().toLowerCase() !== email) return;
      const date = checkinDate_(c, r, personTz, tz);
      const kind = String(c.get(r, 'What kind of day') || c.get(r, 'What are you logging') || '');
      if (/^Rest/i.test(kind)) {
        days[date] = { s: 'rest', src: 'form' };
        const back = c.get(r, 'Back on');
        if (back) {
          const b = back instanceof Date ? Utilities.formatDate(back, tz, 'yyyy-MM-dd') : String(back);
          const d0 = ymd_(date);
          for (let k = 1; k < 15; k++) {
            const d = Utilities.formatDate(new Date(Date.UTC(d0[0], d0[1], d0[2] + k)), 'UTC', 'yyyy-MM-dd');
            if (d >= b) break;
            days[d] = { s: 'rest', src: 'form' };
          }
        }
      } else {
        const prev = days[date] && days[date].s === 'writing' ? days[date] : null;
        const links = urlsIn_(String(c.get(r, 'Post link') || '') + '\n' + String(c.get(r, LINKS_Q) || ''));
        const note = String(c.get(r, 'What did you do') || c.get(r, 'Progress update') || '').replace(/^'/, '');
        days[date] = { s: 'writing', src: 'form', note: prev ? prev.note + '\n' + note : note,
          links: (prev ? prev.links : []).concat(links), long: (prev ? prev.long : 0) + toNum_(c.get(r, LONG_COUNT_Q)) };
      }
    });
  }
  readLog_(admin).forEach(function (e) {
    if (e.email !== email) return;
    if (e.status === 'writing') days[e.date] = { s: 'writing', note: e.note, links: e.links, long: e.long };
    else if (e.status === 'rest') days[e.date] = { s: 'rest' };
    else if (e.status === 'on') days[e.date] = { s: 'on' };
  });
  return days;
}

function personPayload_(token) {
  const email = token ? emailForToken_(token) : '';
  if (!email) return { ok: false, error: 'link' };
  const p = PropertiesService.getScriptProperties().getProperties();
  const admin = SpreadsheetApp.openById(p.ADMIN_SS_ID);
  const me = signupFor_(admin, email);
  if (!me) return { ok: false, error: 'link' };
  return {
    ok: true, name: me.name, floor: me.floor, target: me.target, stretch: me.stretch,
    start: CONFIG.START_DATE, weeks: CONFIG.WEEKS, freeDays: CONFIG.FREE_DAYS || [],
    isPublic: me.isPublic, blog: me.blog,
    days: personDays_(admin, email, me.tz),
  };
}

/** Switch someone's homepage listing between public and private, from their calendar page.
 *  Changes the latest sign-up row for their email; the homepage picks it up at the next rebuild (every 15 minutes). */
/** Adds, changes or removes (blank) the blog link someone's name points to on the homepage. */
function setBlog_(p) {
  const email = emailForToken_(String(p.id || '').trim());
  if (!email) return { ok: false, error: 'link' };
  const blog = clean_(p.blog, 300);
  if (blog && !/^https?:\/\/[^\s.]+\.[^\s]{2,}$/i.test(blog)) return { ok: false, error: 'blog' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')).getSheetByName('Signups');
    const cols = signupCols_(sh);
    const at = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).indexOf('Blog URL');
    if (at < 0) return { ok: false, error: 'bad' };
    const emails = sh.getRange(2, cols.email + 1, sh.getLastRow() - 1, 1).getValues();
    for (let i = emails.length - 1; i >= 0; i--) {
      if (String(emails[i][0]).trim().toLowerCase() === email) {
        sh.getRange(i + 2, at + 1).setValue(blog);
        return { ok: true, blog: blog };
      }
    }
    return { ok: false, error: 'link' };
  } finally { lock.releaseLock(); }
}

function setListing_(p) {
  const email = emailForToken_(String(p.id || '').trim());
  if (!email) return { ok: false, error: 'link' };
  const want = String(p.public || '') === 'yes' ? 'Yes' : 'No';
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties().getProperties();
    const sh = SpreadsheetApp.openById(props.ADMIN_SS_ID).getSheetByName('Signups');
    const cols = signupCols_(sh);
    if (cols.pub < 0) return { ok: false, error: 'bad' };
    const emails = sh.getRange(2, cols.email + 1, sh.getLastRow() - 1, 1).getValues();
    for (let i = emails.length - 1; i >= 0; i--) {
      if (String(emails[i][0]).trim().toLowerCase() === email) {
        sh.getRange(i + 2, cols.pub + 1).setValue(want);
        return { ok: true, isPublic: want === 'Yes' };
      }
    }
    return { ok: false, error: 'link' };
  } finally { lock.releaseLock(); }
}

/** Save one day from the calendar page. status: writing | rest | clear. */
function saveDay_(p) {
  const token = String(p.id || '').trim();
  const email = emailForToken_(token);
  if (!email) return { ok: false, error: 'link' };
  const date = String(p.date || '');
  const status = String(p.status || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ['writing', 'rest', 'on', 'clear'].indexOf(status) < 0) return { ok: false, error: 'bad' };
  if (status === 'on' && (CONFIG.FREE_DAYS || []).indexOf(date) < 0) return { ok: false, error: 'bad' };
  // Server-side guard (the page enforces the friendly rules): check-ins only near today; rest days only from yesterday on.
  const todayUtc = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  const diff = Math.round((Date.UTC.apply(null, ymd_(date)) - Date.UTC.apply(null, ymd_(todayUtc))) / 86400000);
  if (status === 'writing' && (diff < -2 || diff > 1)) return { ok: false, error: 'locked' };
  if (status !== 'writing' && diff < -2) return { ok: false, error: 'locked' };
  if (dayIndex_(date) >= CONFIG.WEEKS * 7) return { ok: false, error: 'bad' };
  const note = clean_(p.note, 1000);
  if (status === 'writing' && !note) return { ok: false, error: 'note' };
  const links = urlsIn_(String(p.links || '').slice(0, 3000)).slice(0, 10);
  const long = Math.max(0, Math.min(links.length, Math.floor(toNum_(p.long))));

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties().getProperties();
    const admin = SpreadsheetApp.openById(props.ADMIN_SS_ID);
    const sh = logSheet_(admin);
    const hit = readLog_(admin).filter(function (e) { return e.email === email && e.date === date; })[0];
    const row = [new Date(), email, date, status, safeCell_(note), safeCell_(links.join('\n')), long];
    if (status === 'clear') { if (hit) sh.deleteRow(hit.row); }
    else if (hit) sh.getRange(hit.row, 1, 1, row.length).setValues([row]);
    else { sh.appendRow(row); }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, date: date, day: status === 'writing' ? { s: 'writing', note: note, links: links, long: long } : status === 'clear' ? null : { s: status } };
}

// ------------------------------------------------------------------ PERSONAL LINKS

function newToken_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 16); }
function personalLink_(token) { return (CONFIG.WEBSITE_URL || 'https://www.pretextwriting.com') + '/me?id=' + token; }
function checkinFormUrl_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  return FormApp.openById(p.CHECKIN_FORM_ID).getPublishedUrl();
}

/** Column positions in Signups (0-based), adding Token and Link sent if missing. */
function signupCols_(sh) {
  let header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  ['Token', 'Link sent'].forEach(function (h) {
    if (header.indexOf(h) < 0) { sh.getRange(1, header.length + 1).setValue(h); header.push(h); }
  });
  const at = function (h) { return header.indexOf(h); };
  return { email: at('Email'), name: at('Name'), token: at('Token'), sent: at('Link sent'), floor: at('Floor'),
    target: at('Target'), stretch: at('Stretch'), pod: at('Pod'), pub: at('Public listing') };
}

function tokenForEmail_(sh, cols, email) {
  if (sh.getLastRow() < 2) return '';
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][cols.email]).trim().toLowerCase() === email && rows[i][cols.token]) return String(rows[i][cols.token]);
  }
  return '';
}

/** Gives every sign-up a token (one per email). Safe to run again. */
function ensureTokens() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const sh = SpreadsheetApp.openById(p.ADMIN_SS_ID).getSheetByName('Signups');
  const cols = signupCols_(sh);
  const rng = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn());
  const rows = rng.getValues();
  const byEmail = {};
  rows.forEach(function (r) { const e = String(r[cols.email]).trim().toLowerCase(); if (r[cols.token]) byEmail[e] = r[cols.token]; });
  let made = 0;
  const col = rows.map(function (r) {
    const e = String(r[cols.email]).trim().toLowerCase();
    if (!e) return [r[cols.token]];
    if (!byEmail[e]) { byEmail[e] = newToken_(); made++; }
    return [byEmail[e]];
  });
  sh.getRange(2, cols.token + 1, col.length, 1).setValues(col);
  Logger.log('Tokens ready. New ones made: ' + made);
}

function emailForToken_(token) {
  if (!/^[a-f0-9]{16}$/.test(token)) return '';
  const cache = CacheService.getScriptCache();
  const hit = cache.get('tok_' + token);
  if (hit) return hit;
  const p = PropertiesService.getScriptProperties().getProperties();
  const sh = SpreadsheetApp.openById(p.ADMIN_SS_ID).getSheetByName('Signups');
  const cols = signupCols_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][cols.token]) === token) {
      const email = String(rows[i][cols.email]).trim().toLowerCase();
      cache.put('tok_' + token, email, 21600);
      return email;
    }
  }
  return '';
}

/** The form link with the email question filled in. */
function prefilledUrl_(email) {
  const cache = CacheService.getScriptCache();
  let base = cache.get('prefill_base');
  const MARK = 'pretext.placeholder@example.com';
  if (!base) {
    const p = PropertiesService.getScriptProperties().getProperties();
    const f = FormApp.openById(p.CHECKIN_FORM_ID);
    const item = f.getItems().filter(function (i) { return i.getTitle() === 'Email'; })[0].asTextItem();
    base = f.createResponse().withItemResponse(item.createResponse(MARK)).toPrefilledUrl();
    cache.put('prefill_base', base, 21600);
  }
  return base.replace(encodeURIComponent(MARK), encodeURIComponent(email)).replace(MARK, encodeURIComponent(email));
}

// ------------------------------------------------------------------ CHECK-IN LINK EMAIL

/** Sends the check-in link email to ORGANISER_EMAIL only. Run this first and read it. */
/** How many people are taking part: one per email address, test sign-ups left out. */
function communitySize_(rows, cols) {
  const skip = (CONFIG.SKIP_EMAILS || []).map(function (e) { return e.toLowerCase(); });
  const seen = {};
  rows.forEach(function (r) { const e = String(r[cols.email]).trim().toLowerCase(); if (e && skip.indexOf(e) < 0) seen[e] = 1; });
  return Object.keys(seen).length;
}

/** Read-only launch check. Sends nothing and changes nothing: reports what the big send would do. */
function statusCheck() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const sh = SpreadsheetApp.openById(p.ADMIN_SS_ID).getSheetByName('Signups');
  const cols = signupCols_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const skip = (CONFIG.SKIP_EMAILS || []).map(function (e) { return e.toLowerCase(); });
  const latest = {}, tokenOwner = {}, problems = [];
  rows.forEach(function (r, i) { const e = String(r[cols.email]).trim().toLowerCase(); if (e) latest[e] = i; });
  let sent = 0, toSend = 0, missing = 0, bad = 0, dupes = 0, noName = 0, renderErr = 0, badEmail = 0;
  Object.keys(latest).forEach(function (email) {
    const r = rows[latest[email]];
    if (skip.indexOf(email) > -1) return;
    if (r[cols.sent]) { sent++; return; }
    toSend++;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { badEmail++; problems.push('bad email: row ' + (latest[email] + 2)); }
    const t = String(r[cols.token] || '');
    if (!t) { missing++; return; }
    if (!/^[a-f0-9]{16}$/.test(t)) { bad++; problems.push('malformed token on row ' + (latest[email] + 2)); }
    if (tokenOwner[t] && tokenOwner[t] !== email) { dupes++; problems.push('token shared by two emails, row ' + (latest[email] + 2)); }
    tokenOwner[t] = email;
    if (!String(r[cols.name]).replace(/^'/, '').trim()) { noName++; problems.push('no name on row ' + (latest[email] + 2)); }
    try {
      const m = checkinLinkEmail_({ name: String(r[cols.name]).replace(/^'/, ''), floor: r[cols.floor], target: r[cols.target], stretch: r[cols.stretch], pod: r[cols.pod] }, personalLink_(t), 1);
      if (m.html.indexOf('/me?id=' + t) < 0) throw new Error('link missing');
    } catch (e) { renderErr++; problems.push('email would fail for row ' + (latest[email] + 2) + ': ' + e.message); }
  });
  // every token must lead back to exactly its owner
  let lookupFail = 0;
  Object.keys(tokenOwner).slice(0, 25).forEach(function (t) { if (emailForToken_(t) !== tokenOwner[t]) lookupFail++; });   // spot check; tokens are unique, so the rest follow
  const triggers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  const out = [
    'Unique emails: ' + Object.keys(latest).length + ' (skipped as test: ' + skip.length + ')',
    'Would send now: ' + toSend + ' | already sent: ' + sent,
    'Missing tokens: ' + missing + ' (sendCheckinLinks makes these first) | malformed: ' + bad + ' | shared: ' + dupes + ' | token lookups that fail (25 checked): ' + lookupFail,
    'Rows with no name: ' + noName + ' | bad emails: ' + badEmail + ' | emails that fail to build: ' + renderErr,
    'Email quota left today: ' + MailApp.getRemainingDailyQuota(),
    'LINKS_SENT flag: ' + (p.LINKS_SENT || 'not set'),
    'Slack link: ' + (CONFIG.SLACK_INVITE_URL ? 'set' : 'MISSING') + ' | website: ' + CONFIG.WEBSITE_URL + ' | free days: ' + JSON.stringify(CONFIG.FREE_DAYS),
    'Triggers: ' + triggers.join(', '),
  ];
  if (problems.length) out.push('Problems: ' + problems.slice(0, 20).join('; '));
  Logger.log(out.join('\n'));
}

/** One-off: the live check-in form's rest page used to say Christmas and New Year were covered for everyone. */
function fixRestHelpText() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const form = FormApp.openById(p.CHECKIN_FORM_ID);
  let n = 0;
  form.getItems().forEach(function (it) {
    if (/Christmas/.test(it.getHelpText())) { it.setHelpText(it.getHelpText().replace(/\s*Christmas Day and New Year.s Day are already covered for everyone\./, '').trim()); n++; }
  });
  Logger.log('Updated ' + n + ' item(s).');
}

function sendTestCheckinLink() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const sh = SpreadsheetApp.openById(p.ADMIN_SS_ID).getSheetByName('Signups');
  const cols = signupCols_(sh);
  const token = tokenForEmail_(sh, cols, CONFIG.ORGANISER_EMAIL.toLowerCase()) || 'test';
  const all = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const mail = checkinLinkEmail_({ name: 'Max Blackbourn', floor: 1, target: 3, stretch: 5, pod: 'Yes' }, personalLink_(token), communitySize_(all, cols));
  MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: '[Test] ' + mail.subject, body: mail.text, htmlBody: mail.html, name: CONFIG.PROGRAM_NAME });
  Logger.log('Test sent to ' + CONFIG.ORGANISER_EMAIL + '. Link used: ' + personalLink_(token));
}

/** Emails every signer their personal check-in link. Skips anyone already sent, so it's safe to re-run if it stops partway. */
function sendCheckinLinks() {
  // Only one send at a time. This uses its own marker, not the shared lock, so check-ins,
  // rest days, listing changes and sign-ups are never blocked while a long send runs.
  const props = PropertiesService.getScriptProperties();
  const running = Number(props.getProperty('SENDING') || 0);
  if (running && Date.now() - running < 7 * 60 * 1000) { Logger.log('Another send is already running.'); return; }
  props.setProperty('SENDING', String(Date.now()));
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendCheckinLinks') ScriptApp.deleteTrigger(t); });
    const t0 = Date.now();
    const lock = LockService.getScriptLock();   // held only for the moment tokens are written
    lock.waitLock(20000);
    try { ensureTokens(); } finally { lock.releaseLock(); }
    const p = PropertiesService.getScriptProperties().getProperties();
    const sh = SpreadsheetApp.openById(p.ADMIN_SS_ID).getSheetByName('Signups');
    const cols = signupCols_(sh);
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
    const skip = (CONFIG.SKIP_EMAILS || []).map(function (e) { return e.toLowerCase(); });
    const latest = {}; // email -> last row index (a re-signed pact replaces the earlier one)
    rows.forEach(function (r, i) { const e = String(r[cols.email]).trim().toLowerCase(); if (e) latest[e] = i; });
    const done = {};
    rows.forEach(function (r) { if (r[cols.sent]) done[String(r[cols.email]).trim().toLowerCase()] = true; });
    const count = communitySize_(rows, cols);
    let sent = 0, stopped = '';
    Object.keys(latest).forEach(function (email) {
      if (stopped || done[email] || skip.indexOf(email) > -1) return;
      if (MailApp.getRemainingDailyQuota() < 10) { stopped = 'quota'; return; }
      if (Date.now() - t0 > 4.5 * 60 * 1000) { stopped = 'time'; return; }   // stay well inside Google's 6-minute limit
      const r = rows[latest[email]];
      if (!r[cols.token]) return;
      const d = { name: String(r[cols.name]).replace(/^'/, ''), floor: r[cols.floor], target: r[cols.target], stretch: r[cols.stretch], pod: r[cols.pod] };
      const mail = checkinLinkEmail_(d, personalLink_(r[cols.token]), count);
      MailApp.sendEmail({ to: email, subject: mail.subject, body: mail.text, htmlBody: mail.html,
        name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined });
      sh.getRange(latest[email] + 2, cols.sent + 1).setValue(Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd HH:mm') + ' UTC');
      SpreadsheetApp.flush();
      sent++;
    });
    if (stopped === 'time') {
      ScriptApp.newTrigger('sendCheckinLinks').timeBased().after(60 * 1000).create();   // carry on in a minute; already-sent people are skipped
      Logger.log('Sent ' + sent + ' emails this run. Continuing automatically in about a minute.');
    } else if (stopped === 'quota') {
      Logger.log('Sent ' + sent + ' emails. Stopped: daily email quota nearly used up. Run again tomorrow to finish.');
    } else {
      PropertiesService.getScriptProperties().setProperty('LINKS_SENT', 'yes');
      Logger.log('Sent ' + sent + ' emails. Everyone has their link. New signers will now get it in their welcome email.');
    }
  } finally { props.deleteProperty('SENDING'); }
}

/** Schedule the launch send for 3pm London time on 20 December (London is on UTC in December). */
function scheduleLaunchSend() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendCheckinLinks') ScriptApp.deleteTrigger(t); });
  const at = new Date('2026-12-20T15:00:00Z');
  if (at <= new Date()) throw new Error('3pm has already passed.');
  ScriptApp.newTrigger('sendCheckinLinks').timeBased().at(at).create();
  Logger.log('Send scheduled for ' + at.toISOString() + ' (3pm London). Triggers now: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '));
}

/** Cancel a scheduled launch send. */
function cancelLaunchSend() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendCheckinLinks') { ScriptApp.deleteTrigger(t); n++; } });
  Logger.log('Cancelled ' + n + ' scheduled send(s).');
}

function checkinLinkEmail_(d, link, count) {
  const site = CONFIG.WEBSITE_URL || 'https://www.pretextwriting.com';
  const slack = CONFIG.SLACK_INVITE_URL || '';
  const esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const firstRaw = String(d.name).trim().split(/\s+/)[0];
  const first = esc(firstRaw);
  const posts = function (n) { return n + (Number(n) === 1 ? ' post' : ' posts'); };
  const pod = /^yes/i.test(d.pod || '');
  const INK = '#141217', MUTE = '#6b6472', PLUM = '#5a1f6e';
  const INK2 = '#4a4550', LINE = '#e9e5ea', VIOLET = '#7d44c9';
  const serif = "Instrument,'Instrument Serif',Georgia,'Times New Roman',serif", sans = "Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const h = function (t) { return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:40px 0 14px"><tr><td width="44" height="3" bgcolor="#a12d79" style="width:44px;height:3px;line-height:3px;font-size:0;border-radius:3px;background:#a12d79;background-image:linear-gradient(90deg,#3a1d8f,#a12d79 55%,#ff6b4a)">&nbsp;</td></tr></table>' +
    '<p style="margin:0 0 12px;font-style:italic;font-weight:400;font-size:28px;line-height:1.15;font-family:' + serif + ';color:' + INK + '">' + t + '</p>'; };
  const para = function (t) { return '<p style="margin:0 0 14px;font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK2 + '">' + t + '</p>'; };
  const li = function (t) { return '<tr><td width="22" valign="top" style="width:22px;padding:9px 0 0"><div style="width:7px;height:7px;border-radius:50%;background:' + PLUM + ';font-size:0;line-height:0">&nbsp;</div></td>' +
    '<td style="padding:0 0 10px;font-weight:400;font-size:16px;line-height:1.6;font-family:' + sans + ';color:' + INK2 + '">' + t.replace('<b>', '<b style="color:' + INK + '">') + '</td></tr>'; };
  const btn = function (href, label, solid) {
    return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 8px"><tr><td bgcolor="' + (solid ? PLUM : '#ffffff') + '" style="border-radius:999px;' + (solid ? 'background:' + PLUM : 'background:#ffffff;border:1.5px solid ' + PLUM) + '">' +
      '<a href="' + esc(href) + '" style="display:inline-block;padding:' + (solid ? '15px 32px' : '13.5px 30px') + ';font-weight:700;font-size:16px;letter-spacing:-.005em;font-family:' + sans + ';color:' + (solid ? '#ffffff' : PLUM) + ';text-decoration:none;border-radius:999px">' + label + '</a></td></tr></table>';
  };
  const ring = function (n, kind, size) {
    const z = size || 40, fill = kind === 'asp' ? VIOLET : kind === 'tgt' ? '#efe7ff' : '#ffffff', col = kind === 'asp' ? '#ffffff' : '#3d2380';
    return '<div style="width:' + z + 'px;height:' + z + 'px;line-height:' + (z - 5) + 'px;border-radius:50%;border:2.5px solid ' + VIOLET + ';background:' + fill + ';text-align:center;font-weight:800;font-size:' + Math.round(z * .4) + 'px;font-family:' + sans + ';color:' + col + ';box-sizing:border-box">' + n + '</div>';
  };
  const step = function (n, title) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:34px 0 10px;border-top:1px solid ' + LINE + '"><tr>' +
    '<td width="56" valign="middle" style="width:56px;padding:26px 0 0">' + ring(n, 'flr') + '</td>' +
    '<td valign="middle" style="padding:26px 0 0"><p style="margin:0 0 1px;font-weight:600;font-size:13px;font-family:' + sans + ';color:' + MUTE + '">Step ' + n + '</p>' +
    '<p style="margin:0;font-style:italic;font-weight:400;font-size:28px;line-height:1.1;font-family:' + serif + ';color:' + INK + '">' + title + '</p></td></tr></table>'; };

  // Max's wording, as he wrote it.
  const ways = [
    '<b>Writing day:</b> one line on any progress you made (drafting, editing and reading for a piece all count), plus links to anything you published.',
    '<b>Rest day:</b> one click away. You can book them ahead on the calendar.',
    '<b>Forgot to check in?</b> Yesterday remains open until noon your time. After that, the day locks, and the progress made can be recorded in the next check-in.',
  ];
  const goals = d.floor ? 'Your weekly goals: <b>' + posts(d.floor) + '</b> floor, <b>' + posts(d.target) + '</b> target, <b>' + posts(d.stretch) + '</b> aspirational. As a reminder, a post is 500+ words published publicly.' : '';
  const goalRings = d.floor ? '<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:24px auto 16px"><tr>' +
    [[d.floor, 'flr', 'Floor'], [d.target, 'tgt', 'Target'], [d.stretch, 'asp', 'Aspirational']].map(function (g) {
      return '<td align="center" style="padding:0 16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center">' + ring(esc(g[0]), g[1], 52) + '</td></tr>' +
        '<tr><td align="center" style="padding-top:7px;font-weight:600;font-size:13px;font-family:' + sans + ';color:' + MUTE + '">' + g[2] + '</td></tr></table></td>';
    }).join('') + '</tr></table>' : '';
  const meme = site + '/img/email-antarctica.jpg';
  const memeAlt = 'Meme: a man in a red parka on an icy shore says, Yo sign up to Pretext, we need someone from Antarctica. Next to him, a polar bear stares into the camera.';
  const small = function (t) { return '<p style="margin:0 0 6px;font-style:italic;font-size:13px;line-height:1.5;font-family:' + sans + ';color:' + MUTE + '">' + t + '</p>'; };

  const html =
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><style>' +
    '@font-face{font-family:Instrument;font-style:italic;font-weight:400;src:url(' + site + '/fonts/instrument-serif-latin-400-italic.woff2) format("woff2")}' +
    '@font-face{font-family:Manrope;font-weight:400;src:url(' + site + '/fonts/manrope-latin-400-normal.woff2) format("woff2")}' +
    '@font-face{font-family:Manrope;font-weight:600;src:url(' + site + '/fonts/manrope-latin-600-normal.woff2) format("woff2")}' +
    '@font-face{font-family:Manrope;font-weight:700;src:url(' + site + '/fonts/manrope-latin-700-normal.woff2) format("woff2")}' +
    '@font-face{font-family:Manrope;font-weight:800;src:url(' + site + '/fonts/manrope-latin-800-normal.woff2) format("woff2")}' +
    '@media (max-width:520px){.px{padding-left:24px!important;padding-right:24px!important}.hi{font-size:34px!important}}' +
    '</style></head><body style="margin:0;padding:0;background:#f3f0f4">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0f4"><tr><td align="center" style="padding:32px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:28px;overflow:hidden;border:1px solid ' + LINE + '">' +
    '<tr><td bgcolor="#141217" style="background:#141217"><a href="' + site + '"><img src="' + site + '/img/email-header-2.png" width="600" alt="pretext" style="display:block;width:100%;height:auto;border:0;font-family:Georgia,serif;font-style:italic;font-size:34px;color:#ffffff;padding:0"></a></td></tr>' +
    '<tr><td class="px" style="padding:40px 48px 44px">' +
    '<p class="hi" style="margin:0 0 18px;font-style:italic;font-weight:400;font-size:42px;line-height:1.05;letter-spacing:-.01em;font-family:' + serif + ';color:' + INK + '">Welcome again to Pretext, ' + first + '!</p>' +
    para('I\u2019m glad to have you in this community!') +
    (count ? para('You\'re one of <b>' + count + ' people</b> who have signed the pact, writing from every continent (except Antarctica!).') : '') +
    para('Pretext starts on <b>Monday 21 December</b>, at midnight wherever you are. Three things to do before then (will take ~2 mins!):') +
    step(1, 'Open your Pretext page') +
    para('This is your home for the next four weeks. You check in here once a day, book your rest days, submit published pieces and track your progress! The link provided is your personal link that acts as your \u201caccount\u201d for this program. Bookmark it and don\u2019t share it so others cannot edit your check-ins and progress.') +
    btn(link, 'Open your page', true) +
    '<p style="margin:0 0 6px;font-size:13px;font-family:' + sans + ';color:' + MUTE + '">Or copy this link: <a href="' + esc(link) + '" style="color:' + MUTE + '">' + esc(link.replace(/^https?:\/\//, '')) + '</a></p>' +
    (slack ? step(2, 'Join our Slack') +
      para('This is where our community will be based! Say hello in #introductions and share what you publish in #published. From week two, this Slack will be where you\u2019ll find your group and accountability partner for those who opted in.') +
      btn(slack, 'Join the Slack', true) : '') +
    step(slack ? 3 : 2, 'Check out your peers\u2019 progress') +
    para('The homepage now shows our live run with live numbers of all those who chose to be listed publicly. Star people to follow them more easily (find your friends!) and see what everyone is publishing.') +
    btn(site, 'See everyone\'s progress', true) +
    small('Want to update your listing status? Change to public or private <a href="' + esc(link + '#listing') + '" style="color:' + MUTE + '">here</a>.') +
    h('Each day') +
    para('Check in once a day on your page, by midnight your time with twelve hours\' grace.') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px">' + ways.map(li).join('') + '</table>' +
    (goals ? goalRings + para(goals) : '') +
    h('Week one, then partners and groups') +
    para('Week one is just you. Please note that you must check in on at least five of the seven days this upcoming week to be eligible for partner and group sorting. This ensures that groups are composed of active and consistent members to spur each other on \uD83D\uDE42') +
    para('In the next few days I\u2019ll send a short matching form by email and on Slack. Everyone who wants to be matched must answer it. You will also be able to update the preferences you originally signed up with (e.g. you didn\u2019t want an accountability partner but want one now).') +
    para('Let\u2019s set some good foundations this week, and I can\u2019t wait to see what we\u2019ll all do!') +
    para('Any questions, just reply to this email.') +
    '<p style="margin:34px 0 0;font-style:italic;font-weight:400;font-size:30px;line-height:1;font-family:' + serif + ';color:' + INK + '">Max</p>' +
    '<p style="margin:6px 0 30px;font-weight:500;font-size:13px;font-family:' + sans + ';color:' + MUTE + '">Organiser, Pretext</p>' +
    '<img src="' + meme + '" width="504" alt="' + esc(memeAlt) + '" style="display:block;width:100%;max-width:504px;height:auto;border:0;border-radius:18px">' +
    '</td></tr></table>' +
    '<p style="margin:18px 0 0;font-weight:400;font-size:12px;font-family:' + sans + ';color:#9a93a0">You\'re getting this because you signed the pact at <a href="' + site + '" style="color:#9a93a0">pretextwriting.com</a>.</p>' +
    '</td></tr></table></body></html>';

  const strip = function (t) { return t.replace(/<[^>]+>/g, ''); };
  const text = [
    'Welcome again to Pretext, ' + firstRaw + '! I\u2019m glad to have you in this community!', '',
    count ? 'You\'re one of ' + count + ' people who have signed the pact, writing from every continent (except Antarctica!).\n' : '',
    'Pretext starts on Monday 21 December, at midnight wherever you are. Three things to do before then (will take ~2 mins!):', '',
    'Step 1: Open your Pretext page',
    'This is your home for the next four weeks. You check in here once a day, book your rest days, submit published pieces and track your progress! The link provided is your personal link that acts as your \u201caccount\u201d for this program. Bookmark it and don\u2019t share it so others cannot edit your check-ins and progress.',
    link, '',
    slack ? 'Step 2: Join our Slack\nThis is where our community will be based! Say hello in #introductions and share what you publish in #published. From week two, this Slack will be where you\u2019ll find your group and accountability partner for those who opted in.\n' + slack + '\n' : '',
    'Step ' + (slack ? 3 : 2) + ': Check out your peers\u2019 progress',
    'The homepage now shows our live run with live numbers of all those who chose to be listed publicly. Star people to follow them more easily (find your friends!) and see what everyone is publishing.',
    site,
    'Want to update your listing status? Change to public or private here: ' + link + '#listing', '',
    'Each day',
    'Check in once a day on your page, by midnight your time with twelve hours\' grace.',
    ways.map(function (t) { return '- ' + strip(t); }).join('\n'), '',
    goals ? strip(goals) + '\n' : '',
    'Week one, then partners and groups',
    'Week one is just you. Please note that you must check in on at least five of the seven days this upcoming week to be eligible for partner and group sorting. This ensures that groups are composed of active and consistent members to spur each other on \uD83D\uDE42', '',
    'In the next few days I\u2019ll send a short matching form by email and on Slack. Everyone who wants to be matched must answer it. You will also be able to update the preferences you originally signed up with (e.g. you didn\u2019t want an accountability partner but want one now).', '',
    'Let\u2019s set some good foundations this week, and I can\u2019t wait to see what we\u2019ll all do!', '',
    'Any questions, just reply to this email.', '', 'Max', 'Organiser, Pretext',
  ].join('\n');

  return { subject: 'Action needed: Pretext starts on Monday!', html: html, text: text };
}

// ------------------------------------------------------------------ DAY TWO NUDGE

/** Everyone signed up who has logged nothing yet: no check-in, no rest day, not even one booked ahead. */
function dayTwoList_(admin) {
  const sh = admin.getSheetByName('Signups');
  const cols = signupCols_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const skip = (CONFIG.SKIP_EMAILS || []).map(function (e) { return e.toLowerCase(); });
  const latest = {}, active = {}, dayOne = {};
  rows.forEach(function (r) { const e = String(r[cols.email]).trim().toLowerCase(); if (e) latest[e] = r; });
  readLog_(admin).forEach(function (e) {
    if (e.status !== 'writing' && e.status !== 'rest') return;
    active[e.email] = true;   // any check-in or rest day at all, including early ones from before day one
    if (e.date === CONFIG.START_DATE && latest[e.email]) dayOne[e.email] = true;
  });
  const c = readSheet_(admin.getSheetByName('Checkins'));
  c.rows.forEach(function (r) { active[String(c.get(r, 'Email') || '').trim().toLowerCase()] = true; });
  const people = Object.keys(latest).filter(function (e) { return !active[e] && skip.indexOf(e) < 0 && latest[e][cols.token]; }).map(function (e) {
    const r = latest[e];
    return { email: e, name: String(r[cols.name]).replace(/^'/, ''), pod: r[cols.pod], token: r[cols.token] };
  });
  return { people: people, dayOne: Object.keys(dayOne).length };
}

/** Sends nothing. Logs who would get it. */
function dayTwoCheck() {
  const l = dayTwoList_(SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')));
  Logger.log('Would email ' + l.people.length + ' people. Checked in on day one: ' + l.dayOne + '. Quota left: ' + MailApp.getRemainingDailyQuota());
}

/** Sends the nudge to ORGANISER_EMAIL only, with the organiser's own link. */
function sendDayTwoTest() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
  const sh = admin.getSheetByName('Signups');
  const token = tokenForEmail_(sh, signupCols_(sh), CONFIG.ORGANISER_EMAIL.toLowerCase());
  const l = dayTwoList_(admin);
  const mail = dayTwoEmail_({ name: 'Max Blackbourn', pod: 'Yes' }, personalLink_(token || 'example'), l.dayOne);
  MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: CONFIG.PROGRAM_NAME });
  Logger.log('Test sent to ' + CONFIG.ORGANISER_EMAIL + ' only. Own link found: ' + !!token + '. The real send would go to ' + l.people.length + ' people. Quota left: ' + MailApp.getRemainingDailyQuota());
}

/** Sends the nudge. Records each address in the "Nudge sent" tab, so nobody can get it twice. */
function sendDayTwo() {
  const props = PropertiesService.getScriptProperties();
  const running = Number(props.getProperty('SENDING') || 0);
  if (running && Date.now() - running < 7 * 60 * 1000) { Logger.log('Another send is already running.'); return; }
  props.setProperty('SENDING', String(Date.now()));
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendDayTwo') ScriptApp.deleteTrigger(t); });
    const t0 = Date.now();
    const admin = SpreadsheetApp.openById(props.getProperty('ADMIN_SS_ID'));
    const log = ensureSheet_(admin, 'Nudge sent', ['Email', 'Sent']);
    const done = {};
    log.getDataRange().getValues().slice(1).forEach(function (r) { done[String(r[0]).trim().toLowerCase()] = true; });
    const list = dayTwoList_(admin);
    let sent = 0, stopped = '';
    list.people.forEach(function (d) {
      if (stopped || done[d.email]) return;
      if (MailApp.getRemainingDailyQuota() < 10) { stopped = 'quota'; return; }
      if (Date.now() - t0 > 4.5 * 60 * 1000) { stopped = 'time'; return; }
      const mail = dayTwoEmail_(d, personalLink_(d.token), list.dayOne);
      MailApp.sendEmail({ to: d.email, subject: mail.subject, body: mail.text, htmlBody: mail.html,
        name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined });
      log.appendRow([d.email, new Date()]);
      SpreadsheetApp.flush();
      sent++;
    });
    if (stopped === 'time') ScriptApp.newTrigger('sendDayTwo').timeBased().after(60 * 1000).create();
    Logger.log('Sent ' + sent + '.' + (stopped ? ' Stopped: ' + stopped : ' All done.'));
  } finally { props.deleteProperty('SENDING'); }
}

function dayTwoEmail_(d, link, dayOne) {
  const site = CONFIG.WEBSITE_URL, slack = CONFIG.SLACK_INVITE_URL;
  const esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const first = String(d.name).trim().split(/\s+/)[0];
  const pod = /^yes/i.test(d.pod || '');
  const INK = '#141217', INK2 = '#4a4550', MUTE = '#6b6472', PLUM = '#5a1f6e', LINE = '#e9e5ea';
  const serif = "Instrument,'Instrument Serif',Georgia,'Times New Roman',serif", sans = "Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const para = function (t) { return '<p style="margin:0 0 16px;font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK2 + '">' + t + '</p>'; };
  const btn = function (href, label, solid) {
    return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 10px"><tr><td bgcolor="' + (solid ? PLUM : '#ffffff') + '" style="border-radius:999px;' + (solid ? 'background:' + PLUM : 'border:1.5px solid ' + PLUM) + '">' +
      '<a href="' + esc(href) + '" style="display:inline-block;padding:' + (solid ? '15px 32px' : '12px 26px') + ';font-weight:700;font-size:16px;font-family:' + sans + ';color:' + (solid ? '#ffffff' : PLUM) + ';text-decoration:none;border-radius:999px">' + label + '</a></td></tr></table>';
  };
  // Max's wording, as he wrote it.
  const p1 = 'Pretext started yesterday and <b>' + dayOne + ' people</b> checked in on day one! I saw you haven\u2019t checked in yet, so I\u2019ll re-send your personal link here in case the previous email got buried.';
  const p2 = 'It takes about 30 seconds. You write one line on any progress you made (even reading one AI safety piece or thinking about a question counts as progress). If you didn\u2019t make any progress, you can just log a rest day with one click - this counts as checking in!';
  const p3 = 'If it\u2019s still before noon where you are, you can also check in for yesterday :)';
  const p4 = 'I\u2019ve said that you need to check in on five of the first seven days to be matched with a partner and a group starting next week. If you have any concerns/issues with this (e.g. you want a few more days before you start the program) and still want to have a partner and group, just let me know!';
  const p5 = 'If you haven\u2019t joined our Slack yet, please do. That\u2019s where we are all introducing ourselves and posting our published pieces:';
  const p6 = 'If you have any other issues/concerns or if your plans have significantly changed, feel very free to reply and let me know!';
  const html =
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><style>' +
    '@font-face{font-family:Instrument;font-style:italic;font-weight:400;src:url(' + site + '/fonts/instrument-serif-latin-400-italic.woff2) format("woff2")}' +
    [400, 700].map(function (w) { return '@font-face{font-family:Manrope;font-weight:' + w + ';src:url(' + site + '/fonts/manrope-latin-' + w + '-normal.woff2) format("woff2")}'; }).join('') +
    '@media (max-width:520px){.px{padding-left:24px!important;padding-right:24px!important}.hi{font-size:34px!important}}' +
    '</style></head><body style="margin:0;padding:0;background:#f3f0f4">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0f4"><tr><td align="center" style="padding:32px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:28px;overflow:hidden;border:1px solid ' + LINE + '">' +
    '<tr><td bgcolor="#141217" style="background:#141217"><a href="' + site + '"><img src="' + site + '/img/email-header-2.png" width="600" alt="pretext" style="display:block;width:100%;height:auto;border:0;font-family:Georgia,serif;font-style:italic;font-size:34px;color:#ffffff"></a></td></tr>' +
    '<tr><td class="px" style="padding:40px 48px 44px">' +
    '<p class="hi" style="margin:0 0 18px;font-style:italic;font-weight:400;font-size:42px;line-height:1.05;letter-spacing:-.01em;font-family:' + serif + ';color:' + INK + '">Hi ' + esc(first) + ',</p>' +
    para(p1) + para(p2) + btn(link, 'Check in for today', true) +
    '<p style="margin:0 0 24px;font-size:13px;line-height:1.5;font-family:' + sans + ';color:' + MUTE + '">Or copy this link: <a href="' + esc(link) + '" style="color:' + MUTE + '">' + esc(link.replace(/^https?:\/\//, '')) + '</a></p>' +
    para(p3) + (pod ? para(p4) : '') + para(p5) + btn(slack, 'Join our Slack', false) + '<div style="height:14px;line-height:14px;font-size:0">&nbsp;</div>' + para(p6) +
    '<p style="margin:26px 0 12px;font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK2 + '">All my best,</p>' +
    '<p style="margin:0;font-style:italic;font-weight:400;font-size:30px;line-height:1;font-family:' + serif + ';color:' + INK + '">Max</p>' +
    '</td></tr></table>' +
    '<p style="margin:18px 0 0;font-size:12px;font-family:' + sans + ';color:#9a93a0">You\'re getting this because you signed the pact at <a href="' + site + '" style="color:#9a93a0">pretextwriting.com</a>.</p>' +
    '</td></tr></table></body></html>';
  const strip = function (t) { return t.replace(/<[^>]+>/g, ''); };
  const text = ['Hi ' + first + ',', p1, p2, 'Check in for today: ' + link, p3, pod ? p4 : '', p5 + '\n' + slack, p6, 'All my best,\nMax'].filter(String).map(strip).join('\n\n');
  return { subject: 'A Gentle Reminder about Pretext', html: html, text: text };
}

// ------------------------------------------------------------------ MATCHING FORM (pretextwriting.com/match)

const MATCH_CLOSES = '2027-01-04T12:00:00Z';   // round two: midnight on Sunday 3 January, Anywhere on Earth
const MATCH_HEADERS = ['Updated', 'Email', 'Name', 'Wants', 'Topics', 'Ideas', 'Experience', 'Country code', 'Country', 'Time zone',
  'Slack name', 'Partner request', 'Notes', 'Agreed partner', 'Agreed group'];
function matchClosed_() { return Date.now() >= new Date(MATCH_CLOSES).getTime(); }
/** Already has a partner or a group, so the form is not for them. */
function alreadyMatched_(admin, email) {
  const sh = admin.getSheetByName('Match plan');
  return !!sh && sh.getRange(1, 1, sh.getLastRow(), 1).getValues().some(function (r) { return String(r[0]).trim().toLowerCase() === email; });
}
function matchLink_(token) { return (CONFIG.WEBSITE_URL || 'https://www.pretextwriting.com') + '/match?id=' + token; }

function matchRow_(sh, email) {
  if (sh.getLastRow() < 2) return null;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, MATCH_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) if (String(rows[i][1]).trim().toLowerCase() === email) return { row: i + 2, v: rows[i] };
  return null;
}

/** What the form needs to open: first name, and any answers this person already gave. */
function matchPayload_(token) {
  const email = token ? emailForToken_(token) : '';
  if (!email) return { ok: false, error: 'link' };
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
  const me = signupFor_(admin, email);
  if (!me) return { ok: false, error: 'link' };
  const sh = admin.getSheetByName('Matching');
  const hit = sh ? matchRow_(sh, email) : null;
  const t = function (i) { return String(hit.v[i] === undefined ? '' : hit.v[i]).replace(/^'/, ''); };
  return { ok: true, name: me.name, closed: matchClosed_(), matched: alreadyMatched_(admin, email), answers: hit ? {
    want: t(3), topics: t(4) ? t(4).split(' | ') : [], idea: t(5), exp: t(6), country: t(7), tz: t(9), slack: t(10), friend: t(11), more: t(12),
    okP: t(13) === 'yes', okG: t(14) === 'yes' } : null };
}

/** One row per person. Sending again replaces their earlier answers. */
function saveMatch_(p) {
  const email = emailForToken_(String(p.id || '').trim());
  if (!email) return { ok: false, error: 'link' };
  if (matchClosed_()) return { ok: false, error: 'closed' };
  const want = String(p.want || '');
  if (['partner', 'group', 'both', 'neither'].indexOf(want) < 0) return { ok: false, error: 'bad' };
  const any = want !== 'neither', pa = want === 'partner' || want === 'both', gr = want === 'group' || want === 'both';
  const a = { topics: clean_(p.topics, 300), idea: clean_(p.idea, 1000), exp: clean_(p.exp, 20), country: clean_(p.country, 2), countryName: clean_(p.countryName, 80),
    tz: clean_(p.tz, 60), slack: clean_(p.slack, 100), friend: clean_(p.friend, 200), more: clean_(p.more, 2000) };
  if (any && (!a.topics || ['new', 'basics', 'involved', 'job'].indexOf(a.exp) < 0 || !/^[A-Z]{2}$/.test(a.country) || !a.slack)) return { ok: false, error: 'bad' };
  if ((pa && p.okP !== 'yes') || (gr && p.okG !== 'yes')) return { ok: false, error: 'bad' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
    if (alreadyMatched_(admin, email)) return { ok: false, error: 'matched' };
    const sh = ensureSheet_(admin, 'Matching', MATCH_HEADERS);
    const me = signupFor_(admin, email);
    const row = [new Date(), email, me ? me.name : '', want, a.topics, a.idea, a.exp, a.country, a.countryName, a.tz, a.slack, a.friend, a.more, pa ? 'yes' : '', gr ? 'yes' : '']
      .map(function (v) { return typeof v === 'string' ? safeCell_(v) : v; });
    const hit = matchRow_(sh, email);
    const rng = sh.getRange(hit ? hit.row : sh.getLastRow() + 1, 1, 1, row.length);
    rng.offset(0, 1, 1, row.length - 1).setNumberFormat('@');
    rng.setValues([row]);
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return { ok: true };
}

/** Removes the organiser's own test answers. */
function clearMatchTest() {
  const sh = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')).getSheetByName('Matching');
  const hit = sh ? matchRow_(sh, CONFIG.ORGANISER_EMAIL.toLowerCase()) : null;
  if (hit) sh.getRange(hit.row, 1, 1, MATCH_HEADERS.length).clearContent();
  if (hit && sh.getLastRow() >= hit.row) sh.deleteRow(hit.row);
  Logger.log(hit ? 'Removed the test answers.' : 'No test answers found.');
}

/** Everyone who signed up, once each, with the same private code as their Pretext page. */
function matchList_(admin) {
  const sh = admin.getSheetByName('Signups');
  const cols = signupCols_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const skip = (CONFIG.SKIP_EMAILS || []).map(function (e) { return e.toLowerCase(); });
  const latest = {}, owner = {}, codes = {}, problems = [];
  rows.forEach(function (r) {
    const e = String(r[cols.email]).trim().toLowerCase(), t = String(r[cols.token] || '');
    if (!e) return;
    latest[e] = r;
    if (!t) return;
    if (owner[t] && owner[t] !== e) problems.push('one code, two people');
    owner[t] = owner[t] || e;
    codes[e] = codes[e] || {}; codes[e][t] = 1;
  });
  const people = [];
  Object.keys(latest).forEach(function (e) {
    if (skip.indexOf(e) > -1) return;
    const r = latest[e], t = String(r[cols.token] || ''), name = String(r[cols.name]).replace(/^'/, '').trim();
    if (!/^[a-f0-9]{16}$/.test(t) || owner[t] !== e) { problems.push('bad or missing code'); return; }
    if (Object.keys(codes[e]).length > 1) problems.push('one person, two codes');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { problems.push('bad email address'); return; }
    if (!name) problems.push('no name');
    people.push({ email: e, name: name || 'there', token: t });
  });
  return { people: people, problems: problems };
}

/** Sends nothing. Builds every email and reports problems. */
function matchFormCheck() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
  const l = matchList_(admin), log = admin.getSheetByName('Match form sent');
  let wrong = 0;
  l.people.forEach(function (d) {
    const m = matchFormEmail_(d, matchLink_(d.token)), ids = (m.html + m.text).match(/id=[a-f0-9]+/g) || [];
    if (ids.length !== 4 || ids.some(function (x) { return x !== 'id=' + d.token; })) wrong++;
  });
  Logger.log('Would email ' + l.people.length + ' people. Problems: ' + (l.problems.join('; ') || 'none') + '. Emails with a wrong link: ' + wrong +
    '. Already sent: ' + (log ? Math.max(0, log.getLastRow() - 1) : 0) + '. Quota left: ' + MailApp.getRemainingDailyQuota());
}

/** Sends the real email, with the organiser's own link, to ORGANISER_EMAIL only. */
function sendMatchFormTest() {
  const sh = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')).getSheetByName('Signups');
  const token = tokenForEmail_(sh, signupCols_(sh), CONFIG.ORGANISER_EMAIL.toLowerCase());
  if (!token) { Logger.log('No sign-up found for ' + CONFIG.ORGANISER_EMAIL + '. Nothing sent.'); return; }
  const mail = matchFormEmail_({ name: 'Max Blackbourn' }, matchLink_(token));
  MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: CONFIG.PROGRAM_NAME });
  Logger.log('Matching form test sent to ' + CONFIG.ORGANISER_EMAIL + ' only, with your own link.');
}

/** Sends the form to everyone. Records each address in the "Match form sent" tab, so nobody can get it twice. Carries on by itself if it runs out of time. */
function sendMatchForm() {
  const props = PropertiesService.getScriptProperties();
  const running = Number(props.getProperty('SENDING') || 0);
  if (running && Date.now() - running < 7 * 60 * 1000) { Logger.log('Another send is already running.'); return; }
  props.setProperty('SENDING', String(Date.now()));
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendMatchForm') ScriptApp.deleteTrigger(t); });
    const t0 = Date.now();
    const admin = SpreadsheetApp.openById(props.getProperty('ADMIN_SS_ID'));
    const log = ensureSheet_(admin, 'Match form sent', ['Email', 'Sent', 'Code']);
    const done = {};
    log.getDataRange().getValues().slice(1).forEach(function (r) { done[String(r[0]).trim().toLowerCase()] = true; });
    const list = matchList_(admin);
    let sent = 0, stopped = '';
    const failed = [];
    list.people.forEach(function (d) {
      if (stopped || done[d.email]) return;
      if (MailApp.getRemainingDailyQuota() < 10) { stopped = 'quota'; return; }
      if (Date.now() - t0 > 4.5 * 60 * 1000) { stopped = 'time'; return; }
      const mail = matchFormEmail_(d, matchLink_(d.token));
      try {
        MailApp.sendEmail({ to: d.email, subject: mail.subject, body: mail.text, htmlBody: mail.html,
          name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined });
      } catch (e) { failed.push(d.email + ' (' + e.message + ')'); return; }
      log.appendRow([d.email, new Date(), d.token]);
      SpreadsheetApp.flush();
      sent++;
    });
    if (stopped === 'time') ScriptApp.newTrigger('sendMatchForm').timeBased().after(60 * 1000).create();
    Logger.log('Sent ' + sent + '.' + (failed.length ? ' Failed: ' + failed.join(', ') + '.' : '') + (stopped ? ' Stopped: ' + stopped : ' All done.'));
  } finally { props.deleteProperty('SENDING'); }
}

// ---- One reminder, 27 December: people who haven't answered and can still get to five of the first seven days.

function matchReminderList_(admin) {
  const answered = {}, days = {};
  const m = admin.getSheetByName('Matching');
  if (m && m.getLastRow() > 1) m.getRange(2, 2, m.getLastRow() - 1, 1).getValues().forEach(function (r) { answered[String(r[0]).trim().toLowerCase()] = true; });
  readLog_(admin).forEach(function (e) { // the last row for a day is the one that counts
    if (e.date >= '2026-12-21' && e.date <= '2026-12-27') (days[e.email] = days[e.email] || {})[e.date] = e.status === 'writing' || e.status === 'rest';
  });
  const l = matchList_(admin);
  l.people = l.people.filter(function (d) {
    const x = days[d.email] || {};
    const before = Object.keys(x).filter(function (k) { return x[k] && k < '2026-12-27'; }).length;
    return !answered[d.email] && before + 1 >= 5;
  });
  return l;
}

/** Sends nothing. Counts who would get the reminder and checks every link. */
function matchReminderCheck() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
  const l = matchReminderList_(admin), log = admin.getSheetByName('Match reminder sent');
  let wrong = 0;
  l.people.forEach(function (d) {
    const m = matchFormEmail_(d, matchLink_(d.token), true), ids = (m.html + m.text).match(/id=[a-f0-9]+/g) || [];
    if (ids.length !== 4 || ids.some(function (x) { return x !== 'id=' + d.token; })) wrong++;
  });
  Logger.log('Would remind ' + l.people.length + ' people. Problems in the sign-ups: ' + (l.problems.join('; ') || 'none') + '. Emails with a wrong link: ' + wrong +
    '. Already sent: ' + (log ? Math.max(0, log.getLastRow() - 1) : 0) + '. Quota left: ' + MailApp.getRemainingDailyQuota());
}

/** Sends the reminder, with the organiser's own link, to ORGANISER_EMAIL only. */
function sendMatchReminderTest() {
  const sh = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')).getSheetByName('Signups');
  const token = tokenForEmail_(sh, signupCols_(sh), CONFIG.ORGANISER_EMAIL.toLowerCase());
  if (!token) { Logger.log('No sign-up found for ' + CONFIG.ORGANISER_EMAIL + '. Nothing sent.'); return; }
  const mail = matchFormEmail_({ name: 'Max Blackbourn' }, matchLink_(token), true);
  MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: CONFIG.PROGRAM_NAME });
  Logger.log('Reminder test sent to ' + CONFIG.ORGANISER_EMAIL + ' only, with your own link.');
}

/** Sends the reminder. Records each address in "Match reminder sent", so nobody can get it twice. Does nothing once 27 December is over in London. */
function sendMatchReminder() {
  if (Utilities.formatDate(new Date(), 'Europe/London', 'yyyy-MM-dd') !== '2026-12-27') { Logger.log('It is no longer 27 December, so "tonight" would be wrong. Nothing sent.'); return; }
  const props = PropertiesService.getScriptProperties();
  const running = Number(props.getProperty('SENDING') || 0);
  if (running && Date.now() - running < 7 * 60 * 1000) { Logger.log('Another send is already running.'); return; }
  props.setProperty('SENDING', String(Date.now()));
  try {
    const t0 = Date.now(), admin = SpreadsheetApp.openById(props.getProperty('ADMIN_SS_ID'));
    const log = ensureSheet_(admin, 'Match reminder sent', ['Email', 'Sent', 'Code']);
    const done = {}, failed = [];
    log.getDataRange().getValues().slice(1).forEach(function (r) { done[String(r[0]).trim().toLowerCase()] = true; });
    let sent = 0, stopped = '';
    matchReminderList_(admin).people.forEach(function (d) {
      if (stopped || done[d.email]) return;
      if (MailApp.getRemainingDailyQuota() < 10) { stopped = 'quota'; return; }
      if (Date.now() - t0 > 4.5 * 60 * 1000) { stopped = 'time, run it again'; return; }
      const mail = matchFormEmail_(d, matchLink_(d.token), true);
      try {
        MailApp.sendEmail({ to: d.email, subject: mail.subject, body: mail.text, htmlBody: mail.html,
          name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined });
      } catch (e) { failed.push(d.email + ' (' + e.message + ')'); return; }
      log.appendRow([d.email, new Date(), d.token]);
      SpreadsheetApp.flush();
      sent++;
    });
    Logger.log('Sent ' + sent + '.' + (failed.length ? ' Failed: ' + failed.join(', ') + '.' : '') + (stopped ? ' Stopped: ' + stopped : ' All done.'));
  } finally { props.deleteProperty('SENDING'); }
}

function matchFormEmail_(d, link, reminder) {
  const site = CONFIG.WEBSITE_URL;
  const esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const first = String(d.name).trim().split(/\s+/)[0];
  const INK = '#141217', INK2 = '#4a4550', MUTE = '#6b6472', PLUM = '#5a1f6e', LINE = '#e9e5ea';
  const serif = "Instrument,'Instrument Serif',Georgia,'Times New Roman',serif", sans = "Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const para = function (t) { return '<p style="margin:0 0 16px;font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK2 + '">' + t + '</p>'; };
  const btn = function (href, label, solid) {
    return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 10px"><tr><td bgcolor="' + (solid ? PLUM : '#ffffff') + '" style="border-radius:999px;' + (solid ? 'background:' + PLUM : 'border:1.5px solid ' + PLUM) + '">' +
      '<a href="' + esc(href) + '" style="display:inline-block;padding:' + (solid ? '15px 32px' : '12px 26px') + ';font-weight:700;font-size:16px;font-family:' + sans + ';color:' + (solid ? '#ffffff' : PLUM) + ';text-decoration:none;border-radius:999px">' + label + '</a></td></tr></table>';
  };
  // Max's wording, as he wrote it.
  const p1 = 'The matching form is ready! If you want an accountability partner or a group (or both), I need your answers by <b>midnight on Sunday 27 December, Anywhere on Earth time</b>. It should take about two minutes.';
  const p2 = 'Your partner will be someone writing about similar things to you at a similar expertise level. You\u2019ll message each other every day even if it\u2019s just a few lines (with the exception of a rest day if you let them know in advance) and read and thoughtfully comment on at least one of each other\u2019s pieces a week. Outside of the short daily messages, that\u2019s about 20 minutes a week.';
  const p3 = 'The groups are about 15 people and are deliberately mixed with people writing about different topics at different expertise levels. You get your own Slack channel to share what you publish with this group and you\u2019re expected to read at least 3 pieces a week, pick a favourite and post a short reflection every Sunday (about 20 to 30 minutes a week). Whichever piece gets picked most from each group goes at the top of our homepage for the week.';
  const p4 = 'If you opted out when you signed up but you\u2019ve changed your mind, that\u2019s a-okay, just fill in the form.';
  const p5 = 'More details for expectations of partners and groups can be found on the form.';
  // The 27 December reminder, also Max's wording. No italics in this one.
  const r1 = 'You are receiving this because you are on track to have checked in 5 times by the end of this week and have not filled in the matching form.';
  const r2 = 'I wanted to quickly send you this email to bump you in case you do want to get matched as the form closes at midnight tonight (27th) anywhere on earth.';
  const r3 = 'If you aren\u2019t interested, ignore this :)';
  const bye = reminder ? 'Best,' : 'All my best,';
  const p6 = 'Please note that you still need to check in on at least five of the first seven days to be matched (rest days count!). I\u2019ll email everyone on Monday 28th evening, London (GMT) time with the pairings and groups. If you\u2019re worried about hitting five, just reply and let me know.';
  const top = reminder ? [r1, r2] : [p1], rest = reminder ? [r3] : [p2, p3, p4, p5, p6];
  const html =
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><style>' +
    '@font-face{font-family:Instrument;font-style:italic;font-weight:400;src:url(' + site + '/fonts/instrument-serif-latin-400-italic.woff2) format("woff2")}' +
    [400, 700].map(function (w) { return '@font-face{font-family:Manrope;font-weight:' + w + ';src:url(' + site + '/fonts/manrope-latin-' + w + '-normal.woff2) format("woff2")}'; }).join('') +
    '@media (max-width:520px){.px{padding-left:24px!important;padding-right:24px!important}.hi{font-size:34px!important}}' +
    '</style></head><body style="margin:0;padding:0;background:#f3f0f4">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0f4"><tr><td align="center" style="padding:32px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:28px;overflow:hidden;border:1px solid ' + LINE + '">' +
    '<tr><td bgcolor="#141217" style="background:#141217"><a href="' + site + '"><img src="' + site + '/img/email-header-2.png" width="600" alt="pretext" style="display:block;width:100%;height:auto;border:0;font-family:Georgia,serif;font-style:italic;font-size:34px;color:#ffffff"></a></td></tr>' +
    '<tr><td class="px" style="padding:40px 48px 44px">' +
    (reminder ? para('Hi ' + esc(first) + ',') :
    '<p class="hi" style="margin:0 0 18px;font-style:italic;font-weight:400;font-size:42px;line-height:1.05;letter-spacing:-.01em;font-family:' + serif + ';color:' + INK + '">Hi ' + esc(first) + ',</p>') +
    top.map(para).join('') + btn(link, 'Fill in the form', true) +
    '<p style="margin:0 0 24px;font-size:13px;line-height:1.5;font-family:' + sans + ';color:' + MUTE + '">Or copy this link: <a href="' + esc(link) + '" style="color:' + MUTE + '">' + esc(link.replace(/^https?:\/\//, '')) + '</a></p>' +
    rest.map(para).join('') +
    (reminder ? para('Best,<br>Max') :
    '<p style="margin:26px 0 12px;font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK2 + '">' + bye + '</p>' +
    '<p style="margin:0;font-style:italic;font-weight:400;font-size:30px;line-height:1;font-family:' + serif + ';color:' + INK + '">Max</p>') +
    '</td></tr></table>' +
    '<p style="margin:18px 0 0;font-size:12px;font-family:' + sans + ';color:#9a93a0">You\'re getting this because you signed the pact at <a href="' + site + '" style="color:#9a93a0">pretextwriting.com</a>.</p>' +
    '</td></tr></table></body></html>';
  const strip = function (t) { return t.replace(/<[^>]+>/g, ''); };
  const text = ['Hi ' + first + ','].concat(top, 'Fill in the form: ' + link, rest, bye + '\nMax').map(strip).join('\n\n');
  return { subject: reminder ? 'Reminder about Matching Form' : 'Do you want a writing partner?', html: html, text: text };
}

// ------------------------------------------------------------------ MATCH EMAILS (28 December)
// Who goes with whom lives in the private admin sheet, tab "Match plan", never in this file.

const GROUP_CHANNELS = ['C0D0KFSAJ6R', 'C0D0KFW5C85', 'C0D0NRL7R7Y', 'C0D0QKAGW58', 'C0D1K65LT7A'];

/** Everyone in the plan, with their partner's details looked up: {people, problems}. */
function matchPlan_(admin) {
  const table = function (name) {
    const v = admin.getSheetByName(name).getDataRange().getValues(), h = v[0].map(String);
    return v.slice(1).map(function (r) { const o = {}; h.forEach(function (k, i) { o[k] = String(r[i] === undefined ? '' : r[i]).replace(/^'/, '').trim(); }); return o; });
  };
  const by = function (rows) { const m = {}; rows.forEach(function (r) { m[r.Email.toLowerCase()] = r; }); return m; };
  const S = by(table('Signups')), M = by(table('Matching')), plan = table('Match plan').filter(function (r) { return r.Email; }), P = by(plan), problems = [];
  const country = function (c) { return { 'United States': 'the United States', 'United Kingdom': 'the United Kingdom', 'Philippines': 'the Philippines', 'China mainland': 'China', 'Türkiye': 'Turkey' }[c] || c; };
  const topic = function (t) { t = t.trim(); return t.charAt(0).toLowerCase() + t.slice(1); };
  const topics = function (r) { return String(r.Topics || '').split('|').map(topic).filter(function (t) { return t && t !== 'no idea yet'; }).map(function (t) { return t.replace('comms and getting more people into aI safety', 'comms and getting more people into AI safety'); }); };
  const seen = {};
  const people = plan.map(function (r) {
    const e = r.Email.toLowerCase(), s = S[e], bad = function (m) { problems.push(r.Email + ': ' + m); };
    if (seen[e]) bad('twice'); seen[e] = true;
    if (!s || !M[e]) { bad('not found'); return null; }
    const d = { email: r.Email, name: r['Name shown'] || s.Name, group: Number(r.Group) || 0, first: r.First === 'yes' };
    d.hi = r['First name'] || d.name.split(/\s+/)[0];
    const pe = r.Partner.toLowerCase();
    if (pe) {
      const q = P[pe], qs = S[pe], qm = M[pe];
      if (!q || !qs || !qm) { bad('partner not found'); return null; }
      if (q.Partner.toLowerCase() !== e) bad('partner does not point back');
      if ((q.First === 'yes') === d.first) bad('both or neither go first');
      if (d.group && Number(q.Group) && Number(q.Group) !== d.group) bad('partners in different groups');
      const name = q['Name shown'] || qs.Name, mine = topics(M[e]), shared = topics(qm).filter(function (t) { return mine.indexOf(t) > -1; });
      d.partner = { name: name, first: q['First name'] || name.split(/\s+/)[0], slack: q['Slack name'], email: q.Email, country: country(qm.Country), target: Number(qs.Target) || 0,
        about: r.Opener || (shared.length ? 'You\u2019re both writing about ' + shared.join(', and ') + '.' : '') };
      if (!d.partner.about) bad('nothing to say about topics');
      if (!d.partner.slack || !d.partner.country || !d.partner.target) bad('missing Slack name, country or target');
      if (/partner|both/.test(M[e].Wants) === false) bad('did not ask for a partner');
    } else if (!d.group) bad('no partner and no group');
    if (d.group && !/group|both/.test(M[e].Wants)) bad('did not ask for a group');
    return d;
  }).filter(Boolean);
  return { people: people, problems: problems };
}

/** Turns [['p', text], ['ol', [..]], ['ul', [..]], ['btn', label, href]] into the plain Pretext email, signed by Max. */
function plainEmail_(B) {
  const site = CONFIG.WEBSITE_URL;
  const esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const sans = "Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif", INK2 = '#4a4550', PLUM = '#5a1f6e';
  const st = 'font-weight:400;font-size:16px;line-height:1.65;font-family:' + sans + ';color:' + INK2;
  const inner = B.map(function (b) {
    if (b[0] === 'p') return '<p style="margin:0 0 16px;' + st + '">' + esc(b[1]) + '</p>';
    if (b[0] === 'btn') return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 24px"><tr><td bgcolor="' + PLUM + '" style="border-radius:999px;background:' + PLUM + '"><a href="' + esc(b[2]) + '" style="display:inline-block;padding:15px 32px;font-weight:700;font-size:16px;font-family:' + sans + ';color:#ffffff;text-decoration:none;border-radius:999px">' + esc(b[1]) + '</a></td></tr></table>';
    return '<' + b[0] + ' style="margin:0 0 16px;padding-left:24px;' + st + '">' + b[1].map(function (t) { return '<li style="margin:0 0 6px;' + st + '">' + esc(t) + '</li>'; }).join('') + '</' + b[0] + '>';
  }).join('') + '<p style="margin:0;' + st + '">All my best,<br>Max</p>';
  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><style>' +
    [400, 700].map(function (w) { return '@font-face{font-family:Manrope;font-weight:' + w + ';src:url(' + site + '/fonts/manrope-latin-' + w + '-normal.woff2) format("woff2")}'; }).join('') +
    '@media (max-width:520px){.px{padding-left:24px!important;padding-right:24px!important}}</style></head><body style="margin:0;padding:0;background:#f3f0f4">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0f4"><tr><td align="center" style="padding:32px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:28px;overflow:hidden;border:1px solid #e9e5ea">' +
    '<tr><td bgcolor="#141217" style="background:#141217"><a href="' + site + '"><img src="' + site + '/img/email-header-2.png" width="600" alt="pretext" style="display:block;width:100%;height:auto;border:0;font-family:Georgia,serif;font-style:italic;font-size:34px;color:#ffffff"></a></td></tr>' +
    '<tr><td class="px" style="padding:40px 48px 44px">' + inner + '</td></tr></table>' +
    '<p style="margin:18px 0 0;font-size:12px;font-family:' + sans + ';color:#9a93a0">You\'re getting this because you signed the pact at <a href="' + site + '" style="color:#9a93a0">pretextwriting.com</a>.</p></td></tr></table></body></html>';
  const text = B.map(function (b) { return b[0] === 'p' ? b[1] : b[0] === 'btn' ? b[1] + ': ' + b[2] : b[1].map(function (t, i) { return (b[0] === 'ol' ? (i + 1) + '. ' : '- ') + t; }).join('\n'); }).concat('All my best,\nMax').join('\n\n');
  return { html: html, text: text };
}

/** Max's wording (his doc, 28 December). */
function matchEmail_(d) {
  const p = d.partner, g = d.group;
  const channel = g ? 'https://app.slack.com/client/T0CU3S6HYLB/' + GROUP_CHANNELS[g - 1] : '';
  const B = []; // ['p', text] | ['ol', [..]] | ['ul', [..]] | ['btn', label, href]
  B.push(['p', 'Hi ' + d.hi + ',']);
  if (p) {
    B.push(['p', 'You\u2019ve been matched with ' + p.name + '! ' + p.about + ' ' + p.first + ' is based in ' + p.country + ' and is aiming for ' + p.target + (p.target === 1 ? ' piece' : ' pieces') + ' a week.']);
    if (d.first) {
      B.push(['p', 'I\u2019ve picked you to send the first message, so please message ' + p.first + ' on Slack by the end of Wednesday. Their Slack name is ' + p.slack + '. If you can\u2019t find them there, email ' + p.email + '.']);
      B.push(['p', 'Please make it a proper introduction! I\u2019d include:']);
    } else {
      B.push(['p', 'I\u2019ve asked ' + p.first + ' to message you first, so you should hear from them on Slack by the end of Wednesday. If you don\u2019t, please message them yourself. Their Slack name is ' + p.slack + ', and their email is ' + p.email + ' if you can\u2019t find them there.']);
      B.push(['p', 'When you reply, please introduce yourself properly too! I\u2019d include:']);
    }
    B.push(['ol', ['Who you are and where you\u2019re based', 'Your experience in AI safety so far (or what got you interested if you\u2019re on the newer end!)',
      'What you\u2019re writing about and how many pieces you\u2019re aiming for each week', 'What kind of support or check-ins you\u2019d find most helpful', 'A fun fact or two about yourself :)']]);
    B.push(['p', 'After that, you\u2019ll message each other every day. At a minimum, that means two things:']);
    B.push(['ul', ['Send them your check-in: what you did that day (even if it\u2019s letting them know you\u2019re taking a rest day). You can absolutely copy the text from your Pretext check-in and send it to them.',
      'Reply to theirs. One line is totally fine. A response that acknowledges their check-in is the minimum, and offering a question or thought is encouraged!']]);
    B.push(['p', 'Each week, please also read at least one of their pieces properly and leave thoughtful comments.']);
    B.push(['p', 'If they go quiet for two days, check in with them. If it\u2019s been another two days and you still haven\u2019t heard anything, please reply to this email and I\u2019ll support you by checking in with them myself. If they don\u2019t reply, I\u2019ll match you with someone new :)']);
  }
  if (g) {
    B.push(['p', p
      ? 'You\u2019re also in Group ' + g + ' with about 15 other people. The groups each contain people writing about many different areas in AI safety. I\u2019m adding you to #group-' + g + ' on Slack. Please introduce yourself on there too (feel free to copy and paste your partner introduction!). From now on, post whatever you publish in that channel as well as in #published.'
      : 'You\u2019ve been matched into Group ' + g + ', with about 15 other people! The groups each contain people writing about many different areas in AI safety. I\u2019m adding you to #group-' + g + ' on Slack, so please introduce yourself there! From now on, post whatever you publish in that channel as well as in #published.']);
    B.push(['btn', 'Open #group-' + g, channel]);
    B.push(['p', 'Remember to read at least three posts from your group each week. On Sunday I\u2019ll ask which one you liked most, and you\u2019ll each post a short reflection on your week in the channel (I\u2019ll provide a short prompt for this).']);
  }
  const m = plainEmail_(B);
  return { subject: p ? 'Your partner is ' + p.name : 'You\u2019re in Group ' + g, html: m.html, text: m.text };
}

/** Sends nothing. Counts, problems and anything that looks unfinished. */
function matchEmailCheck() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')), l = matchPlan_(admin), log = admin.getSheetByName('Match emails sent');
  const odd = l.people.filter(function (d) { return /undefined|NaN|\[|\]|null|aI /.test(matchEmail_(d).text); }).map(function (d) { return d.email; });
  const n = function (f) { return l.people.filter(f).length; };
  Logger.log('People ' + l.people.length + ', with a partner ' + n(function (d) { return d.partner; }) + ', going first ' + n(function (d) { return d.partner && d.first; }) + ', in a group ' + n(function (d) { return d.group; }) +
    ', both ' + n(function (d) { return d.partner && d.group; }) + '. Problems: ' + (l.problems.join('; ') || 'none') + '. Odd text: ' + (odd.join(', ') || 'none') + '. Already sent: ' + (log ? Math.max(0, log.getLastRow() - 1) : 0) + '. Quota left: ' + MailApp.getRemainingDailyQuota());
}

/** One of each kind, to ORGANISER_EMAIL only. */
function sendMatchEmailTests() {
  const l = matchPlan_(SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'))).people, out = [];
  [function (d) { return d.partner && d.first && d.group; }, function (d) { return d.partner && !d.first && !d.group; }, function (d) { return !d.partner; }].forEach(function (f) {
    const d = l.filter(f)[0], m = matchEmail_(d);
    MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: '[Test, for ' + d.name + '] ' + m.subject, body: m.text, htmlBody: m.html, name: CONFIG.PROGRAM_NAME });
    out.push(d.name);
  });
  Logger.log('Tests sent to ' + CONFIG.ORGANISER_EMAIL + ' only: ' + out.join(', '));
}

/** The real send. Records each address in "Match emails sent", so nobody can get it twice. Stops if the plan has any problem. */
function sendMatchEmails() {
  const props = PropertiesService.getScriptProperties(), running = Number(props.getProperty('SENDING') || 0);
  if (running && Date.now() - running < 7 * 60 * 1000) { Logger.log('Another send is already running.'); return; }
  props.setProperty('SENDING', String(Date.now()));
  try {
    const t0 = Date.now(), admin = SpreadsheetApp.openById(props.getProperty('ADMIN_SS_ID')), l = matchPlan_(admin);
    if (l.problems.length || l.people.length !== 99) { Logger.log('Nothing sent. ' + l.people.length + ' people. ' + l.problems.join('; ')); return; }
    const log = ensureSheet_(admin, 'Match emails sent', ['Email', 'Sent', 'Subject']), done = {}, failed = [];
    log.getDataRange().getValues().slice(1).forEach(function (r) { done[String(r[0]).trim().toLowerCase()] = true; });
    let sent = 0, stopped = '';
    l.people.forEach(function (d) {
      if (stopped || done[d.email.toLowerCase()]) return;
      if (MailApp.getRemainingDailyQuota() < 10) { stopped = 'quota'; return; }
      if (Date.now() - t0 > 4.5 * 60 * 1000) { stopped = 'time, run it again'; return; }
      const m = matchEmail_(d);
      try { MailApp.sendEmail({ to: d.email, subject: m.subject, body: m.text, htmlBody: m.html, name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined }); }
      catch (e) { failed.push(d.email + ' (' + e.message + ')'); return; }
      log.appendRow([d.email, new Date(), m.subject]); SpreadsheetApp.flush(); sent++;
    });
    Logger.log('Sent ' + sent + '.' + (failed.length ? ' Failed: ' + failed.join(', ') + '.' : '') + (stopped ? ' Stopped: ' + stopped : ' All done.'));
  } finally { props.deleteProperty('SENDING'); }
}

// ------------------------------------------------------------------ NOT MATCHED EMAILS (29 December)
// Who gets one lives in the private admin sheet, tab "Not matched plan": Email, Checked in (yes/no), First name, Extra line.

function notMatchedPlan_(admin) {
  const v = admin.getSheetByName('Not matched plan').getDataRange().getValues().slice(1), on = {}, seen = {}, problems = [];
  admin.getSheetByName('Match plan').getDataRange().getValues().slice(1).forEach(function (r) { on[String(r[0]).trim().toLowerCase()] = true; });
  const L = matchList_(admin), code = {};
  L.people.forEach(function (x) { code[x.email] = x.token; });
  const people = v.filter(function (r) { return r[0]; }).map(function (r) {
    const d = { email: String(r[0]).trim(), token: code[String(r[0]).trim().toLowerCase()], started: String(r[1]) === 'yes', hi: String(r[2]).trim(), extra: String(r[3] || '').trim() }, e = d.email.toLowerCase();
    if (on[e]) problems.push(e + ': was matched');
    if (seen[e]) problems.push(e + ': twice'); seen[e] = true;
    if (!d.token) problems.push(e + ': no personal link');
    if (!d.hi || !/@/.test(e)) problems.push(e + ': missing name or email');
    return d;
  });
  return { people: people, problems: problems };
}

/** Max's wording (his doc, 29 December). */
function notMatchedEmail_(d) {
  const B = [['p', 'Hi ' + d.hi + ','],
    ['p', 'Thank you for filling in the matching form! ' + (d.started ? 'You only checked in a few times last week, so I haven\u2019t matched you this time.' : 'You haven\u2019t checked in yet, so I haven\u2019t matched you this time.')]];
  if (d.extra) B.push(['p', d.extra]);
  B.push(['p', 'I\u2019m doing another round on Monday 4 January. If you check in on at least four days this week (from the 29th December to 3rd January, rest days count!), you\u2019ll be in it if you just reply to this email and confirm that\u2019s something you\u2019d like! I still have your form answers, so you wouldn\u2019t need to re-fill anything out :)']);
  B.push(['btn', 'Check in for today', personalLink_(d.token)]);
  if (!d.started) B.push(['p', 'If something\u2019s getting in the way, or you\u2019re not sure how it all works, please just reply to this and I\u2019ll help!']);
  const m = plainEmail_(B);
  return { subject: 'Partners and groups', html: m.html, text: m.text };
}

/** Both kinds, to ORGANISER_EMAIL only. */
function sendNotMatchedTests() {
  [true, false].forEach(function (started) {
    const m = notMatchedEmail_({ hi: 'Max', started: started, extra: '', token: matchList_(SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'))).people.filter(function (x) { return x.email === CONFIG.ORGANISER_EMAIL.toLowerCase(); })[0].token });
    MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: '[Test, ' + (started ? '1 to 3 check-ins' : 'never checked in') + '] ' + m.subject, body: m.text, htmlBody: m.html, name: CONFIG.PROGRAM_NAME });
  });
  Logger.log('2 tests sent to ' + CONFIG.ORGANISER_EMAIL + ' only.');
}

// ------------------------------------------------------------------ STILL WRITING EMAIL (29 December)

/** Max's wording. For people who have checked in before but have missed at least three days in a row. */
function stillWritingEmail_(d) {
  const m = plainEmail_([['p', 'Hi ' + d.hi + ','],
    ['p', 'I\u2019m sending this email to people who have checked in before but have now missed at least three days in a row. I just want to check how things are going! Let me know if I can be of any support - I read and respond to all emails I get.'],
    ['p', 'If you would like to keep going, there\u2019s nothing to catch up on. It would just be carrying on with checking in.'],
    ['p', 'If you would like some additional help with accountability, I\u2019m also matching people with partners and groups for weeks 3 and 4. You\u2019d need to check in on at least four days between the 29th December and 3rd January and fill in this form:'],
    ['btn', 'Fill in the form', matchLink_(d.token)],
    ['p', 'I won\u2019t send you any more reminders after this. I hope you\u2019ll consider continuing to read and write and, more broadly, move forward with the goals you\u2019ve set yourself :)']]);
  return { subject: 'Still writing?', html: m.html, text: m.text };
}

/** To ORGANISER_EMAIL only, with the organiser's own form link. */
function sendStillWritingTest() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
  const me = matchList_(admin).people.filter(function (x) { return x.email === CONFIG.ORGANISER_EMAIL.toLowerCase(); })[0];
  const m = stillWritingEmail_({ hi: 'Max', token: me.token });
  MailApp.sendEmail({ to: CONFIG.ORGANISER_EMAIL, subject: '[Test] ' + m.subject, body: m.text, htmlBody: m.html, name: CONFIG.PROGRAM_NAME });
  Logger.log('1 test sent to ' + CONFIG.ORGANISER_EMAIL + ' only.');
}

// ------------------------------------------------------------------ SENDING THE TWO 29 DECEMBER EMAILS

/** Everyone who has checked in before, but not once from 26 December on (and has no rest days booked ahead).
 *  Leaves out anyone matched, anyone getting the not matched email, and the organiser. */
function stillWritingPlan_(admin) {
  const FROM = '2026-12-26', out = {}, days = {}, names = {};
  const col = function (tab) { const sh = admin.getSheetByName(tab); return sh ? sh.getDataRange().getValues().slice(1) : []; };
  col('Match plan').concat(col('Not matched plan')).forEach(function (r) { out[String(r[0]).trim().toLowerCase()] = true; });
  out[CONFIG.ORGANISER_EMAIL.toLowerCase()] = true;
  col('First names').forEach(function (r) { names[String(r[0]).trim().toLowerCase()] = String(r[1]).trim(); });
  const add = function (e, d) { (days[e] = days[e] || []).push(d); };
  readLog_(admin).forEach(function (e) { if (e.status === 'writing' || e.status === 'rest') add(e.email, e.date); });
  buildModel_(admin, admin.getSpreadsheetTimeZone()).people.forEach(function (x) { Object.keys(x.days).forEach(function (d) { add(x.email.toLowerCase(), d); }); });
  const people = matchList_(admin).people.filter(function (x) {
    const d = days[x.email];
    return !out[x.email] && d && d.some(function (k) { return k < FROM; }) && !d.some(function (k) { return k >= FROM; });
  }).map(function (x) {
    const f = names[x.email] || x.name.split(/\s+/)[0];
    return { email: x.email, token: x.token, hi: f.charAt(0).toUpperCase() + f.slice(1) };
  });
  return { people: people, problems: people.length < 40 || people.length > 70 ? ['unexpected number: ' + people.length] : [] };
}

/** Sends nothing. Shows who would get each email. */
function december29Check() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID'));
  [['Not matched', notMatchedPlan_(admin), notMatchedEmail_], ['Still writing', stillWritingPlan_(admin), stillWritingEmail_]].forEach(function (k) {
    const l = k[1], odd = l.people.filter(function (d) { return /undefined|NaN|null|\[|\]/.test(k[2](d).text); });
    Logger.log(k[0] + ': ' + l.people.length + ' people. Problems: ' + (l.problems.join('; ') || 'none') + '. Odd text: ' + (odd.length || 'none') + '. Names: ' + l.people.map(function (d) { return d.hi; }).join(', '));
  });
  Logger.log('Quota left: ' + MailApp.getRemainingDailyQuota());
}

/** Sends to a list once each, recording every address in the tab. True if it ran out of time and needs another go. */
function sendOnce_(admin, tab, l, make) {
  const props = PropertiesService.getScriptProperties(), running = Number(props.getProperty('SENDING') || 0);
  if (running && Date.now() - running < 7 * 60 * 1000) { Logger.log('Another send is already running.'); return false; }
  props.setProperty('SENDING', String(Date.now()));
  try {
    const t0 = Date.now(), log = ensureSheet_(admin, tab, ['Email', 'Sent', 'Subject']), done = {}, failed = [];
    log.getDataRange().getValues().slice(1).forEach(function (r) { done[String(r[0]).trim().toLowerCase()] = true; });
    let sent = 0, stopped = '';
    l.people.forEach(function (d) {
      if (stopped || done[d.email.toLowerCase()]) return;
      if (MailApp.getRemainingDailyQuota() < 10) { stopped = 'quota'; return; }
      if (Date.now() - t0 > 4.5 * 60 * 1000) { stopped = 'time'; return; }
      const m = make(d);
      try { MailApp.sendEmail({ to: d.email, subject: m.subject, body: m.text, htmlBody: m.html, name: CONFIG.PROGRAM_NAME, replyTo: CONFIG.ORGANISER_EMAIL || undefined }); }
      catch (e) { failed.push(d.email + ' (' + e.message + ')'); return; }
      log.appendRow([d.email, new Date(), m.subject]); SpreadsheetApp.flush(); sent++;
    });
    Logger.log('Sent ' + sent + '.' + (failed.length ? ' Failed: ' + failed.join(', ') + '.' : '') + (stopped ? ' Stopped: ' + stopped + '.' : ' All done.'));
    return stopped === 'time';
  } finally { props.deleteProperty('SENDING'); }
}

/** The real not matched send. */
function sendNotMatchedEmails() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')), l = notMatchedPlan_(admin);
  if (l.problems.length || l.people.length !== 29) { Logger.log('Nothing sent. ' + l.people.length + ' people. ' + l.problems.join('; ')); return; }
  sendOnce_(admin, 'Not matched emails sent', l, notMatchedEmail_);
}

/** The real Still writing send. Works the list out afresh, so anyone who checks in before then is left out. */
function sendStillWritingEmails() {
  const now = Date.now();
  if (now < Date.parse('2026-12-29T20:00:00Z') || now > Date.parse('2026-12-30T08:00:00Z')) { Logger.log('Nothing sent. Only runs between 8pm on 29 December and 8am on 30 December.'); return; }
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')), l = stillWritingPlan_(admin);
  if (l.problems.length) { Logger.log('Nothing sent. ' + l.problems.join('; ')); return; }
  if (sendOnce_(admin, 'Still writing emails sent', l, stillWritingEmail_)) ScriptApp.newTrigger('sendStillWritingEmails').timeBased().after(60 * 1000).create();
}

/** Tonight at 20:15 London. Running this again replaces the earlier one. */
function scheduleStillWriting() {
  cancelStillWriting();
  ScriptApp.newTrigger('sendStillWritingEmails').timeBased().at(new Date('2026-12-29T20:15:00Z')).create();
  Logger.log('Still writing scheduled for 20:15 London. Triggers now: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '));
}

function cancelStillWriting() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendStillWritingEmails') ScriptApp.deleteTrigger(t); });
}

// ------------------------------------------------------------------ INFORMAL PAIRS (friends who asked to work together)
// Who they are lives in the private admin sheet, tab "Informal pairs" (Email, Partner, First), never in this file.

function informalPlan_(admin) {
  const rows = function (tab) { const sh = admin.getSheetByName(tab); return sh ? sh.getDataRange().getValues().slice(1) : []; };
  const S = {}, problems = [];
  rows('Signups').forEach(function (r) { S[String(r[2]).trim().toLowerCase()] = { name: String(r[1]).trim(), target: Number(r[6]) || 0 }; });
  const people = rows('Informal pairs').filter(function (r) { return r[0]; }).map(function (r) {
    const e = String(r[0]).trim().toLowerCase(), q = String(r[1]).trim().toLowerCase();
    if (!S[e] || !S[q] || !S[q].target) { problems.push(e + ': not found'); return null; }
    return { email: e, hi: S[e].name.split(/\s+/)[0], first: String(r[2]).trim() === 'yes', partner: { name: S[q].name, first: S[q].name.split(/\s+/)[0], target: S[q].target } };
  }).filter(Boolean);
  return { people: people, problems: problems };
}

/** Max's wording, 30 December. */
function informalEmail_(d) {
  const p = d.partner, aim = p.first + ' is aiming for ' + p.target + (p.target === 1 ? ' piece' : ' pieces') + ' a week. ';
  const m = plainEmail_([
    ['p', 'Hi ' + d.hi + ','],
    ['p', 'You\u2019ve been matched with ' + p.name + '! This is not an official pairing. I just want to informally pair you guys up so you can have the information, given you\u2019ve spoken about working together :) Don\u2019t feel obliged to follow the standards stated below - I just provide them in case they are helpful pointers (as they are the obligations of the official pairs).'],
    ['p', aim + (d.first
      ? 'I\u2019ve picked you to send the first message, so please message ' + p.first + ' by the end of Friday. I\u2019d include:'
      : 'I\u2019ve asked ' + p.first + ' to message you first, so you should hear from them by the end of Friday. If you don\u2019t, please message them yourself. When you reply, I\u2019d include:')],
    ['ol', ['What you\u2019re writing about and how many pieces you\u2019re aiming for each week', 'What kind of support or check-ins you\u2019d find most helpful']],
    ['p', 'After that, you\u2019ll message each other every day. At a minimum, that means two things:'],
    ['ul', ['Send them your check-in: what you did that day (even if it\u2019s letting them know you\u2019re taking a rest day). You can absolutely copy the text from your Pretext check-in and send it to them.',
      'Reply to theirs. One line is totally fine. A response that acknowledges their check-in is the minimum, and offering a question or thought is encouraged!']],
    ['p', 'Each week, please also read at least one of their pieces properly and leave thoughtful comments.'],
    ['p', 'If they go quiet for two days, check in with them. If it\u2019s been another two days and you still haven\u2019t heard anything, please reply to this email and I\u2019ll support you by checking in with them myself.']]);
  return { subject: 'Your partner is ' + p.name, html: m.html, text: m.text };
}

/** Sends nothing. Shows each email in full. */
function informalCheck() {
  const l = informalPlan_(SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')));
  Logger.log('Problems: ' + (l.problems.join('; ') || 'none'));
  l.people.forEach(function (d) { const m = informalEmail_(d); Logger.log('TO ' + d.email + ' | ' + m.subject + '\n' + m.text); });
}

/** The real send, once per address. */
function sendInformalPairs() {
  const admin = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('ADMIN_SS_ID')), l = informalPlan_(admin);
  if (l.problems.length || l.people.length !== 2) { Logger.log('Nothing sent. ' + l.people.length + ' people. ' + l.problems.join('; ')); return; }
  sendOnce_(admin, 'Informal emails sent', l, informalEmail_);
}

// ------------------------------------------------------------------ STATS

/** Rebuild now, one at a time. If one is already running, that run goes round again, so the latest save is always included.
 *  Uses the cache rather than the script lock, so people saving are never kept waiting. The 15-minute rebuild is the backup. */
function refresh_() {
  const cache = CacheService.getScriptCache();
  cache.put('rebuild_want', Utilities.getUuid(), 600);
  if (cache.get('rebuild_busy')) return { ok: true, queued: true };
  cache.put('rebuild_busy', '1', 90);
  try {
    for (let i = 0; i < 4; i++) {
      const want = cache.get('rebuild_want');
      rebuild();
      if (cache.get('rebuild_want') === want) break;
      cache.put('rebuild_busy', '1', 90);
    }
  } finally { cache.remove('rebuild_busy'); }
  return { ok: true };
}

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
        curWeek >= 0 ? x.weekPieces[curWeek] : 0, latest ? latest.title : '', latest ? latest.url : '', latest ? latest.date : '']
        .concat(x.weekPieces.slice(0, CONFIG.WEEKS));
    });
  const weekCols = []; for (let w = 1; w <= CONFIG.WEEKS; w++) weekCols.push('W' + w);
  writeTable_(pub, 'People', ['Name', 'Blog', 'Floor', 'Target', 'Stretch', 'Pieces', 'Words', 'Comments',
    'CheckinDays', 'Streak', 'ThisWeekPieces', 'LatestTitle', 'LatestUrl', 'LatestDate'].concat(weekCols), peopleRows);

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
    const x = byEmail[email];
    const date = checkinDate_(checkins, r, x ? x.tz : '', tz);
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
    const urls = (String(checkins.get(r, 'Post link') || '') + '\n' + String(checkins.get(r, LINKS_Q) || ''))
      .match(/https?:\/\/[^\s<>"]+/g) || [];
    const words = toNum_(checkins.get(r, 'Word count'));
    let longLeft = String(checkins.get(r, LONG_Q) || '') !== '' || words >= CONFIG.LONG_PIECE_WORDS ? 1 : 0;
    longLeft += toNum_(checkins.get(r, LONG_COUNT_Q));
    addPosts_(x, w, date, urls, longLeft, words, String(checkins.get(r, 'Post title') || ''));
    x.comments += String(checkins.get(r, 'Comment links') || '').split(/\s+/).filter(function (s) { return /^https?:\/\//.test(s); }).length;
  });

  // Check-ins and rest days from the calendar page (pretextwriting.com/me)
  readLog_(admin).forEach(function (e) {
    const x = byEmail[e.email];
    if (x && e.status === 'on') { (x.onDays = x.onDays || {})[e.date] = true; return; }
    if (!x || (e.status !== 'writing' && e.status !== 'rest')) return;
    const di = dayIndex_(e.date);
    if (di < 0 || di >= totalDays) return;
    markDay_(x, di, todayIdx);
    if (e.status === 'writing') addPosts_(x, Math.floor(di / 7), e.date, e.links, e.long, 0, '');
  });

  const people = Object.keys(byEmail).map(function (k) { return byEmail[k]; });
  people.forEach(function (x) {
    (CONFIG.FREE_DAYS || []).forEach(function (fd) { if (!(x.onDays && x.onDays[fd])) markDay_(x, dayIndex_(fd), todayIdx); });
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

function addPosts_(x, w, date, urls, longN, words, title) {
  let longLeft = longN || 0;
  (urls || []).forEach(function (raw) {
    const url = String(raw).replace(/[).,;]+$/, '');
    if (!url || x.urls[url]) return;
    x.urls[url] = true;
    const credit = longLeft > 0 ? 2 : 1;
    if (longLeft > 0) longLeft--;
    x.pieces += credit;
    x.weekPieces[w] += credit;
    x.words += Math.min(words || 0, CONFIG.WORD_CAP_PER_PIECE);
    x.posts.push({ date: date, title: title || url, url: url, words: words || 0 });
  });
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
  const all = [header].concat(rows).map(function (r) {
    return r.map(function (c) { return c === null || c === undefined ? '' : String(c); });
  });
  const rng = sh.getRange(1, 1, all.length, header.length);
  rng.setNumberFormat('@');
  rng.setValues(all);   // write over the old rows, then clear any left below, so readers never see an empty sheet
  const extra = sh.getLastRow() - all.length;
  if (extra > 0) sh.getRange(all.length + 1, 1, extra, sh.getLastColumn()).clearContent();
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
