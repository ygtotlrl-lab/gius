// app/fees.js — דמי התפשרות: שדות הכלל, אחד להלוואה ולמתווך
// הכלל — סכום, או אחוז לשנה מהקרן שנותרה; כל חודש, או פעם בשנה בחודש קבוע; ושינויים, כל אחד מחודש מסוים.
import { readNum } from '../core/util.js';
import { esc, toast } from '../core/ui.js';
import { MONTH_SHORT, MSG_FEE_AMT, MSG_FEE_PCT, MSG_FEE_STEP } from './constants.js';
import { icon } from './icons.js';
import { brokerRule, feeOn, feeRate, ils, loanCurMonth, lookupById, val } from './domain.js';

function box() { return document.getElementById('fee-box'); }
function isPct() { return val('fee-mode') === 'pct'; }
function isYear() { return val('fee-every') === 'year'; }
function valInp(id, pct, v, attrs) {
  return '<input class="inp" ' + (id ? 'id="' + id + '" ' : '') + (attrs || '') + (pct ? '' : ' data-amt') + ' inputmode="decimal" data-inp="fee" value="' + esc(v || '') + '">';
}
function valLabel(pct, year, opt) { return opt ? 'אחוז לשנה' : pct ? 'אחוז לשנה *' : year ? 'סכום לשנה *' : 'סכום לחודש *'; }
function stepHTML(s, pct) {
  return '<div class="fee-step"><input class="inp" type="month" data-fm aria-label="מחודש" value="' + esc(s && s.m || '') + '">' +
    '<span class="fee-v">' + valInp('', pct, s && (pct ? s.p : s.a), 'data-fv aria-label="' + (pct ? 'אחוז' : 'סכום') + ' חדש" placeholder="' + (pct ? 'אחוז לשנה' : 'סכום') + '"') + '</span>' +
    '<button type="button" class="ln-set-edit" data-act="fee-step-rm" aria-label="הסרת השינוי" title="הסרת השינוי">' + icon('close') + '</button></div>';
}
// r — הכלל (`feeRule`); o.pct — אחוז בלבד (מתווך); o.count — «מספר תשלומים» (הלוואה)
function feeFieldsHTML(r, o) {
  var pct = !!o.pct || r.p > 0 || r.steps.some(function (s) { return +s.p > 0; }), year = r.every === 'year';
  var mode = function (k, t, s) { return '<button type="button" role="radio" aria-checked="' + (pct === (k === 'pct')) + '" class="' + (pct === (k === 'pct') ? 'on' : '') + '" data-act="fee-mode" data-v="' + k + '"><i class="ln-radio" aria-hidden="true"></i><span>' + t + '</span><small>' + s + '</small></button>'; };
  return '<div id="fee-box"' + (o.pct ? ' data-only-pct' : '') + '><input type="hidden" id="fee-mode" value="' + (pct ? 'pct' : 'amt') + '">' +
    (o.pct ? '' : '<div class="ln-choice ln-seg" role="radiogroup" aria-label="סכום או אחוז">' + mode('amt', 'סכום קבוע', 'אותו סכום בכל תשלום') + mode('pct', 'אחוז מהקרן', 'משתנה עם הקרן שנותרה') + '</div>') +
    '<div class="' + (o.count ? 'fee-row' : 'f2') + '">' +
      '<label class="fld"><span id="fee-lab">' + valLabel(pct, year, o.pct) + '</span><span id="fee-val" class="fee-v">' + valInp('fee-a', pct, pct ? r.p : r.a) + '</span></label>' +
      '<label class="fld"><span>מתי</span><select class="inp" id="fee-every" data-chg="fee"><option value="month">כל חודש</option><option value="year"' + (year ? ' selected' : '') + '>פעם בשנה</option></select></label>' +
      '<label class="fld" id="fee-month-box"' + (year ? '' : ' hidden') + '><span>בחודש</span><select class="inp" id="fee-month"><option value="">חודש הלקיחה</option>' + MONTH_SHORT.map(function (m, i) {
        return '<option value="' + (i + 1) + '"' + (r.month === i + 1 ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></label>' +
      (o.count ? '<div class="fld"><span>מספר תשלומים</span><div class="ln-set-n">' +
        '<input class="inp" id="o-set-n" inputmode="numeric" placeholder="ללא הגבלה" value="' + esc(r.cap || '') + '"' + (r.cap ? '' : ' readonly') + '>' +
        '<button type="button" class="ln-set-edit" data-act="set-count" aria-label="קביעת מספר תשלומים" title="קביעת מספר תשלומים">' + icon('edit') + '</button></div></div>' : '') +
    '</div>' +
    '<div id="fee-steps">' + r.steps.map(function (s) { return stepHTML(s, pct); }).join('') + '</div>' +
    '<button type="button" class="btn sm soft" data-act="fee-step-add">' + icon('plus') + 'שינוי מחודש מסוים</button></div>';
}
function feeMode(el) {
  var h = document.getElementById('fee-mode'); if (!h || h.value === el.dataset.v) return;
  h.value = el.dataset.v;
  el.parentNode.querySelectorAll('button').forEach(function (b) { var on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  // סכום ואחוז אינם מתורגמים זה לזה — השדות מתרוקנים
  document.getElementById('fee-val').innerHTML = valInp('fee-a', isPct(), '');
  document.getElementById('fee-steps').innerHTML = feeStepsRaw().map(function (s) { return stepHTML({ m: s.m }, isPct()); }).join('');
  feeSync();
}
function feeSync() {
  var lab = document.getElementById('fee-lab'); if (!lab) return;
  lab.textContent = valLabel(isPct(), isYear(), box().hasAttribute('data-only-pct'));
  document.getElementById('fee-month-box').hidden = !isYear();
  // מה יוצא מהאחוז היום — לפי סכום ההלוואה שבטופס
  var out = document.getElementById('fee-calc'), amt = document.getElementById('o-amount');
  if (!out || !amt) return;
  var a = readNum(amt, 0), p = isPct() ? readNum(document.getElementById('fee-a'), 0) : 0;
  out.textContent = a > 0 && p > 0 ? 'על הקרן כולה — ' + ils(a * p / 100 / (isYear() ? 1 : 12)) + (isYear() ? ' לשנה' : ' לחודש') + '. ' : '';
}
function feeStepsRaw() {
  var b = box(); if (!b) return [];
  return Array.prototype.map.call(b.querySelectorAll('.fee-step'), function (x) {
    var i = x.querySelector('[data-fv]');
    return { m: x.querySelector('[data-fm]').value, v: i.value.trim() ? readNum(i, 0) : NaN };
  });
}
function feeStepAdd() {
  var s = document.getElementById('fee-steps'); if (!s) return;
  s.insertAdjacentHTML('beforeend', stepHTML(null, isPct()));
  s.lastElementChild.querySelector('[data-fm]').focus();
}
function feeStepRm(el) { el.closest('.fee-step').remove(); }
// מה שבטופס — {a, p, every, month, steps}, או null והודעה; opt — מתווך, שהאחוז שלו רשות (אפשר אחוז לכל הלוואה); שינוי ב-0 — הפסקה מאותו חודש
function feeRead(opt) {
  var pct = isPct(), v = readNum(document.getElementById('fee-a'), 0), raw = feeStepsRaw();
  if (opt && !(v > 0) && !raw.length) return { a: null, p: null, every: isYear() ? 'year' : 'month', month: isYear() ? +val('fee-month') || null : null, steps: null };
  if (!(v > 0)) { toast(pct ? MSG_FEE_PCT : MSG_FEE_AMT, null, 'warn'); return null; }
  if (raw.some(function (s) { return !/^\d{4}-\d{2}$/.test(s.m) || !(s.v >= 0); })) { toast(MSG_FEE_STEP, null, 'warn'); return null; }
  raw.sort(function (x, y) { return x.m < y.m ? -1 : x.m > y.m ? 1 : 0; });
  return { a: pct ? null : v, p: pct ? v : null, every: isYear() ? 'year' : 'month', month: isYear() ? +val('fee-month') || null : null,
           steps: raw.length ? raw.map(function (s) { return pct ? { m: s.m, p: s.v } : { m: s.m, a: s.v }; }) : null };
}

// בטופס ההלוואה — מתווך שנבחר פותח את האחוז שלו בהלוואה הזו, והאחוז הכללי שלו — בטקסט הממלא
function brokerPick() {
  var bx = document.getElementById('o-br-box'), id = val('o-broker'), b = id && lookupById(id), i = document.getElementById('o-br-pct');
  if (!bx) return;
  bx.hidden = !b;
  if (!b) { i.value = ''; return; }
  var r = brokerRule(b), p = feeOn(r) ? feeRate(r, loanCurMonth()).p : 0;
  i.placeholder = p > 0 ? p + '% — הכללי שלו' : 'אחוז לשנה';
}

export { brokerPick, feeFieldsHTML, feeMode, feeRead, feeStepAdd, feeStepRm, feeSync };
