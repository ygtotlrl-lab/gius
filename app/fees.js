// app/fees.js — דמי התפשרות של ההלוואה: שדות הכלל שבטופס, והשאלה ממתי שינוי בקרן משפיע עליהם
// הכלל — אחוז מהקרן שנותרה (לשנה שלמה, ומתחלק ל-12); כל חודש, או פעם בשנה בחודש קבוע; ושינויים, כל אחד מחודש מסוים.
import { readNum } from '../core/util.js';
import { runSave } from '../core/sync.js';
import { closeModal, esc, openModal, toast } from '../core/ui.js';
import { MONTH_SHORT, MSG_FEE_PCT, MSG_FEE_STEP, MSG_SAVED_OK, TTL_FEE_WHEN } from './constants.js';
import { icon } from './icons.js';
import { ils, monthLabel, shiftMonth, val } from './domain.js';

function isYear() { return val('fee-every') === 'year'; }
function stepHTML(s) {
  return '<div class="fee-step"><input class="inp" type="month" data-fm aria-label="מחודש" value="' + esc(s && s.m || '') + '">' +
    '<input class="inp" data-fv inputmode="decimal" aria-label="אחוז חדש" placeholder="אחוז" value="' + esc(s && s.p || '') + '">' +
    '<button type="button" class="ln-set-edit" data-act="fee-step-rm" aria-label="הסרת השינוי" title="הסרת השינוי">' + icon('close') + '</button></div>';
}
// r — הכלל (`feeRule`); בתחתיתו — «מספר תשלומים»
function feeFieldsHTML(r) {
  var year = r.every === 'year';
  return '<div id="fee-box"><div class="fee-row">' +
      '<label class="fld"><span>אחוז מהקרן *</span><input class="inp" id="fee-p" inputmode="decimal" data-inp="fee" value="' + esc(r.p || '') + '"></label>' +
      '<label class="fld"><span>מתי</span><select class="inp" id="fee-every" data-chg="fee"><option value="month">כל חודש</option><option value="year"' + (year ? ' selected' : '') + '>פעם בשנה</option></select></label>' +
      '<label class="fld" id="fee-month-box"' + (year ? '' : ' hidden') + '><span>בחודש</span><select class="inp" id="fee-month"><option value="">חודש הלקיחה</option>' + MONTH_SHORT.map(function (m, i) {
        return '<option value="' + (i + 1) + '"' + (r.month === i + 1 ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></label>' +
      '<div class="fld"><span>מספר תשלומים</span><div class="ln-set-n">' +
        '<input class="inp" id="o-set-n" inputmode="numeric" placeholder="ללא הגבלה" value="' + esc(r.cap || '') + '"' + (r.cap ? '' : ' readonly') + '>' +
        '<button type="button" class="ln-set-edit" data-act="set-count" aria-label="קביעת מספר תשלומים" title="קביעת מספר תשלומים">' + icon('edit') + '</button></div></div>' +
    '</div>' +
    '<div id="fee-steps">' + r.steps.map(stepHTML).join('') + '</div>' +
    '<button type="button" class="btn sm soft" data-act="fee-step-add">' + icon('plus') + 'שינוי מחודש מסוים</button></div>';
}
function feeSync() {
  var box = document.getElementById('fee-month-box'); if (!box) return;
  box.hidden = !isYear();
  // מה יוצא מהאחוז — לפי סכום ההלוואה שבטופס
  var out = document.getElementById('fee-calc'), a = readNum(document.getElementById('o-amount'), 0), p = readNum(document.getElementById('fee-p'), 0);
  if (out) out.textContent = a > 0 && p > 0 ? p + '% מהקרן הם ' + ils(a * p / 100) + ' לשנה' + (isYear() ? ', בתשלום אחד' : ' — ' + ils(a * p / 100 / 12) + ' בכל חודש') + '. ' : '';
}
function feeStepAdd() {
  var s = document.getElementById('fee-steps'); if (!s) return;
  s.insertAdjacentHTML('beforeend', stepHTML(null));
  s.lastElementChild.querySelector('[data-fm]').focus();
}
function feeStepRm(el) { el.closest('.fee-step').remove(); }
// מה שבטופס — {p, every, month, steps}, או null והודעה; שינוי ב-0 — הפסקה מאותו חודש
function feeRead() {
  var p = readNum(document.getElementById('fee-p'), 0);
  var steps = Array.prototype.map.call(document.querySelectorAll('#fee-steps .fee-step'), function (x) {
    var i = x.querySelector('[data-fv]');
    return { m: x.querySelector('[data-fm]').value, p: i.value.trim() ? readNum(i, 0) : NaN };
  });
  if (!(p > 0)) { toast(MSG_FEE_PCT, null, 'warn'); return null; }
  if (steps.some(function (s) { return !/^\d{4}-\d{2}$/.test(s.m) || !(s.p >= 0); })) { toast(MSG_FEE_STEP, null, 'warn'); return null; }
  steps.sort(function (x, y) { return x.m < y.m ? -1 : x.m > y.m ? 1 : 0; });
  return { p: p, every: isYear() ? 'year' : 'month', month: isYear() ? +val('fee-month') || null : null, steps: steps.length ? steps : null };
}

// הקרן משתנה — ממתי זה משפיע על דמי ההתפשרות: כבר מהחודש m, או רק מהחודש שאחריו. סגירה בלי בחירה — אינה שומרת
var _when = null;
function feeWhen(m, txt, save, msg) {
  _when = { fn: save, msg: msg || MSG_SAVED_OK };
  // השדה משחרר את המיקוד — שורת ההוספה מצוירת מחדש רק כשלא מקלידים בה, והסכום שנשמר היה נשאר בה
  if (document.activeElement) document.activeElement.blur();
  var opt = function (v, t, s) { return '<button type="button" data-act="fee-when" data-v="' + v + '"><span>' + esc(t) + '</span><small>' + esc(s) + '</small></button>'; };
  openModal(TTL_FEE_WHEN, '<p class="fee-when-t">' + esc(txt) + ' ממתי לחשב את דמי ההתפשרות לפי הקרן החדשה?</p><div class="ln-choice fee-when">' +
    opt('now', 'כבר מהחודש', 'דמי ההתפשרות של ' + monthLabel(m) + ' — לפי הקרן החדשה') +
    opt('next', 'רק מהחודש הבא', 'מ' + monthLabel(shiftMonth(m, 1)) + ', והחודש הזה נשאר כמו שהוא') + '</div>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>', icon('coins'));
}
function feeWhenPick(el) {
  var f = _when, v = el.dataset.v;
  _when = null; closeModal();
  if (f) return runSave(function () { return f.fn(v); }, f.msg);
}

export { feeFieldsHTML, feeRead, feeStepAdd, feeStepRm, feeSync, feeWhen, feeWhenPick };
