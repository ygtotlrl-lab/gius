// app/broker.js — פאנל המתווך: ההלוואות שמשויכות אליו, והאחוז שלו בכל אחת — בנוסף לדמי ההתפשרות של ההלוואה עצמה
import { readNum } from '../core/util.js';
import { idEq } from '../core/sync.js';
import { closeModal, esc, openModal, toast } from '../core/ui.js';
import { MONTH_SHORT, BROKER_PARTS, MSG_BROKER_PCT, MSG_BROKER_VIA, TTL_BROKER } from './constants.js';
import { state } from './state.js';
import { icon } from './icons.js';
import { feeBal, monthLabel, feeOn, feeRate, feeRule, loanCurMonth, loanDirect, loanIsChecks, brokerRule, ils, lenderOf, loanBalance, loanBroker, loanTakenMonth, lookupById, lookupPut, sum, update, val } from './domain.js';

// הקרן שלפיה מחושב החודש הנוכחי — אותה קרן כמו ברשימה ובדשבורד: החזר מהחודש משפיע לפי מה שנבחר בו
function bal(l) { return feeBal(l, loanCurMonth()); }
function loanLab(l) { return lenderOf(l) + ' — ' + ils(loanBalance(l)); }
// דמי ההתפשרות של המלווה בחודש הנוכחי — לחודש, או לשנה כשהם פעם בשנה
function lenderFee(l) {
  var r = feeRule(l);
  if (loanIsChecks(l) || !feeOn(r)) return null;
  var x = feeRate(r, loanCurMonth()), year = r.every === 'year';
  return { year: year, v: Math.round(bal(l) * x / 100 / (year ? 1 : 12)) };
}
// למי עוברים דמי ההתפשרות של המלווה — ישירות אליו, דרך המתווך, או חלק ישירות והשאר דרך המתווך
function viaHTML(l) {
  var f = lenderFee(l), k = l.broker_via && l.broker_via.k || '';
  if (!f || !f.v) return '';
  return '<div class="br-via"><label class="fld"><span>דמי ההתפשרות של המלווה — ' + esc(ils(f.v)) + (f.year ? ' לשנה' : ' לחודש') + '</span><select class="inp" data-bv data-chg="broker" aria-label="דמי ההתפשרות של ' + esc(lenderOf(l)) + '">' +
      [['', 'ישירות למלווה'], ['all', 'דרך המתווך'], ['part', 'הסדר — חלק למלווה, והשאר דרך המתווך']].map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === k ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>' +
    '<label class="fld" data-bd-box><span>ישירות למלווה' + (f.year ? ', לשנה' : ', לחודש') + ' *</span><input class="inp" data-bd data-amt inputmode="decimal" data-inp="broker" value="' + esc(loanDirect(l, bal(l)) || '') + '"></label>' +
    '<small data-bt></small></div>';
}
function viaOf(x) {
  var s = x.querySelector('[data-bv]'), l = loanOf(x.dataset.lid), f = lenderFee(l);
  if (!s || !s.value) return null;
  var d = s.value === 'part' ? readNum(x.querySelector('[data-bd]'), 0) : 0, base = bal(l), was = l.broker_via;
  return { ok: s.value === 'all' || (d > 0 && d < f.v), year: f.year, v: Math.max(0, f.v - d),
           // סכום שלא השתנה נשאר על הקרן שבה נקבע — עיגול חוזר היה מזיז אותו
           save: s.value === 'all' ? { k: 'all' } : was && was.k === 'part' && loanDirect(l, base) === d ? was : { k: 'part', a: d, b: base } };
}
function rowHTML(l, open) {
  // סגורה — השם, הקרן ומה שיוצא; ולחיצה פותחת את ההגדרות שלה, אחת בכל פעם
  return '<details class="br-row" name="br-row" data-lid="' + esc(l.client_id) + '"' + (open ? ' open' : '') + '><summary><span class="br-n"><b>' + esc(lenderOf(l)) + '</b><small>קרן ' + esc(ils(bal(l))) + (loanTakenMonth(l) ? '' : ' · חסר תאריך לקיחה, ולכן אינו נספר') + '</small></span><span class="br-m"><b data-bm></b><small data-bs></small></span>' + icon('down') + '</summary><div class="br-in">' +
    '<label class="fld"><span>האחוז של המתווך *</span><span class="br-p"><input class="inp" data-bp inputmode="decimal" data-inp="broker" aria-label="אחוז למתווך — ' + esc(lenderOf(l)) + '" value="' + esc(+l.broker_pct || '') + '"><i>%</i></span></label>' + viaHTML(l) +
    '<button type="button" class="btn sm ghost br-rm" data-act="broker-rm">' + icon('close') + 'הסרה מהמתווך</button></div></details>';
}
function rows() { return Array.prototype.slice.call(document.querySelectorAll('#br-rows .br-row')); }
function loanOf(id) { return state.loans.filter(function (l) { return idEq(l.client_id, id); })[0]; }
// הבורר — הלוואות שלא הוחזרו, בלי מתווך אחר ושאינן כבר בפאנל
function addOpts() {
  var bid = document.getElementById('br-id').value, on = rows().map(function (x) { return x.dataset.lid; });
  return '<option value="">＋ שיוך הלוואה…</option>' + state.loans.filter(function (l) {
    var b = loanBroker(l);
    return loanBalance(l) > 0 && on.indexOf(String(l.client_id)) < 0 && (!b || idEq(b.client_id, bid));
  }).sort(function (a, b) { return lenderOf(a).localeCompare(lenderOf(b), 'he') || loanBalance(b) - loanBalance(a); })
    .map(function (l) { return '<option value="' + esc(l.client_id) + '">' + esc(loanLab(l)) + '</option>'; }).join('');
}
function brokerOpen(el) {
  var b = lookupById(el.dataset.id);
  if (!b) return;
  var r = brokerRule(b), own = state.loans.filter(function (l) { return idEq(l.broker_client_id, b.client_id); });
  openModal(TTL_BROKER + b.label,
    '<input type="hidden" id="br-id" value="' + esc(b.client_id) + '">' +
    '<div class="f2 br-when"><label class="fld"><span>מתי הוא מקבל</span><select class="inp" id="br-every" data-chg="broker"><option value="month">כל חודש</option><option value="year"' + (r.every === 'year' ? ' selected' : '') + '>פעם בשנה</option></select></label>' +
      '<label class="fld" id="br-month-box"><span>בחודש</span><select class="inp" id="br-month"><option value="">חודש הלקיחה</option>' + MONTH_SHORT.map(function (m, i) {
        return '<option value="' + (i + 1) + '"' + (r.month === i + 1 ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></label></div>' +
    '<div id="br-rows">' + own.sort(function (a, b) { return loanBalance(b) - loanBalance(a); }).map(function (l) { return rowHTML(l); }).join('') + '</div>' +
    '<select class="inp" id="br-add" data-chg="broker-add" aria-label="שיוך הלוואה"></select>' +
    '<div class="br-sum" id="br-sum"></div>' +
    '<div class="hint">האחוז שלו הוא בנוסף לדמי ההתפשרות של ההלוואה עצמה, ונשאר קבוע. כשהקרן משתנה — הסכום מתעדכן לבד, מהחודש שנבחר בשינוי. הסכומים כאן — של ' + esc(monthLabel(loanCurMonth())) + '.</div>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button><button class="btn" data-act="broker-save" data-ksave>' + icon('save') + 'שמירה</button>', icon('user'));
  document.getElementById('br-add').innerHTML = addOpts();
  brokerSync();
}
function brokerSync() {
  var ev = document.getElementById('br-every'); if (!ev) return;
  var year = ev.value === 'year', tot = 0, via = { all: 0, part: 0 }, viaY = { all: 0, part: 0 };
  document.getElementById('br-month-box').hidden = !year;
  rows().forEach(function (x) {
    var a = Math.round(bal(loanOf(x.dataset.lid)) * readNum(x.querySelector('[data-bp]'), 0) / 100 / (year ? 1 : 12));
    tot += a; x.querySelector('[data-bm]').textContent = ils(a);
    var bs = x.querySelector('[data-bs]'), pc = readNum(x.querySelector('[data-bp]'), 0);
    bs.textContent = pc ? pc + '%' : 'חסר אחוז';
    var box = x.querySelector('[data-bd-box]'); if (!box) return;
    var v = viaOf(x);
    box.hidden = x.querySelector('[data-bv]').value !== 'part';
    x.querySelector('[data-bt]').textContent = v && v.ok ? 'דרך המתווך: ' + ils(v.v) + (v.year ? ' פעם בשנה' : ' לחודש') + (box.hidden ? '' : '. כשהקרן משתנה — שני החלקים משתנים איתה') : '';
    if (v && v.ok) bs.textContent += ' · ועוד ' + ils(v.v) + ' דרכו';
    if (v && v.ok) (v.year ? viaY : via)[v.save.k] += v.v;
  });
  var L = [[BROKER_PARTS.pct + (year ? ', פעם בשנה' : ''), tot]];
  ['all', 'part'].forEach(function (k) {
    if (via[k]) L.push([BROKER_PARTS[k], via[k]]);
    if (viaY[k]) L.push([BROKER_PARTS[k] + ', פעם בשנה', viaY[k]]);
  });
  if (!year && via.all + via.part) L.push(['להעביר לו — ' + monthLabel(loanCurMonth()), tot + via.all + via.part, 1]);
  document.getElementById('br-sum').innerHTML = L.map(function (x) { return '<div' + (x[2] || L.length === 1 ? ' class="on"' : '') + '><span>' + esc(x[0]) + '</span><b>' + esc(ils(x[1])) + '</b></div>'; }).join('');
}
function brokerAdd(el) {
  var l = loanOf(el.value);
  if (l) {
    document.getElementById('br-rows').insertAdjacentHTML('beforeend', rowHTML(l, true));
    rows().pop().querySelector('[data-bp]').focus();
  }
  el.innerHTML = addOpts(); brokerSync();
}
function brokerRm(el) {
  el.closest('.br-row').remove();
  document.getElementById('br-add').innerHTML = addOpts(); brokerSync();
}
function brokerSave() {
  var id = document.getElementById('br-id').value, b = lookupById(id), on = {}, vias = {}, bad = false, badV = false;
  rows().forEach(function (x) { var p = readNum(x.querySelector('[data-bp]'), 0); on[x.dataset.lid] = p; if (!(p > 0)) { if (!bad) x.open = true; bad = true; } var v = viaOf(x); if (v && !v.ok) { if (!bad && !badV) x.open = true; badV = true; } vias[x.dataset.lid] = v ? v.save : null; });
  if (bad) { toast(MSG_BROKER_PCT, null, 'warn'); return; }
  if (badV) { toast(MSG_BROKER_VIA, null, 'warn'); return; }
  var year = val('br-every') === 'year', fee = { every: year ? 'year' : 'month', month: year ? +val('br-month') || null : null }, r = brokerRule(b);
  if (fee.every !== r.every || (fee.month || 0) !== r.month) lookupPut(Object.assign({}, b, { fee: fee, updated_at: Date.now() }));
  state.loans.slice().forEach(function (l) {
    var mine = idEq(l.broker_client_id, id), p = on[l.client_id], v = vias[l.client_id] || null;
    if (p > 0 && (!mine || +l.broker_pct !== p || JSON.stringify(v) !== JSON.stringify(l.broker_via || null))) update('g_loans', l.client_id, { broker_client_id: id, broker_pct: p, broker_via: v });
    else if (mine && !p) update('g_loans', l.client_id, { broker_client_id: null, broker_pct: null, broker_via: null });
  });
  closeModal();
  return b;
}

export { brokerAdd, brokerOpen, brokerRm, brokerSave, brokerSync };
