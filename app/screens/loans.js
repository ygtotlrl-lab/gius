// app/screens/loans.js — הלוואות
import { richHTML, richShow } from '../../core/rich.js';
import { MSG_SAVED_LOCAL, dayToday, readNum } from '../../core/util.js';
import { pendTag, runSave } from '../../core/sync.js';
import { centerLetters, amtSet, ask, cardWinHTML, closeModal, comboDef, comboHTML, comboValue, esc, methodGridHTML, methodIcon, openModal, receiptHTML, toast } from '../../core/ui.js';
import { APP_FIRST_MONTH, LOAN_KINDS, LOAN_VIA, MSG_LOAN_VIA, MSG_PLAN_AMT, MONTH_SHORT, LOAN_STATUSES, MSG_AMOUNT_POSITIVE, MSG_CK_AMT, MSG_CK_COUNT, MSG_CK_FIRST, MSG_LOAN_KIND, MSG_CK_SUM_PRE, MSG_LOAN_STATUS, MSG_LOAN_TAKEN, MSG_NEED_MOVE_AMOUNT, MSG_NEED_MOVE_DATE, MSG_NEED_LENDER, BROKER_PARTS, LK_BROKER,
         MSG_DELETE_ACT, MSG_DELETED, MSG_DEL_LOAN_MOVE, MSG_DEL_MOVE_NOFEE, TTL_MOVE_EDIT, MSG_PICK_WHEN, MSG_NEED_LOAN_PICK, LK_METHOD, METHOD_SO } from '../constants.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { debtKindsHTML } from '../debt.js';
import { stepsBad, stepsDay, stepsField, stepsList, stepsOpen } from '../../core/steps.js';
import { feeWhen, feeFieldsHTML, feeRead, feeSync } from '../fees.js';
import { contactBandHTML, contactBandInner } from '../band.js';
import { $, dmyDate, donorById, initials, emptyBox, emptyHint, gSortDonors, gSortLoans, ils, insert, loanBalance, loanCheckList, loanInterest, loanLeft, loanTotal, loanCurMonth, loanDueMonth, loanDebt, loanFlow, loanIsChecks, loanMovesOf, loanPaidBy, loanPlan, feeBal, loanHasFee, loanDirect, loanViaMonth, lenderOf, brokerRule, feeOn, feeRate, feeRule, loanBroker, loanBrokerBy, loanBrokerRule, lookupLabels, lookupRows, loanSettleBy, loanTakenMonth, loanVia,
         monthKeyOf, monthLabel, nextSort, nullable, pendRowKey, selectHTML, shiftMonth, softDelete, sum, update, val } from '../domain.js';

// תאריך מלא, או חודש בלבד כשהיום אינו ידוע.
function loanWhen(l, k) {
  if (l[k + '_date']) return dmyDate(l[k + '_date']);
  var m = l[k + '_month'];
  return m ? mmYYYY(m) : '';
}
function mmYYYY(m) { return m ? m.slice(5, 7) + '/' + m.slice(0, 4) : ''; }

// שדה תאריך, ולצדו חודש בלבד — אחד מהשניים נשמר; תאריך שנבחר ממלא את החודש שלצדו.
function whenFieldsHTML(id, label, l, k) {
  return '<div class="f2">' +
    '<label class="fld"><span>' + label + '</span><input class="inp" type="date" id="' + id + '" data-chg="when-date" data-m="' + id + '-m" value="' + esc(l && l[k + '_date'] ? l[k + '_date'] : '') + '"></label>' +
    '<label class="fld"><span>או חודש בלבד</span><input class="inp" type="month" id="' + id + '-m" value="' + esc(l && l[k + '_month'] ? l[k + '_month'] : '') + '"></label>' +
  '</div>';
}


// החישוב — ב-domain.js (גם הדשבורד קורא אותו); כאן — הקיצורים של המסך.
var curMonth = loanCurMonth, movesOf = loanMovesOf, checkList = loanCheckList;
function lastCheckMonth(l) { var c = checkList(l); return c.length && c[c.length - 1].m || ''; }
// הטווח בגרפים — מהחודש הראשון של האפליקציה ועד שלושה חודשים קדימה, מתוכננים לפי תאריכי הפירעון.
var LOAN_AHEAD = 3;
function loanMonths() {
  var out = [], k = APP_FIRST_MONTH, end = shiftMonth(curMonth(), LOAN_AHEAD);
  while (k <= end) { out.push(k); k = shiftMonth(k, 1); }
  return out;
}
function kShort(v) {
  var a = Math.abs(v);
  return a >= 1e6 ? (Math.round(v / 1e5) / 10) + 'M' : a >= 1000 ? Math.round(v / 1000) + 'K' : String(Math.round(v));
}
function signed(v) { return (v < 0 ? '−' : '') + ils(Math.abs(v)); }

// ── מצב ההלוואות — עיגולים, ומתחת לכל אחד הכותרת והשינוי; הסכומים בצבעם: אדום — חוב והלוואות,
// ירוק — החזרים, נטו של החזר וסגירת חוב, וזהב — עלויות המימון (היתר עסקה ודמי התפשרות); ההסבר — בכפתור המידע ──
function startMonth() { return shiftMonth(APP_FIRST_MONTH, -1); }
function debtChg(kind) { return loanDebt(curMonth(), kind) - loanDebt(startMonth(), kind); }
function chgTxt(c) { return c > 0 ? 'עלה ב־' + kShort(c) : c < 0 ? 'ירד ב־' + kShort(-c) : 'ללא שינוי'; }
// עיגול עם k — כפתור שפותח את התנועות שמאחוריו בחלון (`state.lnWin`)
function dot(o) {
  var tag = o.k ? 'button' : 'div';
  return '<' + tag + (o.k ? ' type="button" data-act="ln-win" data-k="' + o.k + '"' : '') + ' class="ln-dot ' + o.tone + '" title="' + esc(o.t + ' ' + ils(o.v)) + '"><span class="ln-dot-c"><b class="nc">' + esc(o.neg ? '−' + kShort(Math.abs(o.v)) : kShort(o.v)) + '</b></span>' +
    '<span class="ln-dot-t">' + esc(o.t) + '</span>' + (o.sub ? '<small class="' + (o.subTone || '') + '">' + [].concat(o.sub).map(esc).join('<br>') + '</small>' : '') + '</' + tag + '>';
}
// מתחילת התקופה — סכום עלויות המימון מהחודש הראשון ועד החודש הנוכחי, לכל רכיב
function finSince(k) {
  var cur = curMonth(), m = APP_FIRST_MONTH, t = 0;
  while (m <= cur) { t += loanFlow(m)[k]; m = shiftMonth(m, 1); }
  return t;
}
// המלווה — אותו מפתח בספירה וברשימה: הכרטיס שההלוואה משויכת אליו, ובלעדיו — השם
function lenderKey(l) { return l.donor_client_id ? 'd:' + l.donor_client_id : 'n:' + String(l.lender || '').trim(); }
// בין העיגולים לרשימה — «הלוואות פתוחות»: מלווים והלוואות שנותר בהם להחזיר, ומתחת, בקטן — מתוך כמה בסך הכל; בלי הסינון
function loanCountHTML() {
  var cur = curMonth(), all = {}, open = {}, n = 0;
  state.loans.forEach(function (l) {
    var k = lenderKey(l);
    all[k] = 1;
    if (loanLeft(l, cur) > 0) { open[k] = 1; n++; }
  });
  var box = function (v, t, of) { return '<div><b>' + v + '</b><span>' + t + '</span><small>מתוך ' + of + '</small></div>'; };
  return '<div class="card ln-count"><h2>הלוואות פתוחות</h2>' + box(Object.keys(open).length, 'מלווים', Object.keys(all).length) +
    box(n, 'הלוואות', state.loans.length) + '</div>';
}
// שתי שורות של חמישה עיגולים, כמו בכרטיסים — כותרת ומשנה אחידות בכל עיגול, ולכן בלי כפתור הסבר:
// «מתחילת התקופה ועד היום» — החוב בכל ההלוואות ולפי הסוג (ומתחתיו כמה עלה או ירד), והיתר העסקה ודמי ההתפשרות שנצברו;
// «החודש» — החזרים, הלוואות, נטו, היתר עסקה ודמי התפשרות — אותם שמות, וכל אחד לפי הסוג.
// הצבעים: אדום — חוב והלוואות · ירוק — החזרים וחוב שקטן · זהב — עלויות המימון.
function loanDashHTML() {
  var cur = curMonth(), f = loanFlow(cur), dc = debtChg(null), lc = debtChg('long'), ic = debtChg('inst');
  var tone = function (c) { return c > 0 ? 'bad' : c < 0 ? 'ok' : ''; };
  var split = function (a, b) { return ['הסדר ' + kShort(a), 'צ׳קים ' + kShort(b)]; };
  var row = function (h, list) { return '<div class="ln-dots-h">' + esc(h) + '</div><div class="ln-dots cs-dots">' + list.map(dot).join('') + '</div>'; };
  return '<div class="ln-dash">' +
    row('מתחילת התקופה ועד היום', [
      { t: 'כל ההלוואות', v: loanDebt(cur), tone: 'bad', sub: chgTxt(dc), subTone: tone(dc) },
      { t: 'בצ׳קים', v: loanDebt(cur, 'inst'), tone: 'bad', sub: chgTxt(ic), subTone: tone(ic) },
      { t: 'בהסדר או תאריך', v: loanDebt(cur, 'long'), tone: 'bad', sub: chgTxt(lc), subTone: tone(lc) },
      { t: 'היתר עסקה', v: finSince('interest'), tone: 'gold' },
      { t: 'דמי התפשרות', v: finSince('settle'), tone: 'gold' }]) +
    row('החודש — ' + monthLabel(cur), [
      { t: 'החזרים', v: f.repaid, tone: 'ok', sub: split(f.repLong, f.repInst), k: 'rep' },
      { t: 'הלוואות', v: f.added, tone: 'bad', sub: split(f.long, f.inst), k: 'add' },
      { t: 'נטו', v: f.net, neg: f.net < 0, tone: f.net > 0 ? 'bad' : 'ok', sub: f.net > 0 ? 'החוב גדל' : f.net < 0 ? 'החוב קטן' : 'ללא שינוי' },
      { t: 'היתר עסקה', v: f.interest, tone: 'gold', sub: split(f.intLong, f.intInst) },
      { t: 'דמי התפשרות', v: f.settle, tone: 'gold', sub: split(f.setLong, f.setInst) }]) +
    '</div>';
}

// ── הגרפים — חלון אחד: צפי ההחזרים לרבעון הקרוב, ומתחתיו החוב בסוף כל חודש; החודשים הבאים מקווקוים — מתוכננים.
// בשניהם — עמודה אחת לחודש, בשני צבעים: הסדר או תאריך (כחול, בתחתית) וצ׳קים (סגול, מעליו); מעליה הסכום הכולל,
// מתחתיה שני הסכומים בצבעיהם, והמקרא — מתחת לגרף ──
function hFr(v, max) { return Math.round(Math.min(1, Math.max(0, v || 0) / max) * 1000) / 1000; }
function monthLab(m) { var p = m.split('-'); return MONTH_SHORT[+p[1] - 1] + ' ' + p[0].slice(2); }
// נקודת ההתחלה — «תחילת <החודש הראשון>»: החוב בסוף החודש שלפניו, כך שהגרף מתחיל מאותה נקודה שממנה נמדד «מתחילת התקופה»
function startLab() { return 'תחילת ' + monthLab(APP_FIRST_MONTH); }
// עמודה בלי סכום אינה מצוירת — בחודש מתוכנן המסגרת המקווקות הייתה נשארת כקו
function stackColHTML(o, max, what) {
  var cur = curMonth(), all = o.long + o.inst, h = hFr(all, max);
  var seg = function (v, cls) { return v > 0 ? '<span class="ln-stp ' + cls + '" style="flex-grow:' + hFr(v, all) + '"></span>' : ''; };
  var plot = all > 0 ? '<span class="ln-stk" style="--v:' + h + '" title="' + esc(what + ' ' + ils(all) + ' · הסדר או תאריך ' + ils(o.long) + ' · צ׳קים ' + ils(o.inst)) + '">' +
      seg(o.long, 'ln-a') + seg(o.inst, 'ln-b') + '</span>' +
      '<span class="fl-vals" style="--v:' + h + '"><b class="ln-tot">' + esc(kShort(all)) + '</b></span>' : '';
  var parts = all > 0 ? '<b class="ln-a">' + esc(kShort(o.long)) + '</b><b class="ln-b">' + esc(kShort(o.inst)) + '</b>' : '';
  return '<div class="fl-col' + (o.m > cur ? ' ln-future' : '') + (o.m === cur ? ' ln-now' : '') + (o.lab ? ' ln-start' : '') + '">' +
    '<div class="fl-plot">' + plot + '</div><div class="ln-parts">' + parts + '</div>' +
    '<div class="fl-lab">' + esc(o.lab || (o.m === cur ? 'היום' : monthLab(o.m))) + '</div></div>';
}
var FC_MONTHS = 3;
function track(list, what, max) {
  return '<div class="fl-hist"><div class="fl-scroll" tabindex="0"><div class="fl-track">' + list.slice().reverse().map(function (x) { return stackColHTML(x, max * 1.2, what); }).join('') + '</div></div></div>';
}
function legendHTML(plan) {
  return '<div class="fl-legend ln-lg-bot"><div class="fl-lg"><span><i class="ln-k dbar"></i>הסדר או תאריך</span><span><i class="ln-k ibar"></i>צ׳קים</span>' +
    (plan ? '<span><i class="ln-k plan"></i>מקווקו — מתוכנן לפי תאריכי הפירעון והתשלומים</span>' : '') + '</div></div>';
}
function chartsBodyHTML() {
  var cur = curMonth(), fc = [];
  for (var i = 0; i < FC_MONTHS; i++) {
    var m = shiftMonth(cur, i), f = loanFlow(m, true);
    fc.push({ m: m, long: f.repLong, inst: f.repInst });
  }
  var fcTot = sum(fc, function (o) { return o.long + o.inst; }), fmax = 1;
  fc.forEach(function (o) { fmax = Math.max(fmax, o.long + o.inst); });
  var s0 = startMonth(), debt = [{ m: s0, lab: startLab(), long: loanDebt(s0, 'long'), inst: loanDebt(s0, 'inst') }]
    .concat(loanMonths().map(function (m) { return { m: m, long: loanDebt(m, 'long'), inst: loanDebt(m, 'inst') }; })), dmax = 1;
  debt.forEach(function (o) { dmax = Math.max(dmax, o.long + o.inst); });
  return '<div class="ln-wsec"><h3>צפי ההחזרים לרבעון הקרוב<span class="sp">סה״כ ' + esc(ils(fcTot)) + '</span></h3>' +
      '<div class="ln-fc-chart">' + track(fc, 'החזרים', fmax) + '</div>' + legendHTML(false) + '</div>' +
    '<div class="ln-wsec"><h3>החוב בסוף כל חודש<span class="sp">היום ' + esc(ils(loanDebt(cur))) + '</span></h3>' +
      track(debt, 'החוב', dmax) + legendHTML(true) + '</div>' + debtKindsHTML();
}

// ── תאריכי פירעון — הסדר או תאריך: הלוואה שנקבע לה מועד — שורה אחת, ובתשלומים — שורה לכל תשלום שיש לו תאריך
// («תשלום X מתוך Y»); תשלום שהתנועות כיסו — יורד. באיחור — בראש ובאדום, ומה שמועדו בשנה הקרובה — כותרת לכל חודש וסכומו ──
function viaOf(l) { var v = loanVia(l); return LOAN_VIA.find(function (x) { return x[0] === v; }) || LOAN_VIA[3]; }
function dueItems() {
  var cur = curMonth(), today = dayToday(), items = [];
  state.loans.forEach(function (l) {
    if (loanIsChecks(l)) return;
    var v = viaOf(l), plan = loanPlan(l);
    if (plan.length) {
      plan.forEach(function (p) {
        if (!(p.left > 0) || !p.d) return;
        var late = p.d < today, sub = 'תשלום ' + p.i + ' מתוך ' + p.n;
        if (late) items.push({ m: '', late: true, l: l, a: p.left, sub: sub, v: v, d: p.d });
        else if (p.m <= shiftMonth(cur, 12)) items.push({ m: p.m, l: l, a: p.left, sub: sub, v: v, d: p.d });
      });
      return;
    }
    var bal = loanLeft(l, cur), d = loanDueMonth(l);
    if (!(bal > 0) || !d) return;
    var sub = '', dd = l.last_check_date || d;
    if (d < cur) items.push({ m: '', late: true, l: l, a: bal, sub: sub, v: v, d: dd });
    else if (d <= shiftMonth(cur, 12)) items.push({ m: d, l: l, a: bal, sub: sub, v: v, d: dd });
  });
  return items.sort(function (x, y) { return x.late !== y.late ? (x.late ? -1 : 1) : x.d < y.d ? -1 : x.d > y.d ? 1 : y.a - x.a; });
}
function dueBodyHTML() {
  var items = dueItems(), total = sum(items, function (it) { return it.a; });
  var h = '<div class="ln-wsec"><h3>בשנה הקרובה<span class="cnt">' + items.length + '</span><span class="sp">' + esc(ils(total)) + '</span></h3>' +
    '<p class="ln-lead">הלוואות בהסדר או תאריך שנקבע להן מועד, ובתשלומים — כל תשלום שיש לו תאריך. הלוואה בלי מועד אינה ברשימה — כדאי לקבוע לה מועד.</p>';
  if (!items.length) return h + emptyBox('loans', 'אין עדיין תאריכי פירעון בשנה הקרובה') + '</div>';
  // כותרת לכל חודש וסכומו, ובאיחור — כותרת אחת וסכומה, בראש
  var tot = {};
  items.forEach(function (it) { var g = it.late ? '' : it.m; tot[g] = (tot[g] || 0) + it.a; });
  var grp = function (it) { return (it.late ? 'באיחור — עבר המועד ולא נרשם החזר' : monthLabel(it.m)) + ' · ' + ils(tot[it.late ? '' : it.m]); };
  return h + '<div class="rc-list">' + receiptHTML(items.map(function (it) {
    return { group: grp(it), date: it.d, n: it.a, sign: '', method: it.v[1], ico: icon(it.v[2]),
             dashed: it.late, cls: it.late ? 'ln-late' : '',
             who: esc(lenderOf(it.l)), sub: esc(it.sub), act: 'loan-open', id: it.l.client_id };
  })) + '</div></div>';
}

// התנועות שמאחורי עיגולי «החודש» — «החזרים»: שורה לכל הלוואה שהוחזר בה החודש, בסכום הקרן שבעיגול (התאריך — התנועה האחרונה בחודש,
// ובצ׳קים — החודש); «הלוואות»: שורה לכל הלוואה שנלקחה החודש. סכום השורות — המספר שבעיגול.
var MONTH_WIN = { rep: 'החזרים', add: 'הלוואות' };
function monthItems(k) {
  var cur = curMonth(), prev = shiftMonth(cur, -1), out = [];
  state.loans.forEach(function (l) {
    var chk = loanIsChecks(l), v = chk ? ['', 'החזר צ׳קים', 'cheque'] : viaOf(l), a, d;
    if (k === 'add') {
      if (loanTakenMonth(l) !== cur) return;
      a = +l.amount || 0; d = l.taken_date || cur;
    } else {
      a = loanPaidBy(l, cur) - loanPaidBy(l, prev);
      if (!(a > 0)) return;
      var mv = movesOf(l.client_id).filter(function (m) { return m.move_date && monthKeyOf(m.move_date) === cur; })
        .map(function (m) { return m.move_date; }).sort();
      d = mv.length ? mv[mv.length - 1] : cur;
    }
    out.push({ l: l, a: a, d: d, v: v });
  });
  return out.sort(function (x, y) { return x.d < y.d ? 1 : x.d > y.d ? -1 : lenderOf(x.l).localeCompare(lenderOf(y.l), 'he'); });
}
function monthBodyHTML(k) {
  var items = monthItems(k), total = sum(items, function (it) { return it.a; });
  var h = '<div class="ln-wsec"><h3>' + esc(monthLabel(curMonth())) + '<span class="cnt">' + items.length + '</span><span class="sp">' + esc(ils(total)) + '</span></h3>';
  if (!items.length) return h + emptyBox('loans', k === 'add' ? 'אין עדיין הלוואות החודש' : 'אין עדיין החזרים החודש') + '</div>';
  return h + '<div class="rc-list">' + receiptHTML(items.map(function (it) {
    return { date: it.d, n: it.a, sign: '', method: it.v[1], ico: icon(it.v[2]), who: esc(lenderOf(it.l)), cls: k === 'add' ? 'ln-new' : '', act: 'loan-open', id: it.l.client_id };
  })) + '</div></div>';
}
function auxBodyHTML(k) { return k === 'chart' ? chartsBodyHTML() : MONTH_WIN[k] ? monthBodyHTML(k) : dueBodyHTML(); }

// המלווה — הכרטיס שההלוואה משויכת אליו (`donor_client_id`), ובלעדיו — השם שהוקלד (`lender`)
function loanMatches() {
  var q = String(state.loansQ || '').trim().toLowerCase();
  var st = state.loansStatus;
  var list = state.loans.filter(function (l) {
    if (st && l.status !== st) return false;
    return !q || lenderOf(l).toLowerCase().indexOf(q) >= 0;
  });
  return state.loansSort ? loanSort(list, state.loansSort) : gSortLoans(list, 'name');
}
// המיון — תאריך לקיחה (החדש ראשון) · תאריך סיום (הקרוב ראשון; בתשלומים — התשלום האחרון) · סטטוס; בלי ערך — בסוף
var LOAN_SORTS = [['taken', 'תאריך לקיחה'], ['end', 'תאריך סיום'], ['status', 'סטטוס']];
function endKey(l) {
  if (loanIsChecks(l)) { var m = lastCheckMonth(l); return m ? m + '-01' : ''; }
  return l.last_check_date || (l.last_check_month ? l.last_check_month + '-01' : '');
}
function loanSort(list, mode) {
  var key = mode === 'taken' ? function (l) { return l.taken_date || (l.taken_month ? l.taken_month + '-01' : ''); } : mode === 'end' ? endKey : null;
  var st = function (l) { var i = LOAN_STATUSES.indexOf(l.status); return i < 0 ? LOAN_STATUSES.length : i; };
  // בלי ערך — בסוף, לפי א״ב
  return list.slice().sort(function (a, b) {
    var r = 0;
    if (key) { var x = key(a), y = key(b); r = !x || !y ? (x ? 0 : 1) - (y ? 0 : 1) : (mode === 'taken' ? (y < x ? -1 : y > x ? 1 : 0) : (x < y ? -1 : x > y ? 1 : 0)); }
    else r = st(a) - st(b);
    return r || lenderOf(a).localeCompare(lenderOf(b), 'he');
  });
}

// המסך: בראש — רכיב אחד: חיפוש וסינון, ומתחתם העיגולים ושני כפתורים (הגרפים · תאריכי פירעון) שפותחים חלון;
// ואחריו ההלוואות — לפי אנשים, קבוע.
function viewLoans() {
  var dues = dueItems().length;
  var h = '<section class="card ln-top">' +
      '<div class="ln-tools"><label class="search-box"><input aria-label="חיפוש לפי מלווה" class="inp search" id="loans-q" data-inp="loans-q" placeholder="חיפוש לפי מלווה" value="' + esc(state.loansQ) + '">' +
        '<span class="search-ic">' + icon('search') + '</span></label>' +
        selectHTML('loans-status', LOAN_STATUSES, state.loansStatus, 'סינון', 'loans-status') +
        '<select class="inp" id="loans-sort" data-chg="loans-sort" aria-label="מיון"><option value="">מיון</option>' + LOAN_SORTS.map(function (o) {
          return '<option value="' + o[0] + '"' + (state.loansSort === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('') + '</select></div>' +
      loanDashHTML() +
      '<div class="ln-wbtns">' +
        '<button class="btn soft" data-act="ln-win" data-k="chart">' + icon('chart') + 'גרף הלוואות</button>' +
        '<button class="btn soft" data-act="ln-win" data-k="due">' + icon('calendar') + 'תאריכי פירעון' + (dues ? '<span class="cnt">' + dues + '</span>' : '') + '</button>' +
      '</div></section>' + loanCountHTML() +
    '<section class="ln-list" id="loans-list">' + loansBodyHTML() + '</section>';
  if (state.lnWin) h += auxWinHTML();
  if (state.loansOpen) h += loanWinHTML(state.loansOpen === 'new' ? null : state.loans.find(function (l) { return l.client_id === state.loansOpen; }) || null);
  return h;
}

// פרטי ההלוואה, שורה אחרי שורה — לפי מה שמולא בה
// הכלל במילים — התעריף שחל החודש, ובאחוז גם כמה יוצא היום; ואחריו השינויים שעוד לא הגיעו
function feeTxt(r, l) {
  var cur = curMonth(), x = feeRate(r, cur), bal = l ? feeBal(l, cur) : 0;
  return x + '%' + (x > 0 && bal > 0 ? ' — ' + ils(bal * x / 100 / (r.every === 'year' ? 1 : 12)) + (r.every === 'year' ? ' פעם בשנה' : ' לחודש') : '') +
    r.steps.filter(function (s) { return s.m > cur; }).map(function (s) { return ', ומ־' + mmYYYY(s.m) + ' ' + (+s.p || 0) + '%'; }).join('');
}
function loanLines(l, withName) {
  var cur = curMonth(), out = [], when = loanWhen(l, 'taken');
  // סוג ההחזר — «החזר בצ׳קים», או «החזר בהסדר או תאריך (<האופן>)»
  if (l.kind) out.push(l.kind === 'checks' ? 'החזר בצ׳קים' : 'החזר בהסדר או תאריך (' + viaOf(l)[1] + ')');
  if (when) out.push('תאריך לקיחה: ' + when);
  if (l.kind === 'checks' && +l.check_count) {
    var c = checkList(l), uneq = Array.isArray(l.check_amounts) && l.check_amounts.length;
    out.push(uneq ? 'תשלומים לא שווים: ' + c.length + ', סה״כ ' + ils(loanTotal(l)) : 'תשלומים שווים: ' + c.length + ', כל אחד ע״ס ' + ils(l.check_amount));
    var done = c.filter(function (x) { return x.m && x.m <= cur; }).length;
    if (l.first_check_month) out.push('בוצעו: ' + done + ' תשלומים · מ־' + mmYYYY(l.first_check_month) + ' עד ' + mmYYYY(lastCheckMonth(l)));
  }
  var plan = loanPlan(l);
  if (plan.length) {
    var eq = plan.every(function (p) { return p.a === plan[0].a; });
    out.push(eq ? 'תשלומים שווים: ' + plan.length + ', כל אחד ע״ס ' + ils(plan[0].a) : 'תשלומים לא שווים: ' + plan.length + ', סה״כ ' + ils(loanTotal(l)));
    out.push('נפרעו: ' + plan.filter(function (p) { return !(p.left > 0); }).length + ' מתוך ' + plan.length);
  } else if (l.kind === 'long' && loanWhen(l, 'last_check')) out.push('מועד ההחזר: ' + loanWhen(l, 'last_check'));
  var i = loanInterest(l);
  if (i > 0) out.push('היתר עסקה: ' + ils(i));
  var r = feeRule(l), br = loanBroker(l);
  if (l.kind === 'long' && feeOn(r)) out.push('דמי התפשרות: ' + feeTxt(r, l) + (r.cap ? ', ' + r.cap + ' תשלומים' : ''));
  if (br) out.push('מתווך: ' + (withName ? br.label + ' — ' : '') + (+l.broker_pct > 0 ? feeTxt(loanBrokerRule(l), l) : 'עוד לא נקבע אחוז'));
  if (br && l.broker_via && l.kind === 'long' && feeOn(r)) out.push('דרך המתווך: ' + (l.broker_via.k === 'all' ? 'כל דמי ההתפשרות' : ils(loanDirect(l, feeBal(l, cur))) + ' ישירות למלווה, והשאר למתווך'));
  if (l.kind === 'long') { var mv = sum(movesOf(l.client_id), function (m) { return m.amount; }); if (mv) out.push('הוחזר: ' + ils(mv)); }
  if (l.note) out.push('הערה: ' + l.note);
  return out;
}
// השורה — מלווה (גדול) · הסכום · אייקון סוג ההחזר, ובצד השני הנותר להחזיר (בולט) והסטטוס; ומתחת — הפירוט. פס צבע בקצה לפי הסוג.
// שורת פירוט — שם השדה מודגש, והערך אחריו רגיל
function lineHTML(x) {
  var i = x.indexOf(': ');
  return '<span>' + (i > 0 ? '<b>' + esc(x.slice(0, i + 1)) + '</b> ' + richShow(x.slice(i + 2)) : esc(x)) + '</span>';
}
// השורה — הסכום ואייקון סוג ההחזר בימין, ובצד השני הנותר להחזיר (בולט) והסטטוס; ומתחת — הפירוט. שם המלווה — מעל הרכיב, לא בשורה.
function loanRowHTML(l, cur, withName) {
  var lines = loanLines(l, withName), done = +l.amount > 0 && loanLeft(l, cur) <= 0;
  return '<button class="ln-row' + (l.kind ? ' k-' + l.kind : '') + (done ? ' done' : '') + '" data-act="loan-open" data-id="' + esc(l.client_id) + '" aria-label="' + esc(lenderOf(l) + ' — ' + ils(l.amount)) + '">' +
    '<span class="ln-r-main">' + (withName ? '<b class="ln-r-name">' + esc(lenderOf(l)) + '</b>' : '') + '<span class="ln-r-top"><b class="ln-r-amt">' + esc(ils(l.amount)) + '</b>' + pendTag(pendRowKey('g_loans', l.client_id)) +
      (l.kind ? '<span class="ln-kic" title="' + esc(LOAN_KINDS[l.kind] + (l.kind === 'long' ? ' — ' + viaOf(l)[1] : '')) + '" aria-label="' + esc(LOAN_KINDS[l.kind]) + '">' + icon(l.kind === 'checks' ? 'cheque' : viaOf(l)[2]) + '</span>' : '') + '</span>' +
      (lines.length ? '<span class="ln-r-det">' + lines.map(lineHTML).join('') + '</span>' : '') + '</span>' +
    '<span class="ln-r-end"><small>נותר להחזיר</small><b>' + esc(ils(loanLeft(l, cur))) + '</b>' + (l.status ? '<span class="badge brand">' + esc(l.status) + '</span>' : '') + '</span>' +
  '</button>';
}
// הסיכום של כל מלווה, בגובה השם שלו, בלי רקע (ושל מתווך — מעל המלווים שלו, ובו גם מה שמגיע לו החודש) — כמו בפס הכרטיס: הלוואות (הקרן) · יתרה («נותר להחזיר» של ההלוואות שמתחת) ·
// עלות מימון: היתר העסקה כולו, ודמי ההתפשרות שנצברו מתחילת התקופה — כמו בעיגול שבראש המסך.
function personSumHTML(list, cur, broker) {
  var left = sum(list, function (l) { return loanLeft(l, cur); });
  var fin = sum(list, function (l) { return loanInterest(l) + loanSettleBy(l, cur) - loanSettleBy(l, startMonth()); });
  // המספרים בלבד, בעמודות קבועות — כך הם מתיישרים זה מתחת לזה בין מלווה למלווה; אפס — קו
  return '<span class="ln-psum' + (broker ? ' br' : '') + '">' + [['הלוואות', sum(list, function (l) { return +l.amount || 0; }), ''],
    ['יתרה', left, left > 0 ? 'bad' : ''], ['עלות מימון', fin, fin > 0 ? 'gold' : '']].map(function (x) {
    return '<span class="' + x[2] + '" title="' + esc('סה״כ ' + x[0] + ' ' + ils(x[1])) + '"><small>' + x[0] + '</small><b>' + (x[1] ? esc(Math.round(x[1]).toLocaleString('en-US')) : '—') + '</b></span>';
  }).join('') + '</span>';
}
// לפי אנשים, קבוע: אות גדולה לפני כל קבוצת אנשים שמתחילים בה, ולכל מלווה — רכיב לבן ובו ההלוואות שלו.
// קבוצה לכל כרטיס, ולכל שם חופשי כפי שהוקלד — שם חופשי אינו משויך לכרטיס מעצמו: אי אפשר לדעת שזה אותו אדם
function peopleHTML(list, cur, letters) {
  var groups = {}, order = [], h = '', letter = '';
  list.forEach(function (l) {
    var k = lenderKey(l);
    if (!groups[k]) { groups[k] = { name: lenderOf(l), list: [] }; order.push(k); }
    groups[k].list.push(l);
  });
  order.sort(function (a, b) { return groups[a].name.localeCompare(groups[b].name, 'he'); });
  order.forEach(function (k) {
    var g = groups[k], L = (g.name.trim().charAt(0) || '#');
    if (letters && L !== letter) { letter = L; h += '<div class="ln-letter" aria-hidden="true"><span><b class="lc">' + esc(L) + '</b></span></div>'; }
    h += '<div class="ln-person"><span class="ln-pn">' + esc(g.name) + (g.list.length > 1 ? ' <span class="cnt">' + g.list.length + '</span>' : '') + '</span>' + personSumHTML(g.list, cur) + '</div>' +
      '<div class="ln-pblock">' + g.list.map(function (l) { return loanRowHTML(l, cur); }).join('') + '</div>';
  });
  return h;
}
// מה מעבירים למתווך החודש — אחוזים · דמי התפשרות של מלווה · הסדר (`BROKER_PARTS`), וכל רכיב מסכם את כל ההלוואות שלו
function brokerPayHTML(own, cur) {
  var prev = shiftMonth(cur, -1), v = { pct: 0, all: 0, part: 0 };
  own.forEach(function (l) {
    v.pct += loanBrokerBy(l, cur) - loanBrokerBy(l, prev);
    if (l.broker_via) v[l.broker_via.k] += loanViaMonth(l, cur);
  });
  var L = Object.keys(v).filter(function (k) { return v[k] > 0; });
  if (!L.length) return '';
  return '<div class="br-sum ln-br-pay">' + (L.length > 1 ? L : []).map(function (k) { return '<div><span>' + esc(BROKER_PARTS[k]) + '</span><b>' + esc(ils(v[k])) + '</b></div>'; }).join('') +
    '<div class="on"><span>להעביר למתווך — ' + esc(monthLabel(cur)) + '</span><b>' + esc(ils(v.pct + v.all + v.part)) + '</b></div></div>';
}
function loansBodyHTML() {
  var list = loanMatches(), cur = curMonth();
  var h = '';
  if (!list.length) return '<div class="card">' + emptyBox('loans', state.loans.length ? 'אין הלוואה התואמת את החיפוש או הסינון' : 'אין עדיין הלוואות') + '</div>';
  // במיון — לא לפי אנשים: תאריך לקיחה או סיום — רשימה אחת, ושם המלווה בשורה; סטטוס — כותרת לכל סטטוס (במקום האות),
  // ובלי סטטוס — בסוף (זמני: מהיום הסטטוס חובה)
  if (state.loansSort === 'status') {
    var cur0 = '\u0000';
    list.forEach(function (l) {
      var k = LOAN_STATUSES.indexOf(l.status) >= 0 ? l.status : '';
      if (k !== cur0) { if (cur0 !== '\u0000') h += '</div>'; cur0 = k; h += '<div class="ln-letter ln-stat-h" aria-hidden="true"><span>' + esc(k || 'ללא סטטוס') + '</span></div><div class="ln-pblock">'; }
      h += loanRowHTML(l, cur, true);
    });
    h += '</div>';
  } else if (state.loansSort) {
    h += '<div class="ln-pblock">' + list.map(function (l) { return loanRowHTML(l, cur, true); }).join('') + '</div>';
  } else {
    // לפי האות; והלוואות עם מתווך — בסוף הרשימה, מקובצות תחתיו: הסיכום שלו, ומתחתיו המלווים שלו
    var by = {}, free = [];
    list.forEach(function (l) { var b = loanBroker(l); if (b) (by[b.client_id] = by[b.client_id] || []).push(l); else free.push(l); });
    h += peopleHTML(free, cur, true);
    lookupRows(LK_BROKER).forEach(function (b) {
      var own = by[b.client_id] || [];
      if (!own.length && (state.loansQ || state.loansStatus)) return;
      var r = brokerRule(b);
      h += '<section class="ln-broker"><div class="ln-br-h">' + icon('user') + '<b>' + esc(b.label) + '</b><span class="cnt">' + own.length + '</span>' + (r.every === 'year' ? '<small>מקבל פעם בשנה</small>' : '') +
        '<button type="button" class="ln-br-mg" data-act="broker-open" data-id="' + esc(b.client_id) + '">' + icon('settings') + 'ניהול</button></div>' +
        (own.length ? personSumHTML(own, cur, true) + brokerPayHTML(own, cur) + '<div class="ln-br-in">' + peopleHTML(own, cur, false) + '</div>' : '<div class="ln-br-in">' + emptyHint('אין עדיין הלוואות משויכות — מוסיפים ב«ניהול»') + '</div>') + '</section>';
    });
  }
  // בלי שורת סה״כ בתחתית — החוב כבר בעיגול «החוב הכללי» בראש המסך
  return h;
}

// התשלומים של ההלוואה — חודש · סכום · נפרע או עתידי; תשלום בלי חודש — «בלי תאריך», ואינו בצפי.
function checksHTML(l, moves) {
  var cur = curMonth(), c = checkList(l);
  if (!c.length) return '<div class="ln-sub">תשלומים</div>' + emptyHint('אין עדיין תשלומים — מגדירים בעריכת ההלוואה');
  return '<div class="ln-sub">תשלומים</div><div class="ln-cks">' + c.map(function (x) {
    var done = x.m && x.m <= cur;
    return '<div class="ln-ck' + (done ? ' done' : '') + '" title="תשלום ' + x.i + ' מתוך ' + x.n + '">' +
      '<span class="ln-ck-m">' + esc(x.i + ' · ' + (x.m ? monthLab(x.m) : 'בלי תאריך')) + '</span>' +
      '<b>' + esc(ils(x.a)) + '</b><small>' + (done ? 'נפרע' : x.m ? 'עתידי' : 'אינו בצפי') + '</small></div>';
  }).join('') + '</div>';
}

// רשת האמצעים — כמו בתשלום להתחייבות, בלי הו״ק: החזר נרשם אחד אחד
function moveMethodsHTML(target, cur) {
  return methodGridHTML({ target: target, list: lookupLabels(LK_METHOD).filter(function (x) { return x !== METHOD_SO; }), cur: cur, label: 'אמצעי', ico: function (l) { return icon(methodIcon(l)); } });
}
// עריכת תשלום — סכום · תאריך · אמצעי · הערה, ומחיקה.
function formLoanMove(m) {
  openModal(TTL_MOVE_EDIT,
    '<div class="f2">' +
      '<label class="fld"><span>סכום *</span><input class="inp" data-amt id="lm-e-amt" inputmode="decimal" value="' + esc(m.amount) + '"></label>' +
      '<label class="fld"><span>תאריך *</span><input class="inp" id="lm-e-date" type="date" value="' + esc(m.move_date || '') + '"></label>' +
    '</div>' +
    '<div class="fld"><span>אמצעי תשלום</span><input type="hidden" id="lm-e-method" value="' + esc(m.method || '') + '">' + moveMethodsHTML('lm-e-method', m.method || '') + '</div>' +
    '<label class="fld"><span>הערה</span><input class="inp" id="lm-e-note" value="' + esc(m.note || '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn danger" data-act="loan-move-del" data-id="' + esc(m.client_id) + '">מחיקה</button>' +
    '<button class="btn" data-act="loan-move-save" data-id="' + esc(m.client_id) + '" data-ksave>' + icon('save') + 'שמירה</button>');
}

function saveLoanMove(id) {
  var amount = readNum($('#lm-e-amt'), 0), m = state.loanMoves.filter(function (x) { return x.client_id === id; })[0] || {};
  if (!(amount > 0)) { toast(MSG_NEED_MOVE_AMOUNT, null, 'warn'); return; }
  // תנועה ישנה בלי תאריך — אפשר לערוך בה את השאר
  if (!val('lm-e-date') && m.move_date) { toast(MSG_NEED_MOVE_DATE, null, 'warn'); return; }
  var p = { amount: amount, move_date: nullable(val('lm-e-date')), method: nullable(val('lm-e-method')), note: nullable(val('lm-e-note')) };
  var save = function () { return update('g_loan_moves', id, p); };
  if (+m.amount === amount && (m.move_date || null) === p.move_date) return save();
  p.fee_at = Date.now();
  return moveWhen(m.loan_client_id, p, save, +m.amount === amount ? 'תאריך התשלום משתנה.' : 'סכום התשלום משתנה מ־' + ils(m.amount) + ' ל־' + ils(amount) + '.');
}
// החזר בהלוואה שיש לה דמי התפשרות — שואלים ממתי הוא משפיע עליהם; והשאר נשמר מיד
function moveWhen(lid, p, save, txt) {
  var l = state.loans.filter(function (x) { return x.client_id === lid; })[0];
  if (!l || !p.move_date || loanIsChecks(l) || !loanHasFee(l)) return save();
  feeWhen(monthKeyOf(p.move_date), txt || 'החזר של ' + ils(p.amount) + ' מקטין את הקרן.', function (w) { p.fee_now = w === 'now'; return save(); });
}
// מחיקת תנועה מחזירה את הקרן — ובהלוואה שיש לה דמי התפשרות, כשהתנועה כבר משפיעה עליהם, שואלים ממתי; מה שעבר אינו משתנה
function delLoanMove(id) {
  var m = state.loanMoves.filter(function (x) { return x.client_id === id; })[0]; if (!m) return;
  var l = state.loans.filter(function (x) { return x.client_id === m.loan_client_id; })[0], now = loanCurMonth();
  var fee = !!l && !loanIsChecks(l) && loanHasFee(l), mk = m.move_date ? monthKeyOf(m.move_date) : '';
  var from = mk && !m.fee_now ? shiftMonth(mk, 1) : mk, asks = fee && from <= now;
  return ask(MSG_DELETE_ACT, MSG_DEL_LOAN_MOVE + (fee && !asks ? MSG_DEL_MOVE_NOFEE : ''), MSG_DELETE_ACT, null, null, true).then(function (yes) {
    if (!yes) return;
    var del = function () { update('g_loan_moves', id, { fee_at: Date.now() }); return softDelete('g_loan_moves', id); };
    if (!asks) return runSave(del, MSG_DELETED);
    feeWhen(now, 'מחיקת ההחזר של ' + ils(m.amount) + ' מגדילה את הקרן.', function (w) {
      var till = w === 'now' ? now : shiftMonth(now, 1), t = loanTotal(l), d = t > 0 ? m.amount * (+l.amount || 0) / t : +m.amount;
      if (till > from) update('g_loans', l.client_id, { fee_base: (Array.isArray(l.fee_base) ? l.fee_base : []).concat([{ f: from, m: till, d: d }]) });
      return del();
    }, MSG_DELETED);
  });
}

// ── תשלום על הלוואה — בשלבים, כמו כל תשלום (core/steps.js): לאיזו הלוואה (של אותו מלווה; זו שנפתחה כבר מסומנת) ⟵ איך שולם ⟵ פרטי התשלום ⟵ ממתי הוא משפיע על דמי ההתפשרות (רק בהלוואה שיש לה) ⟵ אישור.
// הגדלת ההלוואה — בסכום שלה ──
function loanById(id) { return state.loans.filter(function (x) { return x.client_id === id; })[0]; }
function moveHasFee(l) { return !!l && !loanIsChecks(l) && loanHasFee(l); }
function loanName(l) { var t = l.taken_date ? dmyDate(l.taken_date) : l.taken_month ? monthLabel(l.taken_month) : ''; return ils(l.amount) + (t ? ' · ' + t : ''); }
var ST_MV_LOAN = {
  title: 'לאיזו הלוואה?',
  html: function (d) {
    var who = lenderOf(loanById(d.from));
    return stepsList([{ rows: state.loans.filter(function (l) { return l.client_id === d.from || (!loanIsChecks(l) && lenderOf(l) === who && loanLeft(l, curMonth()) > 0); }).map(function (l) {
      return { id: l.client_id, name: ils(l.amount), sub: l.taken_date ? dmyDate(l.taken_date) : l.taken_month ? monthLabel(l.taken_month) : '', end: 'נותר ' + ils(loanLeft(l, curMonth())), on: l.client_id === d.id };
    }) }]);
  },
  pick: function (d, id) { if (d.id !== id) { d.id = id; d.when = ''; } },
  check: function (d) { if (d.id) return true; stepsBad(MSG_NEED_LOAN_PICK); return false; },
  chip: function (d) { return ils(loanById(d.id).amount); },
  sum: function (d) { return [['הלוואה', loanName(loanById(d.id))]]; }
};
var ST_MV_HOW = {
  title: 'איך שולם?', to: 'לאמצעי התשלום',
  html: function (d) { return '<input type="hidden" id="lm-method" value="' + esc(d.method) + '">' + moveMethodsHTML('lm-method', d.method); },
  read: function (d) { d.method = val('lm-method'); },
  chip: function (d) { return d.method; },
  sum: function (d) { return [['אמצעי תשלום', d.method || '—']]; }
};
var ST_MV = {
  title: 'פרטי התשלום', to: 'לבחירת סכום',
  html: function (d) {
    return stepsField('כמה שולם?', '<input id="lm-amt" data-amt type="text" inputmode="decimal" autocomplete="off" value="' + esc(d.amount || '') + '">', 'נותר להחזיר ' + ils(loanLeft(loanById(d.id), curMonth()))) +
      stepsField('מתי?', '<input id="lm-date" type="date" value="' + esc(d.date) + '">') +
      stepsField('הערה', '<input id="lm-note" type="text" autocomplete="off" placeholder=" " value="' + esc(d.note) + '">');
  },
  read: function (d) { d.amount = readNum($('#lm-amt'), 0); d.date = val('lm-date'); d.note = val('lm-note'); },
  check: function (d) {
    if (!(d.amount > 0)) { stepsBad(MSG_NEED_MOVE_AMOUNT, 'lm-amt'); return false; }
    if (!d.date) { stepsBad(MSG_NEED_MOVE_DATE, 'lm-date'); return false; }
    return true;
  },
  chip: function (d) { return ils(d.amount); },
  sum: function (d) { return [['כמה', ils(d.amount)], ['מתי', stepsDay(d.date)]].concat(d.note ? [['הערה', d.note]] : []); }
};
function mvFrom(d) { var m = monthKeyOf(d.date); return monthLabel(d.when === 'next' ? shiftMonth(m, 1) : m); }
var ST_MV_FEE = {
  title: 'ממתי לחשב את דמי ההתפשרות לפי הקרן החדשה?', to: 'לדמי ההתפשרות',
  html: function (d) {
    var m = monthKeyOf(d.date);
    return stepsList([{ rows: [{ id: 'now', name: 'כבר מהחודש', sub: 'דמי ההתפשרות של ' + monthLabel(m) + ' — לפי הקרן החדשה', on: d.when === 'now' },
                               { id: 'next', name: 'רק מהחודש הבא', sub: 'מ' + monthLabel(shiftMonth(m, 1)) + ', והחודש הזה נשאר כמו שהוא', on: d.when === 'next' }] }]);
  },
  pick: function (d, v) { d.when = v; },
  check: function (d) { if (d.when) return true; stepsBad(MSG_PICK_WHEN); return false; },
  chip: function (d) { return d.when === 'now' ? 'כבר מהחודש' : 'מהחודש הבא'; },
  sum: function (d) { return [['דמי ההתפשרות לפי הקרן החדשה', 'מ' + mvFrom(d)]]; }
};
var MV = {
  title: 'הוספת תשלום', okLab: 'מאשר תשלום', againLab: 'תשלום נוסף',
  who: function (d) { return ['מלווה', lenderOf(loanById(d.id))]; },
  steps: function (d) { return [ST_MV_LOAN, ST_MV_HOW, ST_MV].concat(moveHasFee(loanById(d.id)) ? [ST_MV_FEE] : []); },
  save: function (d) {
    var ok = false, p = { fee_at: Date.now(), loan_client_id: d.id, amount: d.amount, move_date: d.date, method: nullable(d.method), note: nullable(d.note), sort: nextSort(movesOf(d.id)) };
    if (moveHasFee(loanById(d.id))) p.fee_now = d.when === 'now';
    return runSave(function () { return insert('g_loan_moves', p).then(function (r) { ok = true; return r; }); }, '').then(function () { return ok; });
  },
  done: function (d) { return { t: navigator.onLine ? 'התשלום נשמר' : MSG_SAVED_LOCAL, big: ils(d.amount), sub: lenderOf(loanById(d.id)) }; },
  again: function (d) { return mvNew(d.from); }
};
function mvNew(id) { return { from: id, id: id, method: '', amount: 0, date: dayToday(), note: '', when: '' }; }
function loanMoveNew(id) { if (loanById(id)) stepsOpen(MV, mvNew(id)); }

// ── טופס ההלוואה ──
// סוג: בתשלומים — מספר · סכום לתשלום · חודש התשלום הראשון (רשות), ו«התשלומים אינם שווים» — סכום לכל צ׳ק;
// לטווח ארוך — מועד ההחזר (רשות). בלי תאריך — ההלוואה אינה נכנסת לצפי, עד שנקבע לה.
comboDef('loan-donor', { val: true, max: 30,
  items: function () {
    return gSortDonors(state.donors, 'abc').map(function (d) {
      return { value: d.client_id, label: d.name, sub: d.phone || '', find: [d.name, d.phone || ''].join('\n') };
    });
  },
  pick: function () {} });
// ── כרטיס ההלוואה — חלון כמו הכרטיסים (cardWinHTML), בשני חלקים: פרטי ההלוואה (בגוון האפליקציה) · פרטי ההחזר (לבן);
// במחשב — שליש ושני שלישים, ובטלפון — זה מעל זה. השדות של שני החלקים — טופס אחד, שנשמר בכפתור (data-ks);
// והתנועות — מחוץ לטופס, ונשמרות כל אחת מיד. הלוואה חדשה — אותו חלון ריק, והתנועות — אחרי השמירה.
function seg(act, cur, opts, label, cls) {
  return '<div class="' + (cls || 'seg seg-wide') + ' ln-seg" role="radiogroup" aria-label="' + esc(label) + '">' + opts.map(function (o) {
    return '<button type="button" role="radio" aria-checked="' + (cur === o[0]) + '" class="' + (cur === o[0] ? 'on' : '') + '" data-act="' + act + '" data-v="' + o[0] + '">' +
      (cls ? '<i class="ln-radio" aria-hidden="true"></i>' : '') + (o[2] ? icon(o[2]) : '') + '<span>' + esc(o[1]) + '</span>' + (o[3] ? '<small>' + esc(o[3]) + '</small>' : '') + '</button>';
  }).join('') + '</div>';
}
function loanWinHTML(l) {
  var id = l ? esc(l.client_id) : '', ld = l && l.donor_client_id ? donorById(l.donor_client_id) : null, cur = curMonth();
  var kind = l ? l.kind || '' : '', uneq = !!(l && Array.isArray(l.check_amounts) && l.check_amounts.length);
  var fin = l && feeOn(feeRule(l)) ? 'set' : (l && +l.repay_total > +l.amount ? 'int' : '');
  var note = l ? l.note || '' : '';
  var band = contactBandHTML(loanBand(l));
  // חלק א — פרטי ההלוואה
  var p1 = '<section class="ln-p1"><h3>פרטי ההלוואה</h3>' +
    '<div class="ln-p1-row">' +
      '<div class="fld ln-f-lender"><span>שם *</span>' +
        comboHTML('loan-donor', { id: 'o-donor', label: 'שם — חיפוש כרטיס או שם חופשי', placeholder: 'חיפוש כרטיס או שם חופשי…',
                                 picked: l ? { value: ld ? ld.client_id : '', label: lenderOf(l) } : null }) + '</div>' +
      '<label class="fld ln-f-amt"><span>סכום *</span><input class="inp" data-amt id="o-amount" inputmode="decimal" data-inp="ck-sync" value="' + esc(l && l.amount != null ? l.amount : '') + '"></label>' +
      '<div class="fld ln-f-kind"><span>סוג ההחזר *</span><input type="hidden" id="o-kind" value="' + esc(kind) + '">' +
        seg('loan-kind', kind, [['checks', 'החזר צ׳קים', 'cheque'], ['long', 'הסדר או תאריך', 'calendar']], 'סוג ההחזר') + '</div>' +
    '</div>' +
    '<div class="f2">' +
      '<label class="fld"><span>תאריך לקיחה *</span><input class="inp" type="date" id="o-taken" data-chg="when-date" data-m="o-taken-m" value="' + esc(l && l.taken_date ? l.taken_date : '') + '"></label>' +
      '<label class="fld"><span>או חודש בלבד</span><input class="inp" type="month" id="o-taken-m" value="' + esc(l && l.taken_month ? l.taken_month : '') + '"></label>' +
    '</div>' +
    '<label class="fld"><span>תנאי החזר / הערות</span>' + richHTML('o-note', note, { cls: 'inp' }) + '</label>' +
    '<div class="f2"><label class="fld"><span>סטטוס *</span><select class="inp" id="o-status"><option value="">— בחירה —</option>' + LOAN_STATUSES.map(function (s) {
      return '<option' + (l && l.status === s ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('') + '</select></label>' +
    '<label class="fld"><span>מתווך</span><select class="inp" id="o-broker"><option value="">— ללא —</option>' + lookupRows(LK_BROKER).map(function (b) {
      return '<option value="' + esc(b.client_id) + '"' + (l && l.broker_client_id === b.client_id ? ' selected' : '') + '>' + esc(b.label) + '</option>';
    }).join('') + '</select></label></div>' +
  '</section>';
  var foot = '<div class="ln-foot">' + (l ? '<button class="btn danger" data-act="loan-del" data-id="' + id + '">מחיקה</button>' : '') +
      '<button class="btn" data-act="loan-save" data-id="' + id + '" data-ksave>' + icon('save') + 'שמירה</button></div>';
  // חלק ב — פרטי ההחזר, לפי הסוג
  var ck = '<div class="ln-box" id="o-ck"' + (kind === 'checks' ? '' : ' hidden') + '>' +
      '<input type="checkbox" id="o-ck-uneq" hidden' + (uneq ? ' checked' : '') + '>' +
      seg('ck-mode', uneq ? 'uneq' : 'eq', [['eq', 'תשלומים שווים', '', 'סכום אחד לכל תשלום'], ['uneq', 'תשלומים לא שווים', '', 'סכום לכל תשלום']], 'סוג התשלומים', 'ln-choice') +
      '<div class="f3">' +
        '<label class="fld"><span>מספר תשלומים *</span><input class="inp" id="o-ck-n" inputmode="numeric" data-inp="ck-sync" value="' + esc(l && l.check_count || '') + '"></label>' +
        '<label class="fld" id="o-ck-a-box"' + (uneq ? ' hidden' : '') + '><span>סכום תשלום *</span><input class="inp" data-amt id="o-ck-a" inputmode="decimal" data-inp="ck-sync" value="' + esc(l && l.check_amount || '') + '"></label>' +
        '<label class="fld"><span>החודש הראשון *</span><input class="inp" type="month" id="o-ck-m" data-chg="ck-sync" value="' + esc(l && l.first_check_month || '') + '"></label>' +
      '</div>' +
      '<div class="ln-ck-list" id="o-ck-list">' + (uneq ? ckListHTML(l.check_count, l.first_check_month, l.check_amounts) : '') + '</div>' +
      '<div class="ln-ck-sum" id="o-ck-sum"></div>' +
      '<div class="ln-fin-note" id="o-ck-note" hidden><b>היתר עסקה</b><span id="o-ck-note-t"></span></div>' +
    '</div>';
  // הסדר או תאריך — ארבעה אריחים (`LOAN_VIA`), ומתחתם שדות האופן: מועד ההחזר, «בתשלומים» (לא בללא תאריך) ועלויות המימון
  var via = l && l.kind === 'long' ? loanVia(l) : '', plan = l && l.kind === 'long' && Array.isArray(l.pay_plan) ? l.pay_plan : [];
  var planOn = !!plan.length && via !== 'nodate', peq = !planOn || plan.every(function (p) { return +p.a === +plan[0].a; });
  if (planOn && fin === 'int') fin = '';
  var lg = '<div class="ln-box" id="o-lg"' + (kind === 'long' ? '' : ' hidden') + '>' +
      '<input type="hidden" id="o-via" value="' + esc(via) + '">' +
      '<div class="ln-tiles" role="radiogroup" aria-label="אופן ההחזר">' + LOAN_VIA.map(function (v) {
        return '<button type="button" role="radio" aria-checked="' + (via === v[0]) + '" class="' + (via === v[0] ? 'on' : '') + '" data-act="loan-via" data-v="' + v[0] + '">' +
          '<span class="ln-tile-ic">' + icon(v[2]) + '</span><span>' + esc(v[1]) + '</span></button>';
      }).join('') + '</div>' +
      '<div id="o-via-body"' + (via ? '' : ' hidden') + '>' +
      '<div id="o-due-box"' + (via === 'nodate' || planOn ? ' hidden' : '') + '>' + whenFieldsHTML('o-check', 'מועד ההחזר (רשות)', l, 'last_check') + '</div>' +
      '<label class="chk ln-fin-chk" id="o-plan-chk"' + (via === 'nodate' ? ' hidden' : '') + '><input type="checkbox" id="o-plan-on" data-chg="plan-on"' + (planOn ? ' checked' : '') + '><span>בתשלומים</span></label>' +
      '<input type="checkbox" id="o-plan-eq" hidden' + (peq ? ' checked' : '') + '>' +
      '<div class="ln-plan" id="o-plan"' + (planOn ? '' : ' hidden') + '>' + planBoxHTML(planOn ? plan : [], peq) + '</div>' +
      '<label class="chk ln-fin-chk"><input type="checkbox" id="o-fin-on" data-chg="fin-on"' + (fin ? ' checked' : '') + '><span>עלויות מימון</span></label>' +
      '<input type="hidden" id="o-fin" value="' + fin + '">' +
      '<div id="o-fin-pick"' + (fin ? '' : ' hidden') + '>' +
      seg('fin-mode', fin, [['int', 'היתר עסקה', '', 'מחזירים יותר מהקרן'], ['set', 'דמי התפשרות', '', 'תשלום למלווה, חודשי או שנתי']], 'עלויות מימון', 'ln-choice' + (planOn ? ' no-int' : '')) + '</div>' +
      '<div class="ln-fin" id="o-fin-int"' + (fin === 'int' ? '' : ' hidden') + '>' +
        '<div class="ln-int-row"><label class="fld"><span>אחוז</span><input class="inp" id="o-int-p" inputmode="decimal" data-inp="int-p" value="' +
          esc(l && +l.repay_total > +l.amount ? Math.round((l.repay_total / l.amount - 1) * 10000) / 100 : '') + '"></label>' +
        '<span class="ln-int-or">או</span>' +
        '<label class="fld"><span>סכום להחזר, כולל היתר העסקה</span><input class="inp" data-amt id="o-total" inputmode="decimal" data-inp="int-t" value="' +
          esc(l && +l.repay_total > +l.amount ? l.repay_total : '') + '"></label></div>' +
        '<div class="ln-fin-note" id="o-int-note"><b>היתר עסקה</b><span id="o-int-sum">ממלאים אחד מהשניים — אחוז או סכום להחזר. ההפרש מעל הקרן הוא עלות המימון, ואינו חוב.</span></div></div>' +
      '<div class="ln-fin" id="o-fin-set"' + (fin === 'set' ? '' : ' hidden') + '>' +
        feeFieldsHTML(l ? feeRule(l) : feeRule({})) +
        '<div class="ln-fin-note"><b>דמי התפשרות</b><span><span id="fee-calc"></span>משולמים מחודש הלקיחה ועד שהקרן מוחזרת, או עד מספר התשלומים; לפי הקרן שנותרה, ובכל שינוי בקרן בוחרים ממתי הוא משפיע. זו עלות המימון, ואינה חוב.</span></div></div>' +
    '</div></div>';
  var p2 = '<section class="ln-p2a"><h3>פרטי ההחזר</h3>' +
    '<p class="ln-lead" id="o-kind-hint"' + (kind ? ' hidden' : '') + '>בוחרים את סוג ההחזר בפרטי ההלוואה.</p>' + ck + lg + '</section>';
  var moves = '<section class="ln-p2b" id="ln-moves"' + (l ? ' data-ks' : '') + '>' + loanMovesHTML(l) + '</section>';
  return cardWinHTML({ id: 'ln-w-loan', label: l ? lenderOf(l) : 'הלוואה חדשה', close: 'loan-close',
    body: '<div class="copen cw-card ln-win" data-ks-area data-key="' + (l ? id : 'new') + '">' + band +
      '<div class="ln-split"><div class="ln-form" data-ks>' + p1 + p2 + '</div>' + moves + '</div>' + foot + '</div>' });
}
// הפס — המלווה, הסוג והסטטוס, והנותר להחזיר מתוך הסכום להחזר
// הפס — «כרטיס איש קשר» (app/band.js), כמו בכרטיס התורם: העיגול והמלווה, ומתחתם הקרן, היתר העסקה והנותר להחזיר
function loanBand(l) {
  var o = { id: 'ln-band', close: { act: 'loan-close', attrs: ' data-ks-leave' } };
  if (!l) { o.av = icon('loans'); o.name = 'הלוואה חדשה'; return o; }
  var name = lenderOf(l), cur = curMonth();
  o.av = name ? '<b class="lc">' + esc(initials(name)) + '</b>' : icon('loans'); o.name = name;
  o.sub = esc(l.kind === 'checks' ? 'החזר צ׳קים' : 'הסדר או תאריך');
  var left = loanLeft(l, cur);
  o.sum = [['קרן', ils(l.amount)]].concat(loanInterest(l) > 0 ? [['היתר עסקה', ils(loanInterest(l)), 'gold']] : [], [['נותר להחזיר', ils(left), 'left ' + (left > 0 ? 'bad' : 'ok')]]);
  return o;
}
// התנועות — מעליהן הוספה (סכום · תאריך · הערה), ובתשלומים — גם לוח התשלומים
function loanMovesHTML(l) {
  if (!l) return '<h3>תשלומים שנרשמו</h3><p class="ln-lead">אחרי השמירה אפשר להוסיף תשלומים.</p>';
  var id = esc(l.client_id), moves = movesOf(l.client_id);
  // בתשלומים — לוח התשלומים בלבד: אין תנועות שאינן צפויות. תנועות ישנות, אם נרשמו — לקריאה ולעריכה
  if (l.kind === 'checks') return checksHTML(l, moves) + (moves.length ? '<h3>תשלומים שנרשמו<span class="cnt">' + moves.length + '</span></h3>' + movesRowsHTML(moves) : '');
  return planBoardHTML(l) + '<h3>תשלומים שנרשמו<span class="cnt">' + moves.length + '</span></h3>' +
    '<button class="btn soft lm-new" data-act="loan-move-new" data-id="' + id + '">' + icon('plus') + 'הוספת תשלום</button>' +
    (moves.length ? movesRowsHTML(moves) : emptyHint('אין עדיין תשלומים בהלוואה'));
}
// בהסדר או תאריך בתשלומים — לוח התשלומים, מעל התנועות: תאריך · סכום · נפרע (התנועות מכסות לפי הסדר) או מה שנשאר
function planBoardHTML(l) {
  var plan = loanPlan(l), today = dayToday();
  if (!plan.length) return '';
  return '<div class="ln-sub">תשלומים</div><div class="ln-cks via">' + plan.map(function (p) {
    var done = !(p.left > 0), late = !done && p.d && p.d < today;
    return '<div class="ln-ck' + (done ? ' done' : '') + (late ? ' late' : '') + '" title="תשלום ' + p.i + ' מתוך ' + p.n + '">' +
      '<span class="ln-ck-m">' + esc(p.i + ' · ' + (p.d ? dmyDate(p.d) : 'בלי תאריך')) + '</span>' +
      '<b>' + esc(ils(p.a)) + '</b><small>' + (done ? 'נפרע' : late ? 'באיחור' : p.left < p.a ? 'נותרו ' + esc(ils(p.left)) : p.d ? 'עתידי' : 'אינו בצפי') + '</small></div>';
  }).join('') + '</div>';
}
function movesRowsHTML(moves) {
  return moves.map(function (m) {
    return '<div class="row" data-act="loan-move-edit" data-id="' + esc(m.client_id) + '">' +
      '<div class="main"><b>' + ils(m.amount) + pendTag(pendRowKey('g_loan_moves', m.client_id)) + '</b>' +
        '<small>' + esc([m.move_date ? dmyDate(m.move_date) : '', m.method, m.note].filter(Boolean).join(' · ') || '—') + '</small></div></div>';
  }).join('');
}
// ציור חלקי — בכל ציור של המסך (גם מהבדיקה המחזורית): העיגולים, הרשימה, והחלונות — בלי לגעת בטופס שפתוח בחלון
function loansPartial() {
  var view = $('#view'), top = $('.ln-dash'), list = $('#loans-list');
  if (!view || !top || !list) return false;
  top.outerHTML = loanDashHTML();
  $('.ln-count').outerHTML = loanCountHTML();
  list.innerHTML = loansBodyHTML();
  centerLetters();
  var aux = $('#ln-w-aux'), want = state.lnWin || '';
  if (aux && aux.dataset.key !== want) { aux.remove(); aux = null; }
  if (want && !aux) view.insertAdjacentHTML('beforeend', auxWinHTML());
  else if (aux) { var b = $('.ln-wbody', aux); if (b) b.innerHTML = auxBodyHTML(want); }
  var lw = $('#ln-w-loan'), key = state.loansOpen || '', has = lw && $('.ln-win', lw);
  var l = key && key !== 'new' ? state.loans.find(function (x) { return x.client_id === key; }) : null;
  if (key && key !== 'new' && !l) key = state.loansOpen = '';
  if (lw && (!key || has.dataset.key !== key)) { lw.remove(); lw = null; }
  if (key && !lw) { view.insertAdjacentHTML('beforeend', loanWinHTML(l)); loansAfter(); }
  else if (lw && l) {
    $('#ln-band').innerHTML = contactBandInner(loanBand(l));
    // התנועות — רק כשלא מקלידים בהן
    var mv = $('#ln-moves');
    if (mv && !mv.contains(document.activeElement)) mv.innerHTML = loanMovesHTML(l);
  }
  return true;
}
function auxWinHTML() {
  var k = state.lnWin, t = k === 'chart' ? 'גרף הלוואות' : MONTH_WIN[k] || 'תאריכי פירעון';
  return cardWinHTML({ id: 'ln-w-aux', label: t, close: 'ln-win-close',
    body: '<div class="copen cw-card ln-wwin"><div class="cp-band cw-band"><div class="cp-who"><h3>' + esc(t) + '</h3></div>' +
      '<div class="cp-acts"><button class="cp-btn" data-act="ln-win-close" aria-label="סגירה">' + icon('close') + '</button></div></div>' +
      '<div class="ln-wbody">' + auxBodyHTML(k) + '</div></div>' }).replace('<div class="card-win"', '<div class="card-win" data-key="' + esc(k) + '"');
}
// אחרי שחלון ההלוואה נפתח — הסיכומים שמתחת לשדות
function loansAfter() { centerLetters(); if ($('#ln-w-loan')) { ckSync(); intSum(); feeSync(); } }
// הבוררים בחלון — סוג התשלומים, עלויות המימון ומספר התשלומים של דמי ההתפשרות
function segSet(el, hidden) {
  var on = hidden.value;
  el.closest('[role=radiogroup]').querySelectorAll('button').forEach(function (b) { var x = b.dataset.v === on; b.classList.toggle('on', x); b.setAttribute('aria-checked', x); });
}
function ckMode(el) {
  var c = $('#o-ck-uneq'); if (!c) return;
  c.checked = el.dataset.v === 'uneq';
  el.closest('[role=radiogroup]').querySelectorAll('button').forEach(function (b) { var x = b === el; b.classList.toggle('on', x); b.setAttribute('aria-checked', x); });
  ckSync();
}
function finMode(el) {
  var h = $('#o-fin'); if (!h) return;
  h.value = el.dataset.v;
  segSet(el, h);
  $('#o-fin-int').hidden = h.value !== 'int';
  $('#o-fin-set').hidden = h.value !== 'set';
  intSum();
}
// עלויות מימון — תיבת הסימון פותחת את שתי האפשרויות; כיבוי — בלי עלויות מימון
function finOn(el) {
  var pick = $('#o-fin-pick'), h = $('#o-fin'); if (!pick || !h) return;
  pick.hidden = !el.checked;
  if (!el.checked) { h.value = ''; $('#o-fin-int').hidden = true; $('#o-fin-set').hidden = true;
    pick.querySelectorAll('button').forEach(function (b) { b.classList.remove('on'); b.setAttribute('aria-checked', false); }); }
}
// מספר התשלומים של דמי ההתפשרות — «ללא הגבלה» עד שלוחצים על העריכה; לחיצה נוספת — חזרה לללא הגבלה
function setCount() {
  var n = $('#o-set-n'); if (!n) return;
  if (n.readOnly) { n.readOnly = false; n.focus(); }
  else { n.value = ''; n.readOnly = true; }
}

// סכום לכל תשלום — שורה לכל תשלום, ובה החודש שלו כשיש חודש ראשון.
function ckListHTML(n, first, vals) {
  n = Math.min(+n || 0, 60);
  var h = '';
  for (var i = 0; i < n; i++) {
    h += '<label class="fld ln-ck-f"><span>תשלום ' + (i + 1) + (first ? ' · ' + mmYYYY(shiftMonth(first, i)) : '') + '</span>' +
      '<input class="inp" inputmode="decimal" data-amt data-ck="' + i + '" data-inp="ck-sync" value="' + esc(vals && vals[i] != null ? vals[i] : '') + '"></label>';
  }
  return h;
}
function ckReadList() {
  return Array.prototype.map.call(document.querySelectorAll('#o-ck-list [data-ck]'), function (el) { return readNum(el, 0); });
}
function loanKindPick(el) {
  var h = $('#o-kind'); if (!h) return;
  h.value = h.value === el.dataset.v ? '' : el.dataset.v;
  el.closest('[role=radiogroup]').querySelectorAll('button').forEach(function (b) { var on = b.dataset.v === h.value; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $('#o-ck').hidden = h.value !== 'checks';
  $('#o-lg').hidden = h.value !== 'long';
  var hint = $('#o-kind-hint'); if (hint) hint.hidden = !!h.value;
  ckSync();
}
// מספר התשלומים, החודש הראשון והסימון — הרשימה נבנית מחדש ושומרת את מה שהוקלד; ומתחת — סך הצ׳קים מול סכום ההלוואה.
function ckSync() {
  var list = $('#o-ck-list'), box = $('#o-ck-a-box'), out = $('#o-ck-sum');
  if (!list || !out) return;
  var uneq = !!($('#o-ck-uneq') && $('#o-ck-uneq').checked), n = Math.min(readNum($('#o-ck-n'), 0), 60), first = val('o-ck-m');
  box.hidden = uneq;
  if (uneq) {
    var have = ckReadList();
    if (have.length !== n || list.dataset.first !== first) { list.innerHTML = ckListHTML(n, first, have.map(function (v) { return v || ''; })); list.dataset.first = first; }
  } else if (list.innerHTML) list.innerHTML = '';
  var tot = uneq ? sum(ckReadList(), function (v) { return v; }) : n * readNum($('#o-ck-a'), 0), amt = readNum($('#o-amount'), 0);
  // מעבר לסכום ההלוואה — היתר עסקה; פחות ממנו — אזהרה
  out.textContent = n ? 'סה״כ התשלומים ' + ils(tot) + (amt && tot < amt ? ' — פחות מסכום ההלוואה ' + ils(amt) : '') : '';
  out.classList.toggle('warn', !!(n && amt && tot < amt));
  // החזר שעולה על הקרן — הערה בצבע עלויות המימון
  var nb = $('#o-ck-note'), nt = $('#o-ck-note-t');
  if (nb && nt) {
    nb.hidden = !(n && amt && tot > amt);
    // היתר העסקה בתשלומים — אינו שדה: נגזר מהתשלומים, בסכום ובאחוזים
    nt.textContent = nb.hidden ? '' : 'סך התשלומים ' + ils(tot) + ', הקרן ' + ils(amt) + ' — היתר עסקה ' + ils(tot - amt) + ' (' + (Math.round((tot / amt - 1) * 10000) / 100) + '%). זו עלות המימון, ואינה חוב.';
  }
}

// היתר עסקה — אחוז ⟵ סכום להחזר, וסכום להחזר ⟵ אחוז, מול סכום ההלוואה.
function intSync(from) {
  var amt = readNum($('#o-amount'), 0), p = $('#o-int-p'), t = $('#o-total');
  if (!p || !t || !(amt > 0)) return;
  if (from === 'p') { var pv = readNum(p, 0); amtSet(t, pv > 0 ? Math.round(amt * (1 + pv / 100) * 100) / 100 : ''); }
  else if (from === 't') { var tv = readNum(t, 0); p.value = tv > amt ? Math.round((tv / amt - 1) * 10000) / 100 : ''; }
  intSum();
}
// מתחת לשדות — במילים: הקרן, היתר העסקה וכמה מחזירים
function intSum() {
  var out = $('#o-int-sum'), amt = readNum($('#o-amount'), 0), tt = readNum($('#o-total'), 0);
  if (!out) return;
  out.textContent = amt > 0 && tt > amt ? 'מחזירים ' + ils(tt) + ', הקרן ' + ils(amt) + ' — היתר עסקה ' + ils(tt - amt) + ' (' + (Math.round((tt / amt - 1) * 10000) / 100) + '%). זו עלות המימון, ואינה חוב.'
    : 'ממלאים אחד מהשניים — אחוז או סכום להחזר. ההפרש מעל הקרן הוא עלות המימון, ואינו חוב.';
}
// ── בתשלומים (הסדר או תאריך) — תיבת הסימון פותחת חלון: שווים או לא, ומספר התשלומים; ואחריו בטופס — שורה לכל תשלום:
// סכום (בשווים — שדה אחד לכולם) ותאריך פירעון (רשות). היתר עסקה אינו שדה — נגזר מסך התשלומים מעל הקרן ──
function planBoxHTML(plan, eq) {
  var n = plan.length;
  return '<div class="ln-plan-h"><b id="o-plan-t">' + esc(n + ' תשלומים ' + (eq ? 'שווים' : 'לא שווים')) + '</b>' +
      '<button type="button" class="btn sm soft" data-act="plan-dlg">' + icon('edit') + 'שינוי</button></div>' +
    '<label class="fld" id="o-plan-a-box"' + (eq ? '' : ' hidden') + '><span>סכום תשלום *</span><input class="inp" data-amt id="o-plan-a" inputmode="decimal" data-inp="plan-sync" value="' +
      esc(eq && n ? plan[0].a : '') + '"></label>' +
    '<div class="ln-plan-list" id="o-plan-list">' + planRowsHTML(plan, eq) + '</div>' +
    '<div class="ln-ck-sum" id="o-plan-sum"></div>' +
    '<div class="ln-fin-note" id="o-plan-note" hidden><b>היתר עסקה</b><span id="o-plan-note-t"></span></div>';
}
function planRowsHTML(plan, eq) {
  return plan.map(function (p, i) {
    return '<div class="ln-plan-row"><span class="ln-plan-i">תשלום ' + (i + 1) + '</span>' +
      (eq ? '' : '<input class="inp" data-amt data-pa="' + i + '" inputmode="decimal" data-inp="plan-sync" placeholder="סכום *" aria-label="סכום תשלום ' + (i + 1) + '" value="' + esc(p.a || '') + '">') +
      '<input class="inp" type="date" data-pd="' + i + '" aria-label="תאריך פירעון של תשלום ' + (i + 1) + '" value="' + esc(p.d || '') + '"></div>';
  }).join('');
}
// מה שבטופס עכשיו — [{a, d}]; בשווים — הסכום מהשדה האחד
function planRead() {
  var eq = $('#o-plan-eq') && $('#o-plan-eq').checked, a = readNum($('#o-plan-a'), 0);
  return Array.prototype.map.call(document.querySelectorAll('#o-plan-list .ln-plan-row'), function (row) {
    var pa = row.querySelector('[data-pa]'), pd = row.querySelector('[data-pd]');
    return { a: eq ? a : readNum(pa, 0), d: pd && pd.value || '' };
  });
}
// החלון — «שווים» או «לא שווים», ומספר התשלומים; «המשך» בונה את השורות ושומר את מה שכבר הוקלד
function planDlg() {
  var cur = $('#o-plan-on') && $('#o-plan-on').checked ? planRead() : [], eq = !$('#o-plan-eq') || $('#o-plan-eq').checked;
  openModal('בתשלומים',
    '<input type="hidden" id="pd-mode" value="' + (eq ? 'eq' : 'uneq') + '">' +
    seg('plan-mode', eq ? 'eq' : 'uneq', [['eq', 'תשלומים שווים', '', 'סכום אחד לכל תשלום'], ['uneq', 'תשלומים לא שווים', '', 'סכום לכל תשלום']], 'סוג התשלומים', 'ln-choice') +
    '<label class="fld"><span>מספר תשלומים *</span><input class="inp" id="pd-n" inputmode="numeric" value="' + esc(cur.length || '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button><button class="btn" data-act="plan-go">המשך</button>', icon('calendar'));
}
function planMode(el) { var h = $('#pd-mode'); if (!h) return; h.value = el.dataset.v; segSet(el, h); }
function planGo() {
  var n = readNum($('#pd-n'), 0), eq = val('pd-mode') !== 'uneq';
  if (!(n > 0) || n !== Math.round(n) || n > 60) { toast(MSG_CK_COUNT, null, 'warn'); return; }
  var have = $('#o-plan-on').checked ? planRead() : [], amt = readNum($('#o-amount'), 0), plan = [];
  for (var i = 0; i < n; i++) plan.push(have[i] || { a: '', d: '' });
  // בשווים — הסכום לתשלום: מה שכבר הוקלד, ובלעדיו — הקרן חלקי מספר התשלומים
  if (eq) { var a0 = have.length && have[0].a ? have[0].a : amt ? Math.round(amt / n * 100) / 100 : ''; plan.forEach(function (p) { p.a = a0; }); }
  $('#o-plan-eq').checked = eq;
  $('#o-plan-on').checked = true;
  $('#o-plan').innerHTML = planBoxHTML(plan, eq);
  $('#o-plan').hidden = false;
  $('#o-due-box').hidden = true;
  finNoInt(true);
  closeModal();
  planSync();
}
// «בתשלומים» — סימון פותח את החלון (והתיבה מסומנת רק אחרי «המשך»); הסרה — בלי תשלומים, ומועד ההחזר חוזר
function planOn(el) {
  if (el.checked) { el.checked = false; planDlg(); return; }
  $('#o-plan').hidden = true; $('#o-plan').innerHTML = '';
  $('#o-due-box').hidden = val('o-via') === 'nodate';
  finNoInt(false);
}
// בתשלומים — אין היתר עסקה כשדה: האפשרות יורדת, ואם נבחרה — הבחירה מתבטלת
function finNoInt(on) {
  var pick = $('#o-fin-pick'), h = $('#o-fin'); if (!pick || !h) return;
  pick.querySelector('.ln-choice').classList.toggle('no-int', on);
  if (on && h.value === 'int') { h.value = ''; $('#o-fin-int').hidden = true; pick.querySelectorAll('button').forEach(function (b) { b.classList.remove('on'); b.setAttribute('aria-checked', false); }); }
}
// מתחת לשורות — סך התשלומים מול הקרן, וההפרש מעליה — היתר עסקה
function planSync() {
  var out = $('#o-plan-sum'); if (!out || $('#o-plan').hidden) return;
  var plan = planRead(), n = plan.length, tot = sum(plan, function (p) { return p.a; }), amt = readNum($('#o-amount'), 0);
  out.textContent = n ? 'סה״כ התשלומים ' + ils(tot) + (amt && tot < amt ? ' — פחות מסכום ההלוואה ' + ils(amt) : '') : '';
  out.classList.toggle('warn', !!(n && amt && tot < amt));
  var nb = $('#o-plan-note'), nt = $('#o-plan-note-t');
  nb.hidden = !(n && amt && tot > amt);
  nt.textContent = nb.hidden ? '' : 'סך התשלומים ' + ils(tot) + ', הקרן ' + ils(amt) + ' — היתר עסקה ' + ils(tot - amt) + ' (' + (Math.round((tot / amt - 1) * 10000) / 100) + '%). זו עלות המימון, ואינה חוב.';
}
// האריח — לחיצה בוחרת (ועל הנבחר — מבטלת); «ללא תאריך» — בלי מועד ובלי תשלומים
function loanViaPick(el) {
  var h = $('#o-via'); if (!h) return;
  h.value = h.value === el.dataset.v ? '' : el.dataset.v;
  el.parentNode.querySelectorAll('button').forEach(function (b) { var on = b.dataset.v === h.value; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $('#o-via-body').hidden = !h.value;
  var nod = h.value === 'nodate', pon = $('#o-plan-on');
  $('#o-plan-chk').hidden = nod;
  if (nod && pon.checked) { pon.checked = false; planOn(pon); }
  $('#o-due-box').hidden = nod || pon.checked;
}
// when — ממתי שינוי בסכום הקרן משפיע על דמי ההתפשרות (`feeWhen`); בלעדיו שואלים, ורק בהלוואה שיש לה דמים
function saveLoan(id, when) {
  var donorId = nullable(comboValue('o-donor')), dn = donorId ? donorById(donorId) : null, q = $('#o-donor [data-combo-q]');
  var lender = dn ? dn.name : (q ? q.value.trim() : ''), amount = readNum($('#o-amount'), 0), kind = val('o-kind') || null;
  var td = nullable(val('o-taken')), tm = td ? null : nullable(val('o-taken-m')), status = nullable(val('o-status'));
  if (!lender) { toast(MSG_NEED_LENDER, null, 'warn'); return; }
  if (!(amount > 0)) { toast(MSG_AMOUNT_POSITIVE, null, 'warn'); return; }
  // בלי סוג ההחזר אין דרך לדעת מתי ההלוואה יורדת מהחוב
  if (!kind) { toast(MSG_LOAN_KIND, null, 'warn'); return; }
  if (!td && !tm) { toast(MSG_LOAN_TAKEN, null, 'warn'); return; }
  if (!status) { toast(MSG_LOAN_STATUS, null, 'warn'); return; }
  var row = { lender: lender, donor_client_id: dn ? donorId : null, amount: amount, kind: kind,
              taken_date: td, taken_month: tm, status: status, note: nullable(val('o-note')), broker_client_id: nullable(val('o-broker')) };
  // האחוז נקבע בפאנל של המתווך — מתווך אחר (או בלי) מתחיל בלי אחוז
  var was = id && state.loans.filter(function (x) { return x.client_id === id; })[0];
  if (!was || String(was.broker_client_id || '') !== String(row.broker_client_id || '')) { row.broker_pct = null; row.broker_via = null; }
  if (kind === 'checks') {
    var n = readNum($('#o-ck-n'), 0), uneq = $('#o-ck-uneq').checked;
    if (!(n > 0) || n !== Math.round(n)) { toast(MSG_CK_COUNT, null, 'warn'); return; }
    var per = uneq ? ckReadList() : null, a = uneq ? null : readNum($('#o-ck-a'), 0);
    if (uneq ? per.some(function (v) { return !(v > 0); }) : !(a > 0)) { toast(MSG_CK_AMT, null, 'warn'); return; }
    // בלי חודש התשלום הראשון אין לוח תשלומים — וההחזר אינו נכנס לחוב ולמדד
    if (!val('o-ck-m')) { toast(MSG_CK_FIRST, null, 'warn'); return; }
    var tot = uneq ? sum(per, function (v) { return v; }) : n * a;
    row.check_count = n; row.check_amount = a; row.check_amounts = per; row.first_check_month = nullable(val('o-ck-m'));
    if (tot < amount) toast(MSG_CK_SUM_PRE + ils(tot) + ' / ' + ils(amount), null, 'warn');
  } else {
    row.check_count = null; row.check_amount = null; row.check_amounts = null; row.first_check_month = null;
  }
  row.repay_total = null; row.settle_count = null;
  row.settle_pct = null; row.settle_every = null; row.settle_month = null; row.settle_steps = null; row.repay_via = null; row.pay_plan = null;
  if (kind === 'long') {
    var via = val('o-via');
    if (!via) { toast(MSG_LOAN_VIA, null, 'warn'); return; }
    row.repay_via = via;
    var cd = via === 'nodate' ? null : nullable(val('o-check'));
    row.last_check_date = cd; row.last_check_month = cd || via === 'nodate' ? null : nullable(val('o-check-m'));
    // בתשלומים — הלוח, ומועד ההחזר — התאריך האחרון שבו (למיון לפי תאריך הסיום)
    if (via !== 'nodate' && $('#o-plan-on').checked) {
      var plan = planRead();
      if (!plan.length) { toast(MSG_CK_COUNT, null, 'warn'); return; }
      if (plan.some(function (p) { return !(p.a > 0); })) { toast(MSG_PLAN_AMT, null, 'warn'); return; }
      row.pay_plan = plan.map(function (p) { return { a: p.a, d: p.d || null }; });
      var last = plan.map(function (p) { return p.d; }).filter(Boolean).sort().pop() || null;
      row.last_check_date = last; row.last_check_month = null;
      var ptot = sum(plan, function (p) { return p.a; });
      if (ptot < amount) toast(MSG_CK_SUM_PRE + ils(ptot) + ' / ' + ils(amount), null, 'warn');
    }
    // עלויות המימון — אחת מהשתיים: היתר עסקה (הסכום להחזר) או דמי התפשרות (הכלל — `app/fees.js`, ומספר תשלומים — רשות)
    var fin = $('#o-fin-on') && $('#o-fin-on').checked ? val('o-fin') : '';
    if (fin === 'int' && !row.pay_plan) { var tt = readNum($('#o-total'), 0); row.repay_total = tt > amount ? tt : null; }
    if (fin === 'set') {
      var fee = feeRead(), sn = $('#o-set-n') && !$('#o-set-n').readOnly ? readNum($('#o-set-n'), 0) : 0;
      if (!fee) return;
      row.settle_pct = fee.p; row.settle_every = fee.every; row.settle_month = fee.month; row.settle_steps = fee.steps;
      row.settle_count = sn > 0 ? Math.round(sn) : null;
    }
  }
  var d = was ? amount - (+was.amount || 0) : 0, now = loanCurMonth();
  // כל שינוי בקרן נושא חותמת — המסד דוחה שינוי בלעדיה בהלוואה שיש לה דמי התפשרות (`g_loans_req` · `g_loan_moves_req`)
  if (d) row.fee_at = Date.now();
  if (d && loanHasFee(was) && loanHasFee(Object.assign({}, was, row)) && loanTakenMonth(row) <= now) {
    if (!when) { feeWhen(now, 'הקרן ' + (d > 0 ? 'גדלה' : 'קטנה') + ' מ־' + ils(was.amount) + ' ל־' + ils(amount) + '.', function (w) { return saveLoan(id, w); }); return; }
    row.fee_base = (Array.isArray(was.fee_base) ? was.fee_base : []).concat([{ m: when === 'now' ? now : shiftMonth(now, 1), d: d }]);
  }
  // «שמירה» סוגרת את החלון — בעריכה ובהלוואה חדשה (התנועות — בפתיחה הבאה)
  return (id ? update('g_loans', id, row) : insert('g_loans', row)).then(function (r) { state.loansOpen = null; return r; });
}

export { delLoanMove, loanMoveNew, ckMode, ckSync, finMode, finOn, intSync, formLoanMove, loanKindPick, loanViaPick, planDlg, planGo, planMode, planOn, planSync, loansAfter, loansPartial, saveLoanMove, loansBodyHTML, saveLoan, setCount, viewLoans };
