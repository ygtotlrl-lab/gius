// app/domain.js — הסנכרון, הכתיבה המקומית, הנגזרות ורכיבי הממשק
import { hebDate, hebDayLabel, hebNext } from '../core/hebrew.js';
import { DAY_MONTHS, dayAdd, dayNoon, dayToday, sortCompare } from '../core/util.js';
import { PL_STAMP_KEY, _rowsPaged, ctxEpoch, ctxStale, errToast, idEq, mergeCore,
         newClientId, pendAll, pendClearMany, pendHas, pendMark, pendMarkMany, pendRender,
         pullStale, pushDirty, schedulePush, tombInherit, tombKill } from '../core/sync.js';
import { MSG_LS_FULL } from '../core/storage.js';
import { MIRROR, mirrorSave } from '../core/mirror.js';
import { logAction } from '../core/log.js';
import { comboDef, comboHTML, comboSet, esc, lookupList, methodGridHTML, methodIcon, pullRender, shellBare, toast } from '../core/ui.js';
import { DONOR_NEW_LABEL, DONOR_NO_PHONE, EPS, KV_TABLE, LISTS, LOAN_STATUSES,
         METHOD_SO, PAY_OTHER, MSG_DONOR_CREATED, MSG_NEED_NAME, STAGES, TABLES } from './constants.js';
import { S, shell, state } from './state.js';
import { icon } from './icons.js';

// ── סימוני ממתין ──
// אין תור — האישור מגיע מ-pendClear על upsert מוצלח ומ-pendReconcile אחרי משיכה שהצליחה.
function pendRowKey(table, id) { return table + ':' + id; }

// ── עוזרים כלליים ──
function $(sel, root) { return (root || document).querySelector(sel); }

function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
  return isFinite(n) ? n : 0;
}

function sum(arr, pick) {
  var t = 0;
  for (var i = 0; i < arr.length; i++) t += num(pick ? pick(arr[i]) : arr[i]);
  return t;
}

// המעצב נוצר פעם אחת — ils נקראת עשרות פעמים בכל רינדור, ובניית NumberFormat יקרה מהעיצוב עצמו.
var ilsFmt = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 });

function ils(n) { return ilsFmt.format(Math.round(num(n))); }

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function nowISO() { return new Date().toISOString(); }

function monthKeyOf(iso) { return String(iso || '').slice(0, 7); }

// מחזיר dd.mm.yyyy לועזי — ואינו מנוע התאריך העברי.
function dmyDate(iso) {
  if (!iso) return '—';
  var p = String(iso).slice(0, 10).split('-');
  if (p.length !== 3) return String(iso);
  return p[2] + '.' + p[1] + '.' + p[0];
}

function monthLabel(m) {
  var p = String(m || '').split('-');
  if (p.length !== 2) return String(m || '');
  return (DAY_MONTHS[+p[1] - 1] || '') + ' ' + p[0];
}

function shiftMonth(m, delta) {
  // חשבון חודשים ולא תאריך: הדשבורד קורא לה אלפי פעמים בכל ציור
  var n = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + delta;
  return Math.floor(n / 12) + '-' + pad2(n % 12 + 1);
}

function initials(name) {
  var parts = String(name || '?').trim().split(/\s+/);
  return (parts[0] || '?').charAt(0) + (parts[1] ? parts[1].charAt(0) : '');
}

// ── המיונים — פונקציה אחת לכל סוג רשומות ──
function bySort(a, b) {
  return ((+a.sort || 0) - (+b.sort || 0)) || sortCompare(String(a.created_at || ''), String(b.created_at || ''));
}

// כרטיסים — לפי הסכום שנותר לגבות, מהגבוה (ברירת המחדל; הוא המספר שעל האריח), לפי א״ב, או לפי שגריר
// ובתוכו לפי הנותר; בכל שוויון — א״ב. כרטיס בלי שגריר בסוף מיון השגרירים.
// התאריך הקרוב של כרטיס — יום ההולדת והתאריכים הנוספים, לפי הלוח העברי, מהיום ואילך (hebNext של הליבה)
var DONOR_DATE_KINDS = { family: 'יום הולדת במשפחה', yahrzeit: 'יארצייט', wed: 'יום נישואין', other: 'תאריך' };
// תאריך נוסף (`g_dates`) — רשומה אחת, גם כשהוא של כמה כרטיסים (`donor_ids`): כך הוא מוצג ומתעדכן בכולם, ואינו נספר פעמיים
function datesOf(donorId) {
  return state.dates.filter(function (x) { return (x.donor_ids || []).indexOf(donorId) >= 0; })
    .sort(function (a, b) { return sortCompare(String(a.created_at || ''), String(b.created_at || '')) || sortCompare(a.client_id, b.client_id); });
}
// סדר התצוגה בכרטיס ובטופס שלו — לפי הלוח העברי: החודש הנוכחי ראשון (גם ימים שבו שכבר עברו), אחריו אחד־עשר החודשים הבאים, ובכל חודש לפי היום
function datesByMonth(donorId) {
  var from = dayNoon(dayAdd(dayToday(), 1 - (hebDate(dayNoon(dayToday())).day || 1)));
  return datesOf(donorId).map(function (x) { return [hebNext(x.ddate, from) || '9999', x]; })
    .sort(function (a, b) { return sortCompare(a[0], b[0]); }).map(function (p) { return p[1]; });
}
function dateById(id) { return state.dates.filter(function (x) { return x.client_id === id; })[0] || null; }
// הכרטיסים האחרים שהתאריך משותף איתם
function dateOthers(x, donorId) {
  return (x.donor_ids || []).filter(function (id) { return id !== donorId; }).map(donorById).filter(Boolean);
}
// הסרת כרטיס מתאריך — מהכרטיס הזה בלבד; תאריך שלא נשאר לו כרטיס נמחק
function dateUnlink(x, donorId) {
  var ids = (x.donor_ids || []).filter(function (id) { return id !== donorId && donorById(id); });
  return ids.length ? update('g_dates', x.client_id, { donor_ids: ids }) : softDelete('g_dates', x.client_id);
}
function donorNextDate(d) {
  var best = null;
  var take = function (src, label) {
    var n = hebNext(src);
    if (n && (!best || n < best.iso)) best = { iso: n, label: label };
  };
  if (d.birth_date) take(d.birth_date, 'יום הולדת');
  datesOf(d.client_id).forEach(function (x) {
    if (x.ddate) take(x.ddate, x.label || DONOR_DATE_KINDS[x.kind] || DONOR_DATE_KINDS.other);
  });
  if (best) { var h = hebDate(new Date(best.iso + 'T12:00:00')); best.heb = h.ok ? hebDayLabel(h.day) + ' ' + h.monthName : ''; best.month = h.ok ? h.monthName + ' ' + h.yearLabelFull : ''; }
  return best;
}
function gSortDonors(list, mode) {
  if (mode === 'date') {
    var nx = {};
    var next = function (d) { return nx[d.client_id] !== undefined ? nx[d.client_id] : (nx[d.client_id] = donorNextDate(d)); };
    return list.filter(function (d) { return next(d); }).sort(function (a, b) {
      var x = next(a), y = next(b);
      if (!x !== !y) return x ? -1 : 1;
      if (x && y && x.iso !== y.iso) return x.iso < y.iso ? -1 : 1;
      return sortCompare(a.name || '', b.name || '');
    });
  }
  var tot = {};
  var total = function (d) { return tot[d.client_id] != null ? tot[d.client_id] : (tot[d.client_id] = donorLeft(d.client_id)); };
  return list.slice().sort(function (a, b) {
    if (mode === 'amb') {
      var aa = a.ambassador || '', ba = b.ambassador || '';
      if (!aa !== !ba) return aa ? -1 : 1;
      var c = sortCompare(aa, ba);
      if (c) return c;
    }
    if (mode !== 'abc') {
      var d = total(b) - total(a);
      if (Math.abs(d) > EPS) return d;
    }
    return sortCompare(a.name || '', b.name || '');
  });
}

// שמות — בסדר הא״ב.
function gSortNames(list) {
  return list.slice().sort(function (a, b) { return sortCompare(a, b); });
}

// תשלומים — החדש ראשון.
// תשלומים — החודש והתאריך מהחדש; בתוך יום — זמן הרישום, האחרון למעלה (`created_at`), ובשוויון (רישום בבת אחת) — שם הכרטיס א״ב.
function gSortTxns(list) {
  return list.slice().sort(function (a, b) {
    return sortCompare(b.txn_month || '', a.txn_month || '') || sortCompare(b.txn_date || '', a.txn_date || '') ||
           sortCompare(String(b.created_at || ''), String(a.created_at || '')) ||
           sortCompare(donorName(a.donor_client_id), donorName(b.donor_client_id));
  });
}

// התחייבויות בכרטיס — לפי התאריך (`created_at`), מהחדש; בשוויון — הסכום, מהגבוה.
function gSortPledges(list) {
  return list.slice().sort(function (a, b) {
    return sortCompare(String(b.created_at || ''), String(a.created_at || '')) || ((+b.amount || 0) - (+a.amount || 0));
  });
}

// שורות תכנית — הרלוונטיות למעלה בסדר הרישום, ו«לא רלוונטי» למטה.
// תכנית — קבוצה לכל שגריר (איש הקשר) בסדר הא״ב, ו«ללא שגריר» בסוף; בתוך הקבוצה — «לא רלוונטי» למטה,
// והשאר לפי שם הכרטיס בסדר הא״ב.
function gSortPlan(list) {
  return list.slice().sort(function (a, b) {
    var aa = a.ambassador || '', ba = b.ambassador || '';
    if (!aa !== !ba) return aa ? -1 : 1;
    return sortCompare(aa, ba) || ((a.irrelevant ? 1 : 0) - (b.irrelevant ? 1 : 0)) ||
      sortCompare(donorName(a.donor_client_id) || '', donorName(b.donor_client_id) || '') || bySort(a, b);
  });
}

// משימות — המסומנות כעדיפות בראש, וכל קבוצה באותו סדר: הסוג (התחום, בסדר הרשימה שבהגדרות; בלי סוג — בסוף),
// השלב (בעבודה · הושלם · לא רלוונטי), ואז א״ב של שם המשימה; בשוויון — בסדר הרישום.
function gSortTasks(list) {
  var doms = lookupLabels('domain');
  var di = function (t) { var i = t.domain ? doms.indexOf(t.domain) : -1; return i < 0 ? (t.domain ? doms.length : doms.length + 1) : i; };
  var si = function (t) { for (var i = 0; i < STAGES.length; i++) if (STAGES[i].id === t.stage) return i; return STAGES.length; };
  return list.slice().sort(function (a, b) {
    return ((b.starred ? 1 : 0) - (a.starred ? 1 : 0)) ||
      (di(a) - di(b)) || sortCompare(a.domain || '', b.domain || '') || (si(a) - si(b)) ||
      sortCompare(a.title || '', b.title || '') || bySort(a, b);
  });
}

// פתקים והוצאות — בסדר שנקבע, ובשוויון בסדר הרישום.

function gSortNotes(list) { return list.slice().sort(bySort); }

function gSortBudget(list) { return list.slice().sort(bySort); }

function gSortEvents(list) { return list.slice().sort(bySort); }

// תנועות בהלוואה — בסדר ההוספה.
function gSortLoanMoves(list) { return list.slice().sort(bySort); }

// ── הלוואות — החישוב (המסך והדשבורד); אף סכום אינו נשמר ──
function loanCurMonth() { return dayToday().slice(0, 7); }
// לפי הלוואה, פעם אחת לכל טעינה של המצב: הדשבורד שואל על כל הלוואה בכל חודש, וסינון חוזר של כל התנועות האט את הציור
var _mvBy = { src: null, map: {} };
function loanMovesOf(id) {
  if (_mvBy.src !== state.loanMoves) {
    _mvBy = { src: state.loanMoves, map: {} };
    state.loanMoves.forEach(function (m) { (_mvBy.map[m.loan_client_id] = _mvBy.map[m.loan_client_id] || []).push(m); });
    Object.keys(_mvBy.map).forEach(function (k) { _mvBy.map[k] = gSortLoanMoves(_mvBy.map[k]); });
  }
  return _mvBy.map[id] || [];
}
function loanMoveMonth(mv) { return mv.move_date ? monthKeyOf(mv.move_date) : ''; }
function loanTakenMonth(l) { return l.taken_date ? monthKeyOf(l.taken_date) : (l.taken_month || ''); }
// מועד ההחזר של הלוואה לטווח ארוך — תאריך מלא או חודש; בלעדיו אינה בצפי.
function loanDueMonth(l) { return l.last_check_date ? monthKeyOf(l.last_check_date) : (l.last_check_month || ''); }
// בצ׳קים — כל השאר (לטווח ארוך ולא מסווג) נספר כטווח ארוך.
function loanIsChecks(l) { return l.kind === 'checks'; }
// הצ׳קים — חודש לכל צ׳ק ברצף מהראשון (בלי חודש ראשון — בלי חודשים), וסכום: שווה, או לכל צ׳ק.
function loanCheckList(l) {
  var n = +l.check_count || 0, out = [];
  var per = Array.isArray(l.check_amounts) && l.check_amounts.length === n ? l.check_amounts : null;
  for (var i = 0; i < n; i++) out.push({ i: i + 1, n: n, m: l.first_check_month ? shiftMonth(l.first_check_month, i) : '',
                                         a: per ? +per[i] || 0 : +l.check_amount || 0 });
  return out;
}
// אופן ההחזר בהסדר או תאריך — `repay_via`; הלוואה ישנה בלי אופן — «בתאריך» כשיש לה מועד, ואחרת «ללא תאריך».
function loanVia(l) { return loanIsChecks(l) ? '' : (l.repay_via || (loanDueMonth(l) ? 'date' : 'nodate')); }
// התשלומים בהסדר או תאריך — `pay_plan`: סכום ותאריך (רשות) לכל אחד; «ללא תאריך» — בלי תשלומים. תכנון בלבד:
// מה ששולם — מהתנועות, והן מכסות את התשלומים לפי הסדר; `left` — מה שנשאר מכל תשלום.
function loanPlan(l) {
  if (loanIsChecks(l) || loanVia(l) === 'nodate' || !Array.isArray(l.pay_plan) || !l.pay_plan.length) return [];
  var n = l.pay_plan.length, paid = sum(loanMovesOf(l.client_id), function (mv) { return mv.amount; });
  return l.pay_plan.map(function (p, i) {
    var a = +(p && p.a) || 0, d = p && p.d || '', c = Math.max(0, Math.min(a, paid));
    paid -= c;
    return { i: i + 1, n: n, a: a, d: d, m: d ? monthKeyOf(d) : '', left: a - c };
  });
}
// הסכום להחזר — הקרן ועוד היתר העסקה: בצ׳קים — סך הצ׳קים; בהסדר או תאריך — סך התשלומים, ובלעדיהם `repay_total`; ולא פחות מהקרן.
function loanTotal(l) {
  var a = +l.amount || 0, plan = loanPlan(l);
  return Math.max(a, loanIsChecks(l) ? sum(loanCheckList(l), function (c) { return c.a; }) : plan.length ? sum(plan, function (p) { return p.a; }) : +l.repay_total || 0);
}
function loanInterest(l) { return loanTotal(l) - (+l.amount || 0); }
// שולם עד סוף חודש mk — כל מה שהוחזר, קרן והיתר עסקה: התנועות שנרשמו עד אז (ותנועה בלי תאריך — תמיד);
// בתשלומים — הגבוה מבין זה לבין התשלומים שחודשם הגיע, כך שתשלום שנרשם גם כתנועה אינו נספר פעמיים;
// ולטווח ארוך, בחודש עתידי — כל הסכום להחזר במועד ההחזר (תכנון), ושמועדה עבר — באיחור, ואינה מוחזרת בתכנון;
// fc — הצפי: גם החודש הנוכחי מתוכנן, כך שמה שעוד נשאר להחזיר החודש נספר בו ולא בחודש הבא.
function loanPaidGross(l, mk, fc) {
  var cur = loanCurMonth(), after = function (m) { return fc ? m >= cur : m > cur; };
  var moves = sum(loanMovesOf(l.client_id).filter(function (mv) { var m = loanMoveMonth(mv); return !m || m <= mk; }), function (mv) { return mv.amount; });
  if (loanIsChecks(l)) return Math.max(moves, sum(loanCheckList(l).filter(function (c) { return c.m && c.m <= mk; }), function (c) { return c.a; }));
  // בתשלומים — בחודש עתידי, מה שנשאר מכל תשלום שחודשו מהיום ועד אז (תכנון); תשלום שעבר מועדו — באיחור, ואינו בתכנון
  var plan = loanPlan(l);
  if (plan.length) return after(mk) ? moves + sum(plan.filter(function (p) { return p.m && p.m >= cur && p.m <= mk; }), function (p) { return p.left; }) : moves;
  var due = loanDueMonth(l);
  if (after(mk) && due && due >= cur && due <= mk) return Math.max(moves, loanTotal(l));
  return moves;
}
// כל תשלום מתחלק ביחס שבין הקרן לסכום להחזר: החלק של הקרן מקטין את החוב, והשאר — היתר עסקה.
function loanPaidBy(l, mk, fc) {
  var t = loanTotal(l), a = +l.amount || 0, g = loanPaidGross(l, mk, fc);
  return t > 0 ? Math.min(a, g * a / t) : g;
}
function loanInterestBy(l, mk) { return Math.max(0, loanPaidGross(l, mk) - loanPaidBy(l, mk)); }
// דמי התפשרות — הכלל: אחוז (`p`, לשנה שלמה) מהקרן שנותרה; כל חודש, או פעם בשנה (`every`) — בחודש שנקבע, ובלעדיו בחודש הלקיחה;
// שינויים (`steps` — [{m, p}]): מחודש m ואילך; ובמספר תשלומים (`cap`) — עד שנגמרו. של ההלוואה — בעמודות `settle_*`, ושל המתווך — האחוז ב-`broker_pct` שבהלוואה, והמועד ב-`fee` שבשורת הרשימה.
function feeRule(l) {
  return { p: +l.settle_pct || 0, every: l.settle_every || 'month', month: +l.settle_month || 0,
           steps: Array.isArray(l.settle_steps) ? l.settle_steps : [], cap: +l.settle_count || 0 };
}
function brokerRule(b) {
  var f = b && b.fee || {};
  return { p: 0, every: f.every || 'month', month: +f.month || 0, steps: [], cap: 0 };
}
function feeOn(r) { return r.p > 0; }
// התעריף שחל בחודש — השינוי האחרון שחודשו הגיע, ובלעדיו הבסיס
function feeRate(r, m) {
  var s = null;
  r.steps.forEach(function (x) { if (x && x.m && x.m <= m && (!s || x.m >= s.m)) s = x; });
  return s ? +s.p || 0 : r.p;
}
// הקרן שלפיה מחושבים דמי החודש — כמו בסוף החודש הקודם, אלא אם נבחר בשמירה «כבר מהחודש»: החזר — `fee_now` שעל התנועה;
// ושינוי בסכום ההלוואה — `fee_base`: [{m, d}], ההפרש d חל מחודש m, ולפניו הקרן הקודמת — כך שמה שעבר אינו משתנה; ובהחזר שנמחק — גם `f`, החודש שממנו הוא השפיע: ההפרש חל רק בין השניים.
function feeBal(l, m) {
  var a = +l.amount || 0, t = loanTotal(l);
  var base = a - sum((Array.isArray(l.fee_base) ? l.fee_base : []).filter(function (x) { return x.m > m && (!x.f || x.f <= m); }), function (x) { return +x.d || 0; });
  var paid = (m === loanTakenMonth(l) ? 0 : loanPaidGross(l, shiftMonth(m, -1))) +
    sum(loanMovesOf(l.client_id).filter(function (mv) { return mv.fee_now && loanMoveMonth(mv) === m; }), function (mv) { return mv.amount; });
  return Math.max(0, base - (t > 0 ? Math.min(a, paid * a / t) : paid));
}
// להלוואה יש דמי התפשרות — של המלווה או של המתווך
function loanHasFee(l) { return (!loanIsChecks(l) && feeOn(feeRule(l))) || (!!loanBroker(l) && +l.broker_pct > 0); }
// סך הדמים עד סוף חודש mk — מחודש הלקיחה, בכל חודש שיש בו קרן.
// הוצאה, כמו היתר העסקה: אינם בחוב, בהלוואות ובנטו. נגזרים ואינם נשמרים.
function feeBy(l, r, mk) {
  var t = loanTakenMonth(l), n = 0, guard = 0, tot = 0, m = t, due = r.month || +t.slice(5, 7);
  if (!feeOn(r) || !t || mk < t) return 0;
  while (m <= mk && guard < 600) {
    if (r.cap && n >= r.cap) break;
    var bal = r.every !== 'year' || +m.slice(5, 7) === due ? feeBal(l, m) : 0;
    if (bal > 0) { tot += Math.round(bal * feeRate(r, m) / 100 / (r.every === 'year' ? 1 : 12)); n++; }
    m = shiftMonth(m, 1); guard++;
  }
  return tot;
}
function lenderOf(l) { var d = l.donor_client_id ? donorById(l.donor_client_id) : null; return d ? d.name : l.lender || ''; }
function loanBroker(l) { return l.broker_client_id ? lookupById(l.broker_client_id) : null; }
// התעריף של המתווך — האחוז שלו בהלוואה (`broker_pct`, נקבע בפאנל שלו), ומתי משלמים — לפי המתווך (`fee`)
function loanBrokerRule(l) { return Object.assign(brokerRule(loanBroker(l)), { p: +l.broker_pct || 0 }); }
function loanBrokerBy(l, mk) { return loanBroker(l) ? feeBy(l, loanBrokerRule(l), mk) : 0; }
// דמי ההתפשרות של המלווה שעוברים דרך המתווך (`broker_via`): `all` — הכל; `part` — חוץ ממה שהולך ישירות למלווה: הסכום `a` נקבע בקרן `b`, ומשתנה יחד איתה.
// למי מעבירים, ולא כמה זה עולה — אינו נכנס לעלויות המימון
function loanDirect(l, bal) { var v = l.broker_via; return v && v.k === 'part' && +v.b > 0 ? Math.round(+v.a * bal / +v.b) : 0; }
function loanViaMonth(l, mk) {
  var prev = shiftMonth(mk, -1), r = feeRule(l);
  if (!loanBroker(l) || !l.broker_via || loanIsChecks(l)) return 0;
  var fee = feeBy(l, r, mk) - feeBy(l, r, prev);
  return fee > 0 ? Math.max(0, fee - loanDirect(l, feeBal(l, mk))) : 0;
}
// דמי ההתפשרות של ההלוואה — למלווה (בהסדר או תאריך) ולמתווך (בכל הלוואה שלו)
function loanSettleBy(l, mk) { return (loanIsChecks(l) ? 0 : feeBy(l, feeRule(l), mk)) + loanBrokerBy(l, mk); }
// יתרת הקרן — החוב; ו«נותר להחזיר» — מה שהמלווה עוד מצפה לקבל, כולל היתר העסקה.
function loanBalance(l, mk) { return Math.max(0, (+l.amount || 0) - loanPaidBy(l, mk || loanCurMonth())); }
function loanLeft(l, mk) { return Math.max(0, loanTotal(l) - loanPaidGross(l, mk || loanCurMonth())); }
// חודש אחד, לכל סוג — `long` (לטווח ארוך) · `inst` (בתשלומים): חדשות (הקרן, לפי חודש הלקיחה) ·
// החזרים (חלק הקרן — לטווח ארוך לפי תאריך התנועה, ובתשלומים לפי התשלומים) · היתר עסקה (חלקו בתשלומי החודש — הוצאה, ואינו חוב) ·
// ונטו = חדשות פחות ההחזרים: היתר העסקה אינו מגדיל או מקטין את החוב.
function loanFlow(mk, fc) {
  var f = { m: mk, long: 0, inst: 0, repLong: 0, repInst: 0, intLong: 0, intInst: 0, setLong: 0, setInst: 0 }, prev = shiftMonth(mk, -1);
  state.loans.forEach(function (l) {
    var k = loanIsChecks(l) ? 'Inst' : 'Long';
    if (loanTakenMonth(l) === mk) f[k.toLowerCase()] += +l.amount || 0;
    f['rep' + k] += loanPaidBy(l, mk, fc) - loanPaidBy(l, prev, fc);
    f['int' + k] += loanInterestBy(l, mk) - loanInterestBy(l, prev);
    f['set' + k] += loanSettleBy(l, mk) - loanSettleBy(l, prev);
  });
  // עלויות המימון — דמי התפשרות (כהה בגרפים, למטה) והיתר עסקה (חיוור, מעליו)
  f.interest = f.intLong + f.intInst; f.settle = f.setLong + f.setInst;
  f.finLong = f.intLong + f.setLong; f.finInst = f.intInst + f.setInst; f.finance = f.interest + f.settle;
  f.added = f.long + f.inst; f.repaid = f.repLong + f.repInst; f.net = f.added - f.repaid;
  return f;
}
// החוב בסוף חודש — המדד: יתרת הקרן של ההלוואות שנלקחו עד אז (ובלי תאריך לקיחה — תמיד); היתר העסקה — הוצאה, ואינו בחוב;
// kind — `long` · `inst`, ובלעדיו — הכל.
function loanDebt(mk, kind) {
  return sum(state.loans.filter(function (l) {
    var t = loanTakenMonth(l), k = loanIsChecks(l) ? 'inst' : 'long';
    return (!kind || kind === k) && (!t || t <= mk);
  }), function (l) { return loanBalance(l, mk); });
}

// הלוואות — לפי שם המלווה.
// הלוואות — לפי שם (א״ב) · תאריך לקיחה (החדש ראשון) · תאריך סיום (הקרוב ראשון) · סטטוס (בסדר הרשימה);
// בלי ערך — בסוף, ובכל שוויון — א״ב.
function gSortLoans(list, mode) {
  var st = function (l) { var i = LOAN_STATUSES.indexOf(l.status); return i < 0 ? LOAN_STATUSES.length : i; };
  // תאריך מלא, או חודש בלבד — והחודש נמדד מתחילתו.
  var when = function (l, k) { return l[k + '_date'] || (l[k + '_month'] ? l[k + '_month'] + '-01' : ''); };
  var dt = function (a, b, k, dir) {
    var x = when(a, k), y = when(b, k);
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
    return dir * sortCompare(x, y);
  };
  return list.slice().sort(function (a, b) {
    var r = 0;
    if (mode === 'taken') r = dt(a, b, 'taken', -1);
    else if (mode === 'end') r = dt(a, b, 'last_check', 1);
    else if (mode === 'status') r = st(a) - st(b);
    return r || sortCompare(a.lender || '', b.lender || '');
  });
}

// קבוצות הפילוח — הסכום הגדול ראשון.
function gSortGroups(list) { return list.slice().sort(function (a, b) { return b.total - a.total; }); }

function uniqSorted(list) {
  var seen = {}, out = [];
  for (var i = 0; i < list.length; i++) {
    var v = String(list[i] == null ? '' : list[i]).trim();
    if (!v || seen[v]) continue;
    seen[v] = 1; out.push(v);
  }
  return gSortNames(out);
}

// ── עבודה אופליין — מראה, סנכרון ומיזוג ──
// המראה כוללת מחוקים והסינון יושב ב-liveRows ולא בשאילתה — בלעדיהם מחיקה ממכשיר אחר לא מגיעה לכאן.
// רשומה שנמחקה פיזית במסד תחזור פעם אחת מהמראה — מחיר מודע, ול-anon אין הרשאת DELETE.

// supabase-js אינו זורק בכשל — ok הופך error לזריקה, ולכן כל .then(ok) חייב להישאר.
function ok(res) {
  if (res && res.error) throw res.error;
  return res ? res.data : null;
}

function tableMeta(t) {
  for (var i = 0; i < TABLES.length; i++) if (TABLES[i].t === t) return TABLES[i];
  return { t: t, key: 'client_id', soft: false };
}

// ── מזהים ──
// המזהה נוצר בצד הלקוח כדי שהכתיבה תעבוד בלי רשת — המחולל הוא newClientId, ואין לצידו מחולל מקומי.

// ── המראה ──
// המראה היא העותק המלא כולל tombstones, ולא מטמון מהירות.

// strip נאכף בשלוש נקודות — משיכה, upsertLocal ו-mirrorSave: כתיבה מקומית עוקפת את המשיכה, ושער הדיסק עוצר נתיב חדש שידליף.
function stripCols(t, row) {
  var m = tableMeta(t);
  if (!m.strip || !row || typeof row !== 'object') return row;
  var c = Object.assign({}, row);
  m.strip.forEach(function (f) { delete c[f]; });
  return c;
}

function stripRows(t, rows) {
  var m = tableMeta(t);
  // שורת החותמת אינה יורדת למראה — שורה במראה נדחפת חזרה, והמכשיר היה כותב לענן חותמת ישנה ומשתיק שינוי אמיתי.
  if (t === KV_TABLE) rows = (rows || []).filter(function (r) { return !(r && String(r.key) === PL_STAMP_KEY); });
  if (!m.strip) return rows;
  return (rows || []).map(function (r) { return stripCols(t, r); });
}

function mirrorHasData() {
  for (var i = 0; i < TABLES.length; i++) if ((MIRROR[TABLES[i].t] || []).length) return true;
  return false;
}

function findRow(arr, keyName, k) {
  for (var i = 0; i < arr.length; i++) if (String(arr[i][keyName]) === String(k)) return arr[i];
  return null;
}

function liveRows(t) {
  var m = tableMeta(t), arr = MIRROR[t] || [];
  return m.soft ? arr.filter(function (r) { return !r.deleted; }) : arr.slice();
}

function applyMirrorToState() {
  state.donors  = liveRows('g_donors');
  state.dates   = liveRows('g_dates');
  state.pledges = liveRows('g_pledges');
  state.txns    = liveRows('g_txns');
  state.plan    = liveRows('g_plan_items');
  state.tasks   = liveRows('g_tasks');
  state.notes   = liveRows('g_notes');
  state.loans   = liveRows('g_loans');
  state.loanMoves = liveRows('g_loan_moves');
  state.events  = liveRows('g_events');
  state.budget  = liveRows('g_budget_items');
  state.shtarPeople = liveRows('g_shtar_people');
  state.shtarCalls  = liveRows('g_shtar_calls');
  state.shtarLinks  = liveRows('g_shtar_links');
}

// ── כתיבה מקומית ──

// הכתיבה המקומית זורקת בכשל — אחסון מלא פירושו שהפעולה לא תגיע לענן, ואסור שמשהו יתנהג כאילו נשמר.
function markLocal(table, id) {
  if (!mirrorSave(table)) throw new Error(MSG_LS_FULL);
  if (!pendMark(pendRowKey(table, id))) throw new Error(MSG_LS_FULL);
  schedulePush();
}

// ── API כתיבה ──
function upsertLocal(t, row) {
  var m = tableMeta(t);
  var arr = MIRROR[t] || (MIRROR[t] = []);
  // הסינון קודם לכתיבה לזיכרון — כדי שהסוד לא יישב ב-MIRROR אפילו לרגע.
  row = stripCols(t, row);
  var cur = findRow(arr, m.key, row[m.key]);
  if (cur) Object.keys(row).forEach(function (k) { cur[k] = row[k]; });
  else arr.push(row);
  mirrorSave(t);
  return cur || row;
}

function insert(table, row) {
  var m = tableMeta(table);
  var full = Object.assign({}, row);
  if (full[m.key] == null) full[m.key] = newClientId();
  if (!full.created_at) full.created_at = nowISO();
  full.updated_at = Date.now();
  if (m.soft) { if (full.deleted == null) full.deleted = false; if (full.deleted_at === undefined) full.deleted_at = null; }
  // insert נשלח כ-upsert על המפתח הראשי — ניסיון חוזר אחרי תשובה שאבדה אינו נכשל על מפתח כפול.
  var saved = upsertLocal(table, full);
  markLocal(table, full[m.key]);
  applyMirrorToState();
  return Promise.resolve(saved);
}

function update(table, id, patch) {
  var m = tableMeta(table);
  var p = Object.assign({}, patch, { updated_at: Date.now() });
  var row = Object.assign({}, p);
  row[m.key] = id;
  var saved = upsertLocal(table, row);
  markLocal(table, id);
  applyMirrorToState();
  return Promise.resolve(saved);
}

// לתשלום שני אבות — הכרטיס וההתחייבות, ושניהם חובה; הכרטיס נשאל ראשון: מחיקתו מפילה את התשלום בכל מקרה.
// donor_client_id בתשלום — עמודת הסינון של האב בשרת, ומוצהרת: התשלום שייך לכרטיס דרך ההתחייבות.
var PC_CHILDREN = {
  g_donors: [{ t: 'g_pledges', fk: 'donor_client_id' }, { t: 'g_txns', fk: 'donor_client_id' },
             { t: 'g_plan_items', fk: 'donor_client_id' }],
  g_pledges: [{ t: 'g_txns', fk: 'pledge_client_id' }],
  g_events: [{ t: 'g_budget_items', fk: 'event_client_id' }],
  g_loans: [{ t: 'g_loan_moves', fk: 'loan_client_id' }],
  g_shtar_people: [{ t: 'g_shtar_calls', fk: 'person_client_id' }]
};

// הכתיבה לבנים עוברת ב-upsertLocal ולא ב-update — update חותם Date.now() ומבטל את ירושת החותמת.
function pcCascadeDelete(table, parent) {
  var kids = PC_CHILDREN[table] || [], pid = parent[tableMeta(table).key], n = 0;
  for (var i = 0; i < kids.length; i++) {
    var k = kids[i], km = tableMeta(k.t), arr = MIRROR[k.t] || [];
    for (var j = 0; j < arr.length; j++) {
      if (arr[j].deleted || !idEq(arr[j][k.fk], pid)) continue;
      var kid = tombInherit(parent, Object.assign({}, arr[j]));
      upsertLocal(k.t, kid);
      markLocal(k.t, kid[km.key]);
      n++;
    }
  }
  if (n) applyMirrorToState();
  return n;
}

// לא דרך update — הוא חותם Date.now() משלו, ו-deleted_at היה נבדל מ-updated_at של המחיקה.
function softDelete(table, id) {
  var row = tombKill({}), linked = table === 'g_donors' ? datesOf(id) : [];
  row[tableMeta(table).key] = id;
  var saved = upsertLocal(table, row);
  markLocal(table, id);
  pcCascadeDelete(table, saved);
  applyMirrorToState();
  linked.forEach(function (x) { dateUnlink(x, id); });
  return Promise.resolve(saved);
}

// השורה נושאת את מפתח המיזוג — מזהה שנגזר מהמפתח הטבעי, או key בטבלת ההגדרות.
function upsertBy(table, row) {
  var m = tableMeta(table);
  var full = Object.assign({}, row, { updated_at: Date.now() });
  var arr = MIRROR[table] || (MIRROR[table] = []);
  var cur = findRow(arr, m.key, full[m.key]);
  if (cur) Object.keys(full).forEach(function (k) { cur[k] = full[k]; });
  else arr.push(full);
  markLocal(table, full[m.key]);
  applyMirrorToState();
  return Promise.resolve(cur || full);
}

// ── הרשימות — g_lookups ──
// הכתיבה של LOOKUP_CFG — השורה כבר נושאת את חותמתה (הזריעה והסידור שבליבה חותמים), ולכן לא דרך update.
function lookupPut(row) {
  var full = Object.assign({}, row);
  if (full.updated_at == null) full.updated_at = Date.now();
  upsertLocal('g_lookups', full);
  markLocal('g_lookups', full.client_id);
  applyMirrorToState();
}

// פריטי סוג אחד — בסדר הגרירה, ובשוויון לפי התווית.
function lookupRows(kind) {
  return liveRows('g_lookups').filter(function (r) { return r.kind === kind; }).sort(function (a, b) {
    return ((+a.sort || 0) - (+b.sort || 0)) || sortCompare(a.label || '', b.label || '');
  });
}

function lookupById(id) {
  var l = liveRows('g_lookups');
  for (var i = 0; i < l.length; i++) if (idEq(l[i].client_id, id)) return l[i];
  return null;
}

// תוויות הרשימה — מהטבלה, ובהתקנה טרייה מנקודת הפתיחה שבקבועים.
function listDef(kind) {
  for (var i = 0; i < LISTS.length; i++) if (LISTS[i].kind === kind) return LISTS[i];
  return null;
}

function lookupLabels(kind) { var d = listDef(kind); return lookupList(kind, d ? d.dflt : []); }

// ── דחיפת-מצב ──
// דחיפת-מצב ולא תור יוצא — בתור, כשל תוכן אחד חוסם את כל מה שאחריו; כאן כל רשומה עומדת בפני עצמה.
function rowPendingKey(t, row) { return pendRowKey(t, row[tableMeta(t).key]); }

// ── משיכה ──
// מחזירה {ok} — משיכה שנכשלה עוצרת את הדחיפה שאחריה, כי אין ראיה על מצב הענן.
function syncPull() {
  if (S._pulling || !S.sb) return Promise.resolve({ ok: false, remote: {} });
  S._pulling = true;
  // ההקשר נלכד בכניסה לפונקציה ונבדק לפני המיזוג — עידן שנזרק בין המשיכה לכתיבה מבטל את המחזור.
  var _ep = ctxEpoch();
  // המשיכה והמיזוג — אחרי שהמילוי שבדשבורד נגמר: כל אחד מהם קוטע אותו
  return shell.calm().then(function () { return Promise.all(TABLES.map(function (m) {
    // בלי סינון deleted — בלי ה-tombstones מחיקה ממכשיר אחר לא תגיע לכאן לעולם.
    // העימוד חובה: select('*') בבקשה אחת נחתך בשקט בתקרת db-max-rows.
    return _rowsPaged(function () {
      return S.sb.from(m.t).select('*');
    }, m.key, null)
      .then(function (rows) { return { m: m, res: rows ? { data: rows, error: null }
                                                       : { data: null, error: { message: 'rows:' + m.t } } }; },
            function (e) { return { m: m, res: { error: e } }; });
  })); }).then(function (list) { return shell.calm().then(function () { return list; }); }).then(function (list) {
    if (ctxStale(_ep)) return { ok: false };
    var errs = [];
    list.forEach(function (x) {
      if (!x.res || x.res.error || !Array.isArray(x.res.data)) { errs.push(x.m.t); return; }
      var rows = stripRows(x.m.t, x.res.data);
      var merged = mergeCore(MIRROR[x.m.t], rows, { key: x.m.key,
        isPending: function (k) { return pendHas(pendRowKey(x.m.t, k)); },
        pendKey: function (k) { return pendRowKey(x.m.t, k); }, full: true });
      MIRROR[x.m.t] = merged; mirrorSave(x.m.t);
    });
    applyMirrorToState();
    if (!errs.length) {
      S._lastPullOk = Date.now();
      // הגיבוי היומי ותור היומן אינם תלויים במשיכה שהצליחה — אחרת כל יום בלי סנכרון מדולג.
      if (!S._gPullLogged) { S._gPullLogged = true; gSyncLog('pull', null, null); }
    } else {
      console.warn('[sync] נכשלו:', errs.join(', '));
    }
    // כשל המשיכה — בפס המצב, ולא בטוסט: מצב מתמשך ולא אירוע
    pullStale(errs.length > 0);
    return { ok: !errs.length };
  }).catch(function (e) {
    console.warn('[sync]', e);
    return { ok: false };
  }).then(function (r) { S._pulling = false; pendRender(); return r; });
}

// משיכה קודמת לדחיפה — בלי מצב הענן אין לדעת מה מקומי וחדש יותר, ודחיפה עיוורת מחייה רשומה שנמחקה במכשיר אחר.
// אין לרשום כל מחזור סנכרון — הבדיקה המחזורית רצה כל שלוש שניות, ו-sh_sync_log היא insert בלבד ואי-אפשר לדלל אותה.
function gSyncLog(action, key, recordCount, details) {
  try { logAction(action, key, recordCount, details); } catch (e) { }
}

function syncNow() {
  var t0 = Date.now();
  // הדחיפה נבדקת מול ההקשר שנלכד לפני המשיכה.
  var _ep = ctxEpoch();
  return syncPull().then(function (res) {
    if (!res.ok || ctxStale(_ep)) { pullRender(shell.render); return false; }
    // שער הרשת כאן ולא בשכבת הדחיפה — הוא תלוי בלקוח.
    var p = (!S.sb || !navigator.onLine) ? Promise.resolve({ still: [] })
                                       : pushDirty(null);
    return p.then(function (r) {
      if (ctxStale(_ep)) { pullRender(shell.render); return false; }
      pendReconcile(r.still, t0);
      if (r && r.n) gSyncLog('push', null, r.n);
      pullRender(shell.render);
      return true;
    });
  });
}

// הסימונים מחושבים מחדש רק אחרי משיכה שהצליחה; מה שנכתב אחרי t0 לא נבדק מול הענן ולכן אינו מנוקה.
function pendReconcile(still, t0) {
  var want = {};
  (still || []).forEach(function (k) { want[k] = 1; });
  pendMarkMany(Object.keys(want));
  var m = pendAll(), gone = [];
  Object.keys(m).forEach(function (k) { if (!want[k] && m[k] < t0) gone.push(k); });
  pendClearMany(gone);
}

// ── נגזרות ──
// כל סכום מחושב בכל קריאה מ-state.txns — סכום שמור מתיישן בכל תשלום שנרשם במכשיר אחר.
function byId(list, id) {
  for (var i = 0; i < list.length; i++) if (idEq(list[i].client_id, id)) return list[i];
  return null;
}

function donorById(id) { return byId(state.donors, id); }

function pledgeById(id) { return byId(state.pledges, id); }

// מציין מקום ולא מחרוזת ריקה — שורה בלי שם נראית כבאג ומסתירה שהכסף עדיין רשום ומחושב.
function donorName(id) { var d = donorById(id); return d ? d.name : '— כרטיס שנמחק —'; }

function pledgesOfDonor(id) { return state.pledges.filter(function (p) { return idEq(p.donor_client_id, id); }); }

function txnsOfPledge(id) { return state.txns.filter(function (t) { return idEq(t.pledge_client_id, id); }); }

function txnsOfDonor(id) { return state.txns.filter(function (t) { return idEq(t.donor_client_id, id); }); }

function collectedForPledge(id) { return sum(txnsOfPledge(id), function (t) { return t.amount; }); }

function leftForPledge(p) { return Math.max(0, num(p.amount) - collectedForPledge(p.client_id)); }

// הסכומים numeric(14,2) חוזרים כ-float — בלי EPS התחייבות שנגבתה במלואה מוצגת «חלקי» בגלל שגיאת ייצוג.
function pledgeStatus(p) {
  var c = collectedForPledge(p.client_id);
  if (c <= EPS) return 'לא בוצע';
  if (c + EPS < num(p.amount)) return 'חלקי';
  return 'בוצע';
}

function statusClass(s) { return s === 'בוצע' ? 'ok' : s === 'חלקי' ? 'warn' : ''; }

// היתרה היא סכום היתרות של ההתחייבויות — תשלום עודף על אחת אינו מקזז התחייבות אחרת.
function donorTotal(id) { return sum(pledgesOfDonor(id), function (p) { return p.amount; }); }

function donorPaid(id) { return sum(txnsOfDonor(id), function (t) { return t.amount; }); }

function donorLeft(id) { return sum(pledgesOfDonor(id), function (p) { return leftForPledge(p); }); }

// החודש של תשלום — שדה משלו ולא נגזר מהתאריך: תשלום בלי תאריך עדיין שייך לחודש שבו נרשם.
function monthTxns(m) { return state.txns.filter(function (t) { return t.txn_month === m; }); }

// כל תשלום נספר בדשבורד וביעד, מלבד מה שסומן «תשלום לא יזום» (`not_initiated`); הכרטיס מציג הכל.
function isInitiated(t) { return !t.not_initiated; }

// חודש הרישום — מתי נרשם התשלום באפליקציה (`created_at`), בשעון המכשיר; בלעדיו — ריק.
function txnRegMonth(t) {
  var d = t.created_at ? new Date(t.created_at) : null;
  return d && !isNaN(d) ? d.getFullYear() + '-' + pad2(d.getMonth() + 1) : '';
}
// תשלום נספר בחודש שלו רק כשהחודש אינו מאוחר מחודש הרישום: מה שנרשם עד סוף החודש ורטרואקטיבי — נספר,
// ותשלום עתידי (צ׳ק דחוי, פעימות שמתחילות אחרי חודש הרישום) — אינו נספר בשום חודש; הכרטיס וההתחייבות סופרים הכל.
function txnCountsInMonth(t) { var r = txnRegMonth(t); return !r || String(t.txn_month || '') <= r; }

// התשלומים שנספרים בחודש — הדשבורד, היעד ו«בפועל» בתכנית.
function monthTxnsInit(m) { return monthTxns(m).filter(function (t) { return isInitiated(t) && txnCountsInMonth(t); }); }

// הו״ק — התשלום כולו נזקף להתחייבות, ולחודש שלו נזקפת הפעימה הראשונה בלבד: מה שנכנס בו בפועל.
// פעימות שאינן שוות — הראשונה נשמרת (`first_installment`) וגוברת על החלוקה השווה.
function monthAmount(t) {
  var n = +t.installments || 0;
  if (n > 1 && +t.first_installment > 0) return num(t.first_installment);
  return n > 1 ? Math.round(num(t.amount) / n * 100) / 100 : num(t.amount);
}

// פירוט הו״ק לתצוגה — הפעימות והסכום לפעימה; בפעימות שאינן שוות — הפעימות והראשונה; ריק לתשלום רגיל.
// ללא הגבלה — הו״ק בלי פעימות: הסכום לחודש.
function txnSoLabel(t) {
  var n = +t.installments || 0;
  if (!(n > 1)) return t.method === METHOD_SO ? 'ללא הגבלה · ' + ils(num(t.amount)) + ' לחודש' : '';
  return +t.first_installment > 0 ? n + ' פעימות · ראשונה ' + ils(num(t.first_installment)) : n + ' × ' + ils(monthAmount(t));
}

// מתי — התאריך, ובלעדיו החודש; תשלום בלי חודש הוא מה שנגבה לפני המעבר לאפליקציה.
function txnWhen(t) {
  if (t.txn_date) return dmyDate(t.txn_date);
  return t.txn_month ? monthLabel(t.txn_month) : 'לפני המעבר';
}

// היעד הקבוע — מפתח בטבלת ההגדרות, וחל על כל חודש.
var TARGET_DEFAULT_KEY = 'target_default';

function targetDefault() {
  var r = findRow(liveRows(KV_TABLE), 'key', TARGET_DEFAULT_KEY);
  return r ? num(r.value) : 0;
}

// יעד הבונוס — מעבר ליעד החודש, אחד לכל החודשים; ריק — אין בונוס
var TARGET_BONUS_KEY = 'target_bonus';
function targetBonus() {
  var r = findRow(liveRows(KV_TABLE), 'key', TARGET_BONUS_KEY);
  return r ? num(r.value) : 0;
}

// ערך JSON מטבלת ההגדרות — מפתח אחד, ובלעדיו (או בערך פגום) — ברירת המחדל
function settingJson(key, dflt) {
  var r = findRow(liveRows(KV_TABLE), 'key', key);
  try { return r ? JSON.parse(r.value) : dflt; } catch (e) { return dflt; }
}
// האחראים למשימות — מטבלת ההגדרות (`assignees`: [{name, login}]), מקור אחד לאפליקציה ולשער ההתראות, שמתריע לכל אחראי על המשימות שלו.
// מנהלי השטרות — הגדרה פנימית באפליקציה (`sht_managers`: רשימת שגרירים), ולא התפקיד במשתמשי Google:
// השגריר המנהל רואה בקישור את כולם, ו«היום לפי שגריר»; ומי שהמייל שלו (ambassador_logins) של שגריר מנהל — נכנס להגדרות, כמו מנהל.
function shtManagers() { var v = settingJson('sht_managers', []); return Array.isArray(v) ? v : []; }
function isManagerAmb(label) { return shtManagers().indexOf(label) >= 0; }
function canSettings(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  var map = settingJson('ambassador_logins', {}) || {}, me = String(user.login || '').toLowerCase();
  return Object.keys(map).some(function (a) { return String(map[a] || '').toLowerCase() === me && isManagerAmb(a); });
}
function assigneeList() {
  var v = settingJson('assignees', []);
  return Array.isArray(v) ? v.filter(function (x) { return x && x.name; }) : [];
}
function assigneeNames() { return assigneeList().map(function (x) { return x.name; }); }

// «בפועל» בשורת תכנית — התשלומים של הכרטיס שנספרים בחודש התכנית (`monthTxnsInit`); נגזר ואינו מוקלד.
function planActual(it) {
  return sum(planPays(it.plan_month, planGroup(it)).filter(function (t) { return idEq(t.donor_client_id, it.donor_client_id); }),
             monthAmount);
}

// הקבוצה של השורה בתכנית — השגריר
function planGroup(r) { return r.ambassador || 'ללא שגריר'; }

// התשלומים של כרטיסי התכנית בחודש — כל תשלום פעם אחת, גם כשלכרטיס כמה שורות, וגם כששורתו «לא רלוונטי»: מה שנכנס נספר.
// כרטיס ששורותיו בכמה קבוצות — בקבוצה של ההתחייבות, ובלעדיה בראשונה, ושורה פעילה קודמת. grp — קבוצה אחת; בלעדיו — כולן.
function planPays(m, grp) {
  var rows = planOfMonth(m);
  return monthTxnsInit(m).filter(function (t) {
    var own = rows.filter(function (x) { return idEq(x.donor_client_id, t.donor_client_id); });
    if (!own.length) return false;
    if (grp == null) return true;
    var p = pledgeById(t.pledge_client_id), g = planGroup({ ambassador: p && p.ambassador });
    if (!own.some(function (x) { return planGroup(x) === g; })) g = planGroup(own.filter(function (x) { return !x.irrelevant; })[0] || own[0]);
    return g === grp;
  });
}
function planPaid(m, grp) { return sum(planPays(m, grp), monthAmount); }

function planOfMonth(m) { return state.plan.filter(function (r) { return r.plan_month === m; }); }

// הסדר הבא ברשימה שנקבעת ידנית — אחרי האחרון.
function nextSort(list) {
  var m = 0;
  for (var i = 0; i < list.length; i++) m = Math.max(m, +list[i].sort || 0);
  return m + 1;
}

// גם value וגם הטקסט עוברים esc — ערכי הרשימות נקבעים בידי המשתמש במסך ההגדרות.
// ערך שכבר רשום ואינו ברשימה נשאר בבורר — שם שירד מהרשימה אינו נמחק מהרשומה בשמירה הבאה.
function selectHTML(name, options, value, placeholder, chg) {
  var opts = options.slice(), v = value == null ? '' : String(value);
  if (v && opts.indexOf(v) < 0) opts.push(v);
  // ה-placeholder הוא השם הנגיש של הבורר — ה-id נגזר מהקורא ואין label צמוד.
  var h = '<select class="inp" aria-label="' + esc(placeholder || 'בחירה') + '" id="' + name + '"' +
    (chg ? ' data-chg="' + chg + '"' : '') + '>';
  h += '<option value="">' + esc(placeholder || '— ללא —') + '</option>';
  for (var i = 0; i < opts.length; i++) {
    var o = opts[i];
    h += '<option value="' + esc(o) + '"' + (String(o) === v ? ' selected' : '') + '>' + esc(o) + '</option>';
  }
  return h + '</select>';
}

function datalistHTML(id, options) {
  var h = '<datalist id="' + id + '">';
  for (var i = 0; i < options.length; i++) h += '<option value="' + esc(options[i]) + '"></option>';
  return h + '</datalist>';
}

// אייקון לאמצעי התשלום — לפי מילה בשם, כי הרשימה נערכת בהגדרות.
function val(id) { var el = $('#' + id); return el ? String(el.value).trim() : ''; }

function checked(id) { var el = $('#' + id); return !!(el && el.checked); }

function nullable(v) { return v === '' ? null : v; }

// ── טלפון — קידומת ומספר, ספרות בלבד: קידומת שמתחילה ב-0 — מספר ישראלי, ואחרת — קידומת מדינה (ה-+ נוסף לבד) ──
// נשמר «קידומת-מספר» (054-8121040 · +1-2125551234), ונקרא בכל צורה שנרשמה (מקפים, רווחים, 972+, 00)
var PHONE_IL = ['050', '051', '052', '053', '054', '055', '056', '058', '059', '072', '073', '074', '076', '077', '078', '079',
                '02', '03', '04', '08', '09'];
function phoneDigits(s) { return String(s || '').replace(/\D/g, ''); }
function phoneSplit(s) {
  var raw = String(s || '').trim(), d = phoneDigits(raw);
  if (!d) return { pre: '', num: '' };
  var intl = /^(\+|00)/.test(raw), groups = raw.replace(/^(\+|00)/, '').split(/[\s-]+/).filter(Boolean);
  if (intl && d.replace(/^00/, '').indexOf('972') === 0) { d = '0' + d.replace(/^00/, '').slice(3); intl = false; groups = []; }
  else if (intl) { d = d.replace(/^00/, ''); return groups.length > 1 ? { pre: phoneDigits(groups[0]), num: phoneDigits(groups.slice(1).join('')) } : { pre: d, num: '' }; }
  if (groups.length > 1 && /^0\d{1,2}$/.test(groups[0])) return { pre: groups[0], num: phoneDigits(groups.slice(1).join('')) };
  var pre = '';
  PHONE_IL.forEach(function (p) { if (d.indexOf(p) === 0 && p.length > pre.length) pre = p; });
  if (!pre) pre = d.slice(0, 3);
  return { pre: pre, num: d.slice(pre.length) };
}
function phoneIntl(x) { return !!x.pre && x.pre.charAt(0) !== '0'; }
// לשמירה — מהקידומת והמספר שבטופס, ספרות בלבד
function phoneJoin(pre, num) { var x = { pre: phoneDigits(pre), num: phoneDigits(num) }; return (phoneIntl(x) ? '+' : '') + x.pre + '-' + x.num; }
// המספר הבינלאומי בספרות — לוואטסאפ ולחיוג
function phoneE164(s) { var x = phoneSplit(s); return phoneIntl(x) ? x.pre + x.num : '972' + (x.pre + x.num).slice(1); }
function phoneTel(s) { var x = phoneSplit(s); return 'tel:' + (phoneIntl(x) ? '+' + x.pre + x.num : x.pre + x.num); }
function phoneWa(s) { return 'https://wa.me/' + phoneE164(s); }

// ic — שם אייקון מהסט (מסך ריק נושא את אייקון המסך שלו).
// המצב הריק — תקן אחד בכל האפליקציה: רשימה שעוד אין בה כלום — «אין עדיין <רבים>»;
// חיפוש או סינון בלי תוצאה — «אין <יחיד> התואם את החיפוש או הסינון»; האייקון — של המסך, כמו בסרגל.
function emptyBox(ic, text) {
  return '<div class="empty"><span class="big">' + icon(ic) + '</span>' + esc(text) + '</div>';
}
// רשימה קטנה בתוך כרטיס — שורת טקסט קטנה, בלי אייקון, באותו נוסח.
function emptyHint(text) { return '<div class="hint">' + esc(text) + '</div>'; }

// ── השהייה — כפתור אחד ותגית אחת, בכל מקום שמוציאים שורה מהחשבון בלי למחוק אותה (שורת תכנית «לא רלוונטי») ──
function pauseBtnHTML(act, attrs, on, offLabel, onLabel) {
  var l = on ? onLabel : offLabel;
  // כמו בנגן: מושהה — סימן ההפעלה, ולחיצה משחררת; פעיל — סימן ההשהייה
  return '<button type="button" class="pause-btn' + (on ? ' on' : '') + '" data-act="' + act + '" ' + attrs + ' aria-pressed="' + !!on + '" title="' + esc(l) + '" aria-label="' + esc(l) + '">' + icon(on ? 'play' : 'pause') + '</button>';
}
function pauseTagHTML(label) { return '<span class="pause-tag">' + icon('pause') + esc(label) + '</span>'; }

// ── בורר הכרטיס ──
// רשימה שנבנית בכל הקלדה ולא select — בורר עם מאות אפשרויות אינו שמיש במובייל.
function donorComboItems() {
  return gSortDonors(state.donors, 'abc').map(function (d) {
    return { value: d.client_id, label: d.name, sub: d.phone || DONOR_NO_PHONE,
             find: [d.name, d.phone || '', d.ambassador || ''].join('\n') };
  });
}
var DONOR_COMBO = { val: true, max: 30, items: donorComboItems, make: donorNewOpen,
  makeLabel: function (q) { return DONOR_NEW_LABEL + (q ? ' — "' + q + '"' : ''); } };
// בתכנית — בחירת הכרטיס ממלאת את השגריר מהכרטיס, וניתן לשנותו; התלות כאן ולא בסגור פר-פתיחה, שמתיישן כשהרכיב משתנה.
comboDef('donor-plan', Object.assign({}, DONOR_COMBO, { pick: function (it) {
  var d = it ? donorById(it.value) : null, sel = $('#pl-amb');
  if (sel && d && d.ambassador) sel.value = d.ambassador;
} }));

function donorFieldHTML(id, kind, donorId) {
  var d = donorId ? donorById(donorId) : null;
  return comboHTML(kind, { id: id, label: 'שם — חיפוש כרטיס או שם חופשי', placeholder: 'חיפוש כרטיס או שם חופשי…',
                           picked: d ? { value: d.client_id, label: d.name } : null }) +
    '<div class="new-donor" data-new-donor="' + esc(id) + '"></div>';
}

// הטופס נבנה כשנפתח ויורד בביטול — כפתור שמירה מוסתר שנשאר בעץ היה נבחר במקש.
function donorNewOpen(q, root) {
  var box = $('[data-new-donor="' + root.id + '"]');
  if (!box) { console.error('[donor] אין מקום לטופס כרטיס חדש — #' + root.id); return; }
  box.innerHTML = '<div class="new-donor-form" data-ks>' +
      '<div class="new-donor-title">כרטיס חדש</div>' +
      '<div class="f2">' +
        '<label class="fld"><span>שם</span><input class="inp" data-new-donor-name value="' + esc(q) + '"></label>' +
        '<label class="fld"><span>טלפון</span><input class="inp" data-new-donor-phone inputmode="tel"></label>' +
      '</div>' +
      '<div class="btnrow"><button type="button" class="btn sm" data-act="donor-new-save" data-id="' + esc(root.id) + '" data-ksave>' + icon('plus') + 'הוספה</button>' +
      '<button type="button" class="btn ghost sm" data-act="donor-new-cancel" data-id="' + esc(root.id) + '" data-kesc>ביטול</button></div>' +
    '</div>';
  $('[data-new-donor-name]', box).focus();
}

function donorNewCancel(id) {
  var box = $('[data-new-donor="' + id + '"]'), root = $('#' + id);
  if (box) box.innerHTML = '';
  if (root) $('[data-combo-q]', root).focus();
}

function donorNewSave(id) {
  var box = $('[data-new-donor="' + id + '"]');
  if (!box) { console.error('[donor] אין טופס כרטיס חדש — #' + id); return; }
  var name = $('[data-new-donor-name]', box).value.trim();
  var phone = $('[data-new-donor-phone]', box).value.trim();
  if (!name) { toast(MSG_NEED_NAME, null, 'warn'); return; }
  return insert('g_donors', { name: name, phone: phone || null, affiliations: [], starred: false })
    .then(function (d) {
      box.innerHTML = '';
      comboSet(id, { value: d.client_id, label: d.name });
      toast(MSG_DONOR_CREATED, null, 'good');
    })
    .catch(errToast);
}

// ── משותף למסכים ──
function viewBare(html) {
  shellBare(true);
  var fab = $('#app > .fab');
  if (fab) fab.remove();
  $('#view').innerHTML = html;
}

// חיפוש וסינון הכרטיסים — לפי שם, ולפי שייכות.
// סינון ההתחייבויות — סעיף (`s:`) או סוג (`t:`): כרטיס שיש לו התחייבות כזו.
function donorMatches(q, aff, mode, pf) {
  q = String(q || '').trim().toLowerCase();
  var pk = pf ? (pf.slice(0, 2) === 's:' ? 'section' : 'pledge_type') : '', pv = pf ? pf.slice(2) : '';
  var list = state.donors.filter(function (d) {
    if (aff && (d.affiliations || []).indexOf(aff) < 0) return false;
    if (pk && !pledgesOfDonor(d.client_id).some(function (p) { return p[pk] === pv; })) return false;
    return !q || String(d.name || '').toLowerCase().indexOf(q) >= 0;
  });
  return gSortDonors(list, mode);
}

// ── אמצעי התשלום ──
// האייקון — של הליבה לפי מילה בשם, ולאמצעים שאינם תשלום ישיר — מ-PAY_OTHER
function payIcon(m) { var o = PAY_OTHER.filter(function (x) { return x[0] === m; })[0]; return o ? o[1] : methodIcon(m); }
// הבחירה — רשת האמצעים שבהגדרות, ומתחתיה «בדרך אחרת» (PAY_OTHER); הערך בשדה הנסתר target
function payMethodsHTML(target, cur, list) {
  var other = PAY_OTHER.map(function (x) { return x[0]; }), oth = other.indexOf(cur) >= 0, ico = function (l) { return icon(payIcon(l)); };
  return methodGridHTML({ target: target, list: list.filter(function (x) { return other.indexOf(x) < 0; }), cur: oth ? '' : cur, label: 'אמצעי', ico: ico }) +
    '<h4 class="steps-h mv-other">בדרך אחרת</h4>' + methodGridHTML({ target: target, list: other, cur: oth ? cur : '', label: 'בדרך אחרת', ico: ico });
}

export { payIcon, payMethodsHTML, feeBal, loanHasFee, loanDirect, loanViaMonth, lenderOf, brokerRule, loanBrokerRule, feeOn, feeRate, feeRule, loanBroker, loanBrokerBy, pauseBtnHTML, pauseTagHTML, canSettings, isManagerAmb, shtManagers, phoneDigits, phoneIntl, phoneJoin, phoneSplit, phoneTel, phoneWa, assigneeList, assigneeNames, settingJson, donorNextDate, dateById, datesByMonth, datesOf, dateOthers, dateUnlink, loanBalance, loanSettleBy, loanInterest, loanLeft, loanTotal, loanCheckList, loanPlan, loanVia, loanCurMonth, loanDueMonth, loanFlow, loanIsChecks, loanDebt, loanMovesOf, loanPaidBy, loanTakenMonth,
         $, applyMirrorToState, checked, collectedForPledge, datalistHTML, dmyDate, donorById,
         donorFieldHTML, donorLeft, donorMatches, donorName, donorNewCancel, donorNewSave, donorPaid,
         donorTotal, emptyBox, emptyHint, gSortBudget, gSortDonors, gSortEvents, gSortGroups, gSortLoanMoves, gSortLoans, gSortNotes, gSortPlan, gSortPledges,
         gSortTasks, gSortTxns, ils, initials, insert, leftForPledge, listDef, lookupById, lookupLabels,
         lookupPut, lookupRows, mirrorHasData, monthAmount, monthKeyOf, monthLabel, monthTxns, monthTxnsInit, nextSort, nullable,
         nowISO, num, ok, pendRowKey, planActual, planGroup, planPaid, planOfMonth, pledgeById, pledgeStatus, pledgesOfDonor,
         rowPendingKey, selectHTML, shiftMonth, softDelete, statusClass, stripRows, sum, syncNow,
         tableMeta, TARGET_BONUS_KEY, TARGET_DEFAULT_KEY, targetBonus, txnSoLabel, txnWhen, targetDefault, txnsOfDonor, txnsOfPledge, uniqSorted, update, upsertBy, val, viewBare };
