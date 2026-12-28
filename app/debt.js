// app/debt.js — מדדי החוב: החודש והכללי בדשבורד, ושני הסוגים בחלון «גרף הלוואות» שבמסך ההלוואות
import { esc } from '../core/ui.js';
import { APP_FIRST_MONTH, MONTH_SHORT } from './constants.js';
import { dayToday } from '../core/util.js';
import { ils, loanDebt, loanFlow, monthAmount, monthLabel, monthTxnsInit, shiftMonth, sum, targetDefault } from './domain.js';

// ── הכנסות והלוואות ──
// הכנסה — מה שנספר בחודש (monthAmount של monthTxnsInit); הלוואות — משני הסוגים (loanFlow · loanDebt ב-domain.js):
// חדשות לפי חודש הלקיחה, והחזרים — בהסדר או תאריך לפי תאריך התנועה, ובהחזר צ׳קים לפי הצ׳קים שהוגדרו; נטו = חדשות פחות החזרים.
// כל חודש מחושב פעם אחת בציור — שלושת המדדים שואלים על אותם חודשים
var _memo = {};
function memo(k, fn) { return k in _memo ? _memo[k] : (_memo[k] = fn()); }
function debtAt(m, kind) { return memo('d' + m + (kind || ''), function () { return loanDebt(m, kind); }); }
function flowOf(m) { return memo('f' + m, function () { return flowCalc(m); }); }
function flowCalc(m) {
  var f = loanFlow(m);
  f.inc = sum(monthTxnsInit(m), monthAmount);
  f.tgt = targetDefault();
  f.debt = debtAt(m); f.debtLong = debtAt(m, 'long'); f.debtInst = debtAt(m, 'inst');
  f.netUp = Math.max(0, f.net); f.netBack = Math.max(0, -f.net);
  return f;
}
// הטווח — מהחודש הראשון של האפליקציה ועד החודש של היום
function flowMonths() {
  var now = dayToday().slice(0, 7), out = [], k = APP_FIRST_MONTH;
  while (k <= now && out.length < 240) { out.push(k); k = shiftMonth(k, 1); }
  return out;
}
function kShort(v) { return v >= 1e6 ? (Math.round(v / 1e5) / 10) + 'M' : v >= 1000 ? Math.round(v / 1000) + 'K' : String(Math.round(v)); }
function hFr(v, max) { return Math.round(Math.min(1, (v || 0) / max) * 1000) / 1000; }
// עמודה לכל חודש: bars — [{v, cls, lbl}]; התוויות מעל העמודה הגבוהה, ממורכזות לקבוצה,
// הגבוה למעלה ובצבע העמודה — וכך גם בחודש המוצג (big: הסכום המלא, בלי תווית חודש); extra — נקודת המדד.
function colHTML(m, bars, max, tgt, big, extra) {
  var p = m.split('-');
  // full — העמודה כולה בגובה הסכום המלא וחיוורת, והחלק המודגש בתחתיתה — v (נטו)
  var hs = bars.map(function (x) { return hFr(x.full > x.v ? x.full : x.v, max); }), top = Math.max.apply(null, hs.concat([0]));
  var fmt = function (v) { return esc(big ? ils(v) : kShort(v)); };
  var plot = bars.map(function (x, i) {
    if (x.full > x.v) return '<span class="fl-bar ghost ' + x.cls + '" style="--v:' + hs[i] + '" title="' + esc(x.lbl + ' ' + ils(x.v) + ' מתוך ' + ils(x.full)) + '">' +
      '<span class="fl-solid" style="--s:' + hFr(x.v, x.full) + '"></span></span>';
    return '<span class="fl-bar ' + x.cls + '" style="--v:' + hs[i] + '" title="' + esc(x.lbl + ' ' + ils(x.v)) + '"></span>';
  }).join('');
  var lbls = bars.map(function (x, i) { return { v: x.v, full: x.full, h: hs[i], cls: x.cls, sumLbl: x.sumLbl }; }).filter(function (x) { return x.v > 0 || x.full > 0; })
    .sort(function (a, b) { return a.h - b.h; })
    .map(function (x) { return '<b class="' + x.cls + '">' + (x.sumLbl ? fmt(x.full > x.v ? x.full : x.v) : fmt(x.v) + (x.full > x.v ? '<small>מתוך ' + fmt(x.full) + '</small>' : '')) + '</b>'; }).join('');
  return '<div class="fl-col">' +
    '<div class="fl-plot">' + (tgt > 0 ? '<i class="fl-tgt" style="--v:' + hFr(tgt, max) + '"></i>' : '') + plot +
      (lbls ? '<span class="fl-vals" style="--v:' + top + '">' + lbls + '</span>' : '') + (extra || '') + '</div>' +
    (big ? '' : '<span class="fl-lab">' + esc(MONTH_SHORT[+p[1] - 1] + ' ' + p[0].slice(2)) + '</span>') +
  '</div>';
}

// מדד — כותרת: כמה החוב עלה (אדום, חץ למעלה) או ירד (ירוק, חץ למטה) מתחילת התקופה, והחוב היום;
// ועמודה לכל חודש — bars(f), ומעליהן קו החוב בסוף כל חודש, בסולם משלו. o: key · title · name · since (מאיזו נקודה, בכותרת) · bars · legend · sub (שורה משנית בכותרת) · cls
function indexHTML(all, o) {
  var start = debtAt(shiftMonth(APP_FIRST_MONTH, -1), o.kind), now = all.length ? all[all.length - 1][o.key] : start, ch = now - start;
  var maxB = 1, maxD = 1;
  all.forEach(function (f) { o.bars(f).forEach(function (x) { maxB = Math.max(maxB, x.full > x.v ? x.full : x.v); }); maxD = Math.max(maxD, f[o.key], start); });
  maxB *= 2.1; // העמודות בחצי התחתון, והקו מעליהן
  var dv = function (v) { return Math.round((0.55 + 0.4 * Math.min(1, v / maxD)) * 1000) / 1000; };
  // נקודת ההתחלה — «תחילת <החודש הראשון>», החוב בסוף החודש שלפניו: הקו מתחיל מאותה נקודה שממנה נמדדת הכותרת,
  // וההפרש בין תחילתו לסופו הוא בדיוק המספר שבכותרת
  var n = all.length + 1, y = function (v) { return Math.round((1 - dv(v)) * 1000) / 10; };
  var pts = '0.5,' + y(start) + ' ' + all.map(function (f, i) { return (i + 1.5) + ',' + y(f[o.key]); }).join(' ');
  var fp = APP_FIRST_MONTH.split('-');
  var startCol = '<div class="fl-col ix-start"><div class="fl-plot"><span class="ix-dot" style="--v:' + dv(start) + '" title="' + esc('החוב בתחילת התקופה ' + ils(start)) + '"><b>' + esc(kShort(start)) + '</b></span></div>' +
    '<span class="fl-lab">' + esc('תחילת ' + MONTH_SHORT[+fp[1] - 1] + ' ' + fp[0].slice(2)) + '</span></div>';
  var sn = o.since ? ' ' + o.since : '';
  var head = o.summary != null ? o.summary : ixTitle(ch, ch > 0 ? o.name + ' עלה' + sn + ' ב־' + ils(ch) : ch < 0 ? o.name + ' ירד' + sn + ' ב־' + ils(-ch) : o.name + ' לא השתנה' + sn);
  // מדד בתוך מדד (o.nested) — בלי כרטיס ובלי כותרת: הכפתור שפתח אותו הוא הכותרת; o.after — תוכן בסוף הרכיב
  var tag = o.nested ? 'div' : 'section';
  return '<' + tag + ' class="' + (o.nested ? 'ix ix-nested' : 'card ix') + '">' + (o.nested ? '' : '<h2>' + esc(o.title) + '</h2>') + head +
    '<div class="fl-hist"><div class="fl-scroll" tabindex="0" aria-label="' + esc(o.title) + ' לפי חודש"><div class="fl-track">' +
      ('<svg class="ix-line" style="--n:' + n + '" viewBox="0 0 ' + n + ' 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + pts + '"/></svg>' +
       '<svg class="ix-line ix-glow" style="--n:' + n + '" viewBox="0 0 ' + n + ' 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + pts + '"/></svg>') +
      all.slice().reverse().map(function (f) {
        var dot = '<span class="ix-dot" style="--v:' + dv(f[o.key]) + '" title="' + esc('החוב ' + ils(f[o.key])) + '"><b>' + esc(kShort(f[o.key])) + '</b></span>';
        return colHTML(f.m, o.bars(f), maxB, 0, false, dot);
      }).join('') + startCol + '</div></div></div>' + o.legend.replace('class="fl-legend"', 'class="fl-legend fl-legend-below"') + (o.after || '') + '</' + tag + '>';
}
// כותרת השינוי — שורת טקסט מעל הרכיב, בלי מסגרת: חץ מלא בצבע (▲ עלה באדום · ▼ ירד בירוק) והמשפט
function ixTitle(ch, text) {
  return '<div class="ix-title ' + (ch > 0 ? 'up' : ch < 0 ? 'down' : '') + '">' + (ch ? '<span class="ix-arr" aria-hidden="true">' + (ch > 0 ? '▲' : '▼') + '</span>' : '') + esc(text) + '</div>';
}
// עיגול סיכום — כמו בדשבורד ההלוואות: העיגול כולו בצבע המצב (אדום · ירוק · זהב), והסכום המלא ברמז
function ixDot(t, v, tone) {
  return '<div class="ln-dot ' + (tone || '') + '" title="' + esc(t + ' ' + ils(v)) + '"><span class="ln-dot-c"><b class="nc">' + esc(kShort(Math.abs(v))) + '</b></span><span class="ln-dot-t">' + esc(t) + '</span></div>';
}
function ixDots(h, list) {
  return '<div class="ix-dots ln-dash">' + (h ? '<div class="ln-dots-h">' + esc(h) + '</div>' : '') + '<div class="ln-dots cs-dots" style="--n:' + list.length + '">' + list.join('') + '</div></div>';
}
// עלויות המימון — עמודה אחת: הכהה בתחתיתה — דמי התפשרות, והחיוור מעליו — היתר עסקה; התווית — הסך
function fin(settle, total) { return { v: settle, full: total, cls: 'int', lbl: 'דמי התפשרות', sumLbl: true }; }
// המקרא — שורה אחת, וסימון עלויות המימון (הכהה והחיוור) בה, כאחד הפריטים
var FIN_NOTE = '<span class="fl-lg-fin"><i class="fl-sw int"></i>עלויות מימון — הכהה: דמי התפשרות · החיוור: היתר עסקה</span>';
function lg(items) {
  return '<div class="fl-legend"><div class="fl-lg">' + items.map(function (x) { return '<span><i class="' + x[0] + '"></i>' + esc(x[1]) + '</span>'; }).join('') + FIN_NOTE + '</div></div>';
}
// עיגולי הסך שבמדד הכללי — החוב היום · השינוי מתחילת התקופה (עלייה באדום, ירידה בירוק) · עלויות המימון
function ixSumHTML(all) {
  var s0 = shiftMonth(APP_FIRST_MONTH, -1), last = all.length ? all[all.length - 1] : { debt: 0 };
  var ch = last.debt - debtAt(s0), since = ixSince();
  return [
    ixDot('סך החוב', last.debt, 'bad'),
    ixDot(ch < 0 ? 'סך ירידה' : 'סך עלייה', ch, ch > 0 ? 'bad' : ch < 0 ? 'ok' : ''),
    ixDot('סך עלויות מימון', sum(all, function (f) { return f.finance; }), 'gold')];
}
function ixSince() { var fp = APP_FIRST_MONTH.split('-'); return MONTH_SHORT[+fp[1] - 1] + ' ' + fp[0]; }
// ממוצע לחודש, מהחודש הראשון (בשורה אחת עם שלושת העיגולים הכלליים, בלי כותרת) — הכנסה · שינוי החוב (עלייה באדום, ירידה בירוק) · החזר · עלויות מימון
function ixAvgHTML(all) {
  var n = Math.max(1, all.length), last = all.length ? all[all.length - 1] : { debt: 0 };
  var ch = (last.debt - debtAt(shiftMonth(APP_FIRST_MONTH, -1))) / n;
  var avg = function (k) { return sum(all, function (f) { return f[k]; }) / n; };
  return [
    ixDot('ממוצע הכנסה', avg('inc'), ''),
    ixDot(ch > 0 ? 'ממוצע עליית החוב' : 'ממוצע ירידת החוב', ch, ch > 0 ? 'bad' : ch < 0 ? 'ok' : ''),
    ixDot('ממוצע החזר', avg('repaid'), 'ok'),
    ixDot('ממוצע עלויות מימון', avg('finance'), 'gold')];
}
// שני הסוגים — בחלון «גרף הלוואות» שבמסך ההלוואות: לכל סוג המדד שלו, באותה צורה, וקו החוב של הסוג
var DEBT_LINE = ['debt', 'החוב'];
function debtKindsHTML() {
  _memo = {};
  var all = flowMonths().map(flowOf);
  var kinds = [
    { k: 'long', key: 'debtLong', title: 'הלוואות בהסדר או תאריך',
      bars: function (f) { return [fin(f.setLong, f.finLong), { v: f.long, cls: 'loan', lbl: 'הלוואות' }, { v: f.repLong, cls: 'rep', lbl: 'החזרים' }]; } },
    { k: 'inst', key: 'debtInst', title: 'הלוואות בהחזר צ׳קים',
      bars: function (f) { return [fin(f.setInst, f.finInst), { v: f.inst, cls: 'loan', lbl: 'הלוואות' }, { v: f.repInst, cls: 'rep', lbl: 'החזרים' }]; } }];
  return kinds.map(function (x) {
    return '<div class="ln-wsec"><h3>' + esc(x.title) + '</h3>' + indexHTML(all, { key: x.key, kind: x.k, title: x.title, name: x.title.replace('הלוואות ', 'החוב '), since: 'מתחילת ' + ixSince(), nested: true, bars: x.bars,
      legend: lg([['int', 'עלויות מימון'], ['loan', 'הלוואות'], ['rep', 'החזרים'], DEBT_LINE]) }) + '</div>';
  }).join('');
}
// המדד הכללי — הכנסות · הלוואות · עלויות מימון · החזרים, וקו החוב כולו
function indicesHTML(all) {
  // הכותרת — כמו במדד החודש: חץ בצבע וכמה החוב עלה או ירד, מתחילת החודש הראשון (נקודת ההתחלה של הקו)
  return indexHTML(all, { key: 'debt', title: 'מדד החוב הכללי', name: 'החוב', since: 'מתחילת ' + ixSince(), after: '<div class="ix-dots2">' + ixDots('', ixSumHTML(all)) + ixDots('', ixAvgHTML(all)) + '</div>',
      bars: function (f) { return [{ v: f.inc, cls: 'inc', lbl: 'הכנסות' }, fin(f.settle, f.finance),
                                   { v: f.long + f.inst, cls: 'loan', lbl: 'הלוואות' }, { v: f.repaid, cls: 'rep', lbl: 'החזרים' }]; },
      legend: lg([['inc', 'הכנסות'], ['int', 'עלויות מימון'], ['loan', 'הלוואות'], ['rep', 'החזרים'], DEBT_LINE]) });
}

// ── החודש המוצג במדד החוב — ארבע העמודות של החודש (מימין: הכנסות · עלויות מימון · הלוואות · החזרים), כל אחת ושמה מתחתיה
// והסכום מעליה; ומעליהן קו החוב, פרוס לכל הרוחב — מהחוב בתחילת החודש (שמאל) עד החוב בסופו (ימין), כמו הזמן במדד הכללי ──
function monthIxHTML(m) {
  var f = flowOf(m), start = debtAt(shiftMonth(m, -1)), end = f.debt, ch = end - start;
  var bars = [{ v: f.inc, cls: 'inc', lbl: 'הכנסות' }, fin(f.settle, f.finance),
              { v: f.long + f.inst, cls: 'loan', lbl: 'הלוואות' }, { v: f.repaid, cls: 'rep', lbl: 'החזרים' }];
  var maxB = 1;
  bars.forEach(function (x) { maxB = Math.max(maxB, x.full > x.v ? x.full : x.v); });
  maxB *= 2.2; // העמודות בחצי התחתון, והקו מעליהן
  // הקו בסולם של המדד הכללי (החוב הגבוה בתקופה), כך שהשיפוע מראה את גודל השינוי — ושינוי קטן נראה קטן
  var maxD = Math.max(1, start, end);
  flowMonths().forEach(function (k) { maxD = Math.max(maxD, debtAt(k)); });
  // הקו בין חצי לשמונים אחוז מהגובה — מעליו מקום לתוויות, כך שאינן יוצאות מהמסגרת
  var dv = function (v) { return Math.round((0.5 + 0.3 * Math.min(1, v / maxD)) * 1000) / 1000; };
  var y = function (v) { return Math.round((1 - dv(v)) * 1000) / 10; };
  var line = '<polyline points="0,' + y(start) + ' 100,' + y(end) + '"/></svg>';
  var cols = bars.map(function (x) {
    var tot = x.full > x.v ? x.full : x.v, h = hFr(tot, maxB);
    var bar = x.full > x.v
      ? '<span class="fl-bar ghost ' + x.cls + '" style="--v:' + h + '" title="' + esc('עלויות מימון ' + ils(x.full) + ' · דמי התפשרות ' + ils(x.v) + ' · היתר עסקה ' + ils(x.full - x.v)) + '"><span class="fl-solid" style="--s:' + hFr(x.v, x.full) + '"></span></span>'
      : '<span class="fl-bar ' + x.cls + '" style="--v:' + h + '" title="' + esc(x.lbl + ' ' + ils(x.v)) + '"></span>';
    return '<div class="ixm-c"><div class="ixm-p"><span class="fl-vals" style="--v:' + h + '"><b class="' + x.cls + '">' + esc(kShort(tot)) + '</b></span>' + bar + '</div>' +
      '<span class="ixm-l">' + esc(x.cls === 'int' ? 'עלויות מימון' : x.lbl) + '</span></div>';
  }).join('');
  var dot = function (v, side, lab) {
    return '<span class="ixm-dot ' + side + '" style="--v:' + dv(v) + '" title="' + esc(lab + ' ' + ils(v)) + '"><b>' + esc(kShort(v)) + '<small>' + esc(lab) + '</small></b></span>';
  };
  var head = ixTitle(ch, ch > 0 ? 'החוב עלה החודש ב־' + ils(ch) : ch < 0 ? 'החוב ירד החודש ב־' + ils(-ch) : 'החוב לא השתנה החודש');
  return '<section class="card ix ixm"><h2>מדד החוב — ' + esc(monthLabel(m)) + '</h2>' + head +
    '<div class="ixm-box"><div class="ixm-plot">' +
      '<div class="ixm-ov"><svg class="ixm-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + line +
      '<svg class="ixm-line ix-glow" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + line +
      dot(start, 'l', 'תחילת החודש') + dot(end, 'r', 'סוף החודש') + '</div>' + cols + '</div></div>' +
    lg([['inc', 'הכנסות'], ['int', 'עלויות מימון'], ['loan', 'הלוואות'], ['rep', 'החזרים'], ['debt', 'החוב']]).replace('class="fl-legend"', 'class="fl-legend fl-legend-below"') + '</section>';
}
// מדד החוב — החודש המוצג, ומתחתיו המדד לאורך התקופה
function flowHTML(m) {
  _memo = {};
  return monthIxHTML(m) + indicesHTML(flowMonths().map(flowOf));
}

export { debtKindsHTML, flowHTML };
