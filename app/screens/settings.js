// app/screens/settings.js — ההגדרות: שבע הרשימות והיעד החודשי
import { dragDef, esc, lookupDragApply, lookupSeed, openModal, toast } from '../../core/ui.js';
import { readNum } from '../../core/util.js';
import { KV_TABLE, LISTS, LK_AMBASSADOR, LK_BROKER, MSG_SHT_LINK_COPIED, MSG_SHT_LINK_FAIL, SHT_PAGE_URL, MSG_AMOUNT_POSITIVE, TTL_ADD_PRE, TTL_EDIT_PRE, TTL_GOAL_BONUS, TTL_GOAL_DEFAULT } from '../constants.js';
import { gauthCardHTML } from '../../core/gauth.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { $, isManagerAmb, shtManagers, TARGET_BONUS_KEY, targetBonus, TARGET_DEFAULT_KEY, emptyBox, ils, insert, listDef, lookupRows,
         targetDefault, upsertBy, val } from '../domain.js';

// ── הרשימות ──
// רשימה שעוד לא נזרעה מוצגת מנקודת הפתיחה, במזהים שהזריעה תיתן לה — עריכה וגרירה זורעות קודם.
function lookupShown(l) {
  var rows = lookupRows(l.kind);
  if (rows.length) return rows;
  return l.dflt.map(function (label) { return { client_id: l.kind + ':' + label, label: label }; });
}

function lookupCardHTML(l) {
  var rows = lookupShown(l);
  var h = '<section class="card look-card"><h2>' + esc(l.title) + '<span class="cnt">' + rows.length + '</span>' +
    '<span class="sp"><button class="btn sm" data-act="look-add" data-k="' + esc(l.kind) + '">' + icon('plus') + esc(l.one) + '</button></span></h2>';
  if (!rows.length) return h + emptyBox('settings', 'אין עדיין פריטים ברשימה') + '</section>';
  return h + '<div class="look-list">' + rows.map(function (r) {
    return '<div class="list-item" data-act="look-edit" data-k="' + esc(l.kind) + '" data-drag="' + esc(l.kind) + '" data-id="' + esc(r.client_id) + '">' +
      '<span class="grip" data-grip aria-hidden="true">⣿</span>' +
      '<span class="list-val">' + esc(r.label) + '</span>' +
      // מנהל — מגן שנדלק ונכבה בלחיצה (`sht_managers`): השגריר רואה בקישור את כולם, ומי שהמייל שלו של שגריר מנהל — נכנס להגדרות
      (l.kind === LK_AMBASSADOR ? '<button class="look-admin' + (isManagerAmb(r.label) ? ' on' : '') + '" data-act="amb-mgr" data-v="' + esc(r.label) + '" aria-pressed="' + isManagerAmb(r.label) +
        '" aria-label="מנהל" title="' + (isManagerAmb(r.label) ? 'מנהל — לחיצה מבטלת' : 'סימון כמנהל') + '">' + icon('admin') + '</button>' : '') +
      // מתווך — הפאנל שלו: ההלוואות והאחוז בכל אחת (`app/broker.js`)
      (l.kind === LK_BROKER ? '<button class="look-link" data-act="broker-open" data-id="' + esc(r.client_id) + '">' + icon('settings') + '<span>ניהול</span></button>' : '') +
      (l.kind === LK_AMBASSADOR ? '<button class="look-link" data-act="sht-link" data-id="' + esc(r.client_id) + '" aria-label="העתקת קישור אישי לשטרות" title="העתקת קישור אישי לשטרות">' +
        icon('link') + '<span>העתקת קישור</span></button>' : '') + '</div>';
  }).join('') + '</div></section>';
}

// ── הקישור האישי לשטרות ──
// לכל שגריר קישור אחד, והקוד שבו הוא הכניסה לדף השגרירים (הריפו dapim) — השער בודק אותו מול g_shtar_links.
// הלחיצה הראשונה יוצרת את הקישור; הקוד אחרי # — אינו נשלח לשרת האתר ואינו נרשם ביומניו.
function linkCode() {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', buf = new Uint8Array(24), out = '';
  crypto.getRandomValues(buf);
  for (var i = 0; i < buf.length; i++) out += abc.charAt(buf[i] % abc.length);
  return out;
}
function copyText(txt) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
  return new Promise(function (ok, fail) {
    var ta = document.createElement('textarea');
    ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var done = false; try { done = document.execCommand('copy'); } catch (e) { }
    ta.remove();
    if (done) ok(); else fail(new Error('copy'));
  });
}
function shtLinkCopy(ambId) {
  var cur = null;
  state.shtarLinks.forEach(function (x) { if (x.ambassador_client_id === ambId) cur = x; });
  var p = cur ? Promise.resolve(cur) : insert('g_shtar_links', { ambassador_client_id: ambId, code: linkCode() });
  return p.then(function (l) { return copyText(SHT_PAGE_URL + '#' + l.code); })
    .then(function () { toast(MSG_SHT_LINK_COPIED, null, 'good'); }, function () { toast(MSG_SHT_LINK_FAIL, null, 'warn'); });
}

LISTS.forEach(function (l) {
  dragDef(l.kind, function (list, kind) { lookupSeed(kind, l.dflt); lookupDragApply(list, kind); });
});

// מנהל בשטרות — נדלק ונכבה ליד השגריר, ונשמר בהגדרה `sht_managers`.
function ambMgrToggle(label) {
  var cur = shtManagers().slice(), i = cur.indexOf(label);
  if (i >= 0) cur.splice(i, 1); else cur.push(label);
  return upsertBy(KV_TABLE, { key: 'sht_managers', value: JSON.stringify(cur) });
}

function goalRow(act, label, n) {
  return '<div class="row" data-act="' + act + '"><div class="main"><b>' + label + '</b></div>' +
    '<div class="end">' + (n > 0 ? ils(n) : '— לא הוגדר —') + '</div>' +
    '<button class="btn ghost sm ic" data-act="' + act + '" aria-label="עריכת ' + label + '">' + icon('edit') + '</button></div>';
}

function viewSettings() {
  var h = '<div class="grid2">' + LISTS.map(lookupCardHTML).join('') + '</div>';

  // ── היעד החודשי — אחד לכל החודשים ──
  h += '<section class="card"><h2>יעד חודשי</h2>' +
    goalRow('target-default', 'יעד קבוע', targetDefault()) + goalRow('target-bonus', 'יעד בונוס', targetBonus());
  return h + '</section>' + gauthCardHTML();
}

// כפתור אחד לשני המסלולים, ומחיקה רק בעריכה.
function lookupForm(kind, r) {
  var l = listDef(kind);
  openModal((r ? TTL_EDIT_PRE : TTL_ADD_PRE) + (l ? l.one : ''),
    '<label class="fld"><span>' + esc(l ? l.one : 'ערך') + '</span>' +
    '<input class="inp" id="l-label" autocomplete="off" value="' + esc(r ? r.label : '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (r ? '<button class="btn danger" data-act="look-del" data-id="' + esc(r.client_id) + '">מחיקה</button>' : '') +
    '<button class="btn" data-act="look-save" data-id="' + esc(r ? r.client_id : '') + '" data-k="' + esc(kind) + '" data-ksave>' + icon('save') + 'שמירה</button>');
  var inp = $('#l-label'); if (inp) inp.focus();
}

function formTargetDefault() {
  openModal(TTL_GOAL_DEFAULT,
    '<label class="fld"><span>סכום *</span><input class="inp" data-amt id="tgd-amount" inputmode="decimal" value="' + (targetDefault() || '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="target-default-save" data-ksave>' + icon('save') + 'שמירה</button>');
}

function saveTargetDefault() {
  var n = readNum($('#tgd-amount'), 0);
  if (!(n > 0)) { toast(MSG_AMOUNT_POSITIVE, null, 'warn'); return; }
  return upsertBy(KV_TABLE, { key: TARGET_DEFAULT_KEY, value: JSON.stringify(n) });
}

// יעד הבונוס — ריק מבטל אותו
function formTargetBonus() {
  openModal(TTL_GOAL_BONUS,
    '<label class="fld"><span>סכום</span><input class="inp" data-amt id="tgb-amount" inputmode="decimal" value="' + (targetBonus() || '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="target-bonus-save" data-ksave>' + icon('save') + 'שמירה</button>');
}
function saveTargetBonus() {
  return upsertBy(KV_TABLE, { key: TARGET_BONUS_KEY, value: JSON.stringify(Math.max(0, readNum($('#tgb-amount'), 0))) });
}

export { ambMgrToggle, shtLinkCopy, formTargetBonus, formTargetDefault, lookupForm, saveTargetBonus, saveTargetDefault, viewSettings };
