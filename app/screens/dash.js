// app/screens/dash.js — לוח הבקרה: קריאה בלבד, והכל נגזר מהתשלומים
import { esc, methodIcon, receiptHTML } from '../../core/ui.js';
import { stIcon } from '../../core/icons.js';
import { bar } from '../../core/chart.js';
import { pendTag } from '../../core/sync.js';
import { APP_FIRST_MONTH, STAGES } from '../constants.js';
import { bonusHTML, bonusOf, cheerLevel } from '../cheer.js';
import { stageCls } from '../motion.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { flowHTML } from '../debt.js';
import { dueCls } from './tasks.js';
import { donorName, emptyBox, gSortGroups, gSortTxns, ils, initials, monthAmount, monthLabel, monthTxnsInit,
         assigneeNames, pendRowKey, pledgeById, shiftMonth, sum, targetBonus, targetDefault, txnSoLabel, txnWhen } from '../domain.js';

// הסף בהודעת המומנטום הוא «גדול או שווה» — «גדול» משנה בשקט את ההודעה בקצה הטווח.
function momentumMsg(pct) {
  if (pct >= 75) return momentumHTML('medal1', 'כמעט שם — דחיפה אחרונה!');
  if (pct >= 50) return momentumHTML('medal2', 'מעל המחצית — ממשיכים!');
  if (pct >= 25) return momentumHTML('medal3', 'רבע דרך — מומנטום!');
  return momentumHTML('star', 'מתחילים!');
}
function momentumHTML(ic, text) { return stIcon(icon(ic)) + esc(text); }

// מד בחצי עיגול שמתמלא מימין לשמאל, כיוון הקריאה; במרכזו הנגבה בלבד, בצבע שלב ההתקדמות.
// מעל 100% הקשת נשארת מלאה.
var GAUGE_LEN = Math.PI * 170;
function gaugeHTML(collected, pct) {
  var fill = GAUGE_LEN * Math.max(0, Math.min(100, pct)) / 100;
  var arc = 'M370,200 A170,170 0 0 0 30,200';
  return '<div class="gauge">' +
    '<svg viewBox="0 0 400 220" aria-hidden="true">' +
      '<path class="bg" d="' + arc + '"></path>' +
      (fill > 0 ? '<path class="fg" d="' + arc + '" stroke-dasharray="' + fill.toFixed(1) + ' ' + GAUGE_LEN.toFixed(1) + '"></path>' : '') +
    '</svg>' +
    '<b class="gauge-val ' + stageCls(pct) + '" data-v="' + collected + '" data-pct="' + pct + '">' + ils(collected) + '</b>' +
  '</div>';
}

// שורה ברשימה שליד המד — אייקון בעיגול, התווית מעל והערך מתחתיה.
function gStat(ic, lab, val) {
  return '<div><span class="g-ic">' + icon(ic) + '</span><span class="g-txt"><dt>' + esc(lab) + '</dt><dd>' + esc(val) + '</dd></span></div>';
}

// הסעיף והשגריר של תשלום — מההתחייבות שהוא נזקף אליה; התשלום עצמו אינו נושא אותם.
function groupBy(list, pick, fallback) {
  var map = {}, order = [];
  list.forEach(function (t) {
    var k = String(pick(t) || '').trim() || fallback;
    if (!map[k]) { map[k] = { key: k, total: 0, count: 0 }; order.push(k); }
    map[k].total += monthAmount(t);
    map[k].count++;
  });
  return gSortGroups(order.map(function (k) { return map[k]; }));
}

function pledgeField(t, f) { var p = pledgeById(t.pledge_client_id); return p ? p[f] : ''; }

// אייקון לסעיף — לפי מילה בשם, כמו אמצעי התשלום; סעיף שאינו מוכר — תגית.
var SECTION_ICONS = [[/מגבי/, 'megaphone'], [/גבי/, 'coins'], [/פרויקט/, 'building'], [/תרומ/, 'heart'],
  [/ריהוט|כלים/, 'chair'], [/פרנס|תאריכ|שיעור/, 'calendar'], [/הוראו?ת קבע|הו״ק/, 'repeat']];
function sectionIcon(name) {
  for (var i = 0; i < SECTION_ICONS.length; i++) if (SECTION_ICONS[i][0].test(name || '')) return SECTION_ICONS[i][1];
  return 'tag';
}

// האדם — ראשי התיבות בעיגול, כמו בכרטיסים; ו«ללא שגריר» — דמות
var NO_AMB = 'ללא שגריר';
function whoMark(name) { return name === NO_AMB ? icon('user') : '<b class="lc">' + esc(initials(name)) + '</b>'; }

// שורה רזה אחת: אייקון · שם · פס · אחוז · סכום — עמודות משותפות, והפסים מתחילים ונגמרים באותו קו.
function breakdownHTML(rows, total, mark) {
  if (!rows.length) return emptyBox('dash', 'אין עדיין תשלומים בחודש זה');
  return '<div class="brk">' + rows.map(function (r) {
    var share = total > 0 ? r.total / total * 100 : 0;
    return '<div class="brk-row"><span class="brk-lab">' +
      '<span class="brk-ic">' + mark(r.key) + '</span>' +
      '<b>' + esc(r.key) + '</b></span>' +
      '<span class="brk-bar">' + bar(share.toFixed(1)) + '</span>' +
      '<span class="brk-pct nb">' + share.toFixed(0) + '%</span>' +
      '<b class="brk-val">' + ils(r.total) + '</b></div>';
  }).join('') + '</div>';
}

// המשימות בעבודה — אריח לכל אחראי: העיגול והשם, המספר, ומה דחוף — מה שעבר זמנו ומה שמועדו בשבוע הקרוב; מנותב למסך המשימות.
function tasksHTML() {
  var st = STAGES[0].id;
  return '<div class="who-grid">' + assigneeNames().map(function (who) {
    var list = state.tasks.filter(function (t) { return t.assignee === who && t.stage === st; });
    var cnt = function (c) { return list.filter(function (t) { return dueCls(t.due_date) === c; }).length; }, late = cnt(' late'), soon = cnt(' soon');
    return '<button class="who-card" data-act="dash-who" data-who="' + esc(who) + '">' +
      '<span class="who-hd"><span class="brk-ic">' + whoMark(who) + '</span><b>' + esc(who) + '</b></span>' +
      '<span class="who-total" aria-label="' + list.length + ' משימות ' + esc(st) + '">' + list.length + '</span>' +
      '<span class="who-due">' + (late ? '<span class="late">' + late + ' באיחור</span>' : '') + (soon ? '<span class="soon">' + soon + ' השבוע</span>' : '') +
        (late || soon ? '' : '<span>אין דחופות</span>') + '</span></button>';
  }).join('') + '</div>';
}

function viewDash() {
  var m = state.month;
  var txns = monthTxnsInit(m);
  var collected = sum(txns, monthAmount);
  var target = targetDefault();
  var remaining = Math.max(0, target - collected);
  var pct = target > 0 ? collected / target * 100 : 0;
  var goal = targetBonus(), bon = bonusOf(collected, target, goal);
  cheerLevel(collected, target, goal);

  var h = '<section class="card">' +
    '<div class="monthnav">' +
      '<button class="btn ghost sm ic" data-act="month" data-d="-1" aria-label="חודש קודם"' + (m <= APP_FIRST_MONTH ? ' disabled' : '') + '>' + icon('prev') + '</button>' +
      '<b>' + esc(monthLabel(m)) + '</b>' +
      '<button class="btn ghost sm ic" data-act="month" data-d="1" aria-label="חודש הבא">' + icon('next') + '</button>' +
    '</div>' +
    '<div class="gauge-row' + (bon ? ' has-bonus' : '') + '">' +
      (bon ? '<div class="g-pair">' + gaugeHTML(collected, pct) + bonusHTML(bon) + '</div>' : gaugeHTML(collected, target > 0 ? pct : 0)) +
      '<dl class="g-list">' +
        gStat('dash', 'אחוזים', target > 0 ? Math.round(pct) + '%' : '—') +
        gStat('target', 'יעד', target > 0 ? ils(target) : 'לא הוגדר') +
        (bon ? gStat('wait', 'נותר לבונוס', ils(Math.max(0, bon.goal - bon.got)))
          : gStat('wait', 'סכום שנותר', target > 0 ? ils(remaining) : '—')) +
        gStat('cash', 'מספר תשלומים', String(txns.length)) +
      '</dl>' +
    '</div>' +
    // הבאנר — עד היעד בלבד; משעמדנו בו הסכום הירוק והמדחום אומרים הכל
    (pct >= 100 ? '' : '<div class="momentum">' + momentumMsg(target > 0 ? pct : 0) + '</div>') +
  '</section>';

  h += flowHTML(m);

  h += '<div class="grid2">' +
    '<section class="card"><h2>פילוח סעיפים</h2>' +
      breakdownHTML(groupBy(txns, function (t) { return pledgeField(t, 'section'); }, 'ללא סעיף'), collected, function (k) { return icon(sectionIcon(k)); }) +
    '</section>' +
    '<section class="card"><h2>פילוח שגרירים</h2>' +
      breakdownHTML(groupBy(txns, function (t) { return pledgeField(t, 'ambassador'); }, NO_AMB), collected, whoMark) +
    '</section>' +
  '</div>';

  h += '<section class="card"><h2>משימות בעבודה</h2>' + tasksHTML() + '</section>';

  // תשלום שלא סומן «סליקה בפועל» — שקוף מעט; הוא נספר בנגבה כמו כל תשלום.
  // שלושה אחרונים, והשאר בלחיצה — הרשימה המלאה ארוכה מדי לראש הלוח.
  var list = gSortTxns(txns), shown = state.dashPayAll ? list : list.slice(0, 3);
  h += '<section class="card"><h2>תשלומי החודש<span class="cnt">' + list.length + '</span></h2>';
  if (!list.length) h += emptyBox('dash', 'אין עדיין תשלומים בחודש זה');
  else {
    // «קבלה» — רכיב הליבה: קבוצה לכל יום (התאריך של התשלום, ובלעדיו החודש); מה שטרם נסלק — מקווקו והסכום אפור.
    h += receiptHTML(shown.map(function (t) {
      var p = pledgeById(t.pledge_client_id);
      return { date: t.txn_date || t.txn_month, dateText: txnWhen(t), n: Math.round(monthAmount(t)), method: t.method || '', ico: icon(methodIcon(t.method)),
        who: esc(donorName(t.donor_client_id)) + pendTag(pendRowKey('g_txns', t.client_id)),
        sub: esc((p && (p.pledge_type || p.section)) || '—') + (txnSoLabel(t) ? ' · ' + esc(txnSoLabel(t)) : ''),
        tag: t.cleared ? '' : '<span class="rc-tag">טרם נסלק</span>', muted: !t.cleared, act: 'card-go', id: t.donor_client_id };
    }));
  }
  if (list.length > 3) h += '<button class="btn ghost pay-more" data-act="dash-pay-all" aria-expanded="' + (state.dashPayAll ? 'true' : 'false') + '">' +
    (state.dashPayAll ? 'הצג פחות' + icon('up') : 'הצג את כל ' + list.length + ' התשלומים' + icon('down')) + '</button>';
  h += '</section>';
  return h;
}

export { viewDash };
