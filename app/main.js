// app/main.js — העלייה, הקליפה, מפת הפעולות והניווט
import { appConfigure, dayToday, getDeviceId, uniqHas,
         netTimeout } from '../core/util.js';
import { afterSave, eraKeys, errToast, idEq, newClientId, pendCount, pendRender,
         runSave, sbWatch, schedulePush, tombKill } from '../core/sync.js';

import { lsOpen } from '../core/storage.js';
import { MIRROR, mirrorKey, mirrorTables } from '../core/mirror.js';
import { logAwait } from '../core/log.js';
import { bootRun } from '../core/boot-run.js';
import { GAUTH_ACTIONS, gauthAccountOpen, gauthClientOpts, gauthGate, gauthHeaders, gauthUser } from '../core/gauth.js';
import { actWire, alertClose, ask, closeAsk, closeModal, comboFocus, comboInput, comboMake, comboMore, comboPick, dragCancel, dragDown, dragMove,
         dragUp, esc, goTake, lookupSeed, modalDismiss, openModal, scrollKeep, scrollPut, shellBare, swApply, swHideUpdate, toast, uiNoDialog } from '../core/ui.js';
import { KV_TABLE, LK_BROKER, MORE, MSG_BROKER_USED, MSG_DELETE_ACT, MSG_REMOVE_ACT, MSG_DEL_BUDGET, MSG_DEL_EVENT, MSG_DEL_DONOR, MSG_DEL_LOAN, MSG_DEL_LOOKUP,
         MSG_DEL_NOTE, MSG_DEL_PAY, MSG_DEL_SHT, MSG_DEL_SHT_CALL, MSG_DEL_PLAN, MSG_DEL_PLEDGE, MSG_DEL_TASK,
         MSG_NEED_VALUE, MSG_VALUE_EXISTS, PUSH_TABLES, SUPABASE_ANON_KEY, SUPABASE_URL, TABLES,
         TABS, APP_FIRST_MONTH, SHT_PAGE, MSG_CALL_SAVED, MSG_DELETED, MSG_GOAL_BONUS_SAVED, MSG_GOAL_DEFAULT_SAVED, MSG_REMOVED, MSG_SAVED_OK, MSG_SHT_MOVED, MSG_TASK_SAVED, TTL_MORE } from './constants.js';
import { S, shell, state } from './state.js';
import { $, applyMirrorToState, donorById, donorNewCancel, donorNewSave, initials, listDef, lookupById,
         lookupPut, lookupRows, mirrorHasData, monthKeyOf, pendRowKey, pledgeById, rowPendingKey,
         shiftMonth, softDelete, stripRows, syncNow, tableMeta, update, viewBare, canSettings } from './domain.js';
import { icon } from './icons.js';
import { cheerKeep, cheerCheck, cheerMonth } from './cheer.js';
import { motionHeld, motionLeft } from './motion.js';
import { viewDash } from './screens/dash.js';
import { DATEPAIR_ACTIONS } from '../core/datepair.js';
import { cardDial, cardNoteSave, datesToggle, datesAdd, datesAlsoRm, datesDel, datesEdit, datesOff, cardRowsHTML, cardShare, formDonor, methodPick, payPledgePick, formPay, formPledge, pSoSync, saveDonor, savePay, savePledge, soSync,
         soFreeToggle, soUneqToggle, viewCards } from './screens/cards.js';
import { formPlan, planShare, savePlan, viewPlan } from './screens/plan.js';
import { dtClear, dtDay, dtDone, dtDow, dtInput, dtMon, dtToggle, formTask, saveTask, subAdd, subEdDot, subRm, taskStep, taskSubToggle, tasksBodyHTML, tasksShare, tasksStarRefresh, tasksStarred, viewTasks } from './screens/tasks.js';
import { closeNoteFull, formNote, noteColorPick, viewNotes } from './screens/notes.js';
import { brokerAdd, brokerOpen, brokerRm, brokerSave, brokerSync } from './broker.js';
import { feeStepAdd, feeStepRm, feeSync, feeWhenPick } from './fees.js';
import { addLoanMove, delLoanMove, ckMode, ckSync, finMode, finOn, intSync, formLoanMove, loanKindPick, loanViaPick, planDlg, planGo, planMode, planOn, planSync, loansAfter, loansPartial, saveLoanMove, loansBodyHTML, saveLoan, setCount, viewLoans } from './screens/loans.js';
import { callById, callStatusPick, formCall, formShtar, personById, saveCall, saveShtar, shtCallSave, shtClose, formNext, saveNext, shtNextTo, shtListHTML, shtMethodPick, shtOpen, shtRefresh,
         shtStatusPick, shtStep, shtGiveHTML, viewShtarot } from './screens/shtarot.js';
import { formBudget, formEvent, saveBudget, saveEvent, viewBudget } from './screens/budget.js';
import { ambMgrToggle, shtLinkCopy, formTargetBonus, formTargetDefault, lookupForm, saveTargetBonus, saveTargetDefault,
         viewSettings } from './screens/settings.js';

// ── החיווט ──
// החיווט נמסר בשומרי קריאה — ה-CFG מוגדרים בהמשך, והשומר קורא אותם בזמן הקריאה ולא בזמן המסירה.
appConfigure({
  get LOG_CFG() { return LOG_CFG; },
  get DEV_CFG() { return DEV_CFG; },
  get DOM_ACTIONS() { return DOM_ACTIONS; },
  get ERA_CFG() { return ERA_CFG; },
  get GAUTH_CFG() { return GAUTH_CFG; },
  get NOTIFY_CFG() { return NOTIFY_CFG; },
  get LOOKUP_CFG() { return LOOKUP_CFG; },
  get LS_CFG() { return LS_CFG; },
  get MIRROR_CFG() { return MIRROR_CFG; },
  get PEND_CFG() { return PEND_CFG; },
  get PL_CFG() { return PL_CFG; },
  get PUSH_CFG() { return PUSH_CFG; },
  get RTY_CFG() { return RTY_CFG; },
  // גרסה חדשה — הרענון ממתין לסוף המילוי שבדשבורד, ואחריו המסך חוזר בלי למלא שוב
  get swCalm() { return shell.calm; },
  get swBeforeReload() { return cheerKeep; },
  get saveRefresh() { return saveRefresh; }
});

// הכניסה עם Google (core/gauth.js) — הלקוח של האפליקציה, וכרטיס החשבון בצורת שאר הכרטיסים;
// וההתראות (core/push.js) — המשתמש מזוהה מול השער באסימון הסשן
var GAUTH_CFG = {
  sb: function () { return S.sb; },
  card: function (title, inner) { return '<section class="card ga-card"><h2>' + esc(title) + '</h2>' + inner + '</section>'; }
};
var NOTIFY_CFG = {
  auth: async function () { return { headers: await gauthHeaders() }; },
  user: function () { return gauthUser(); }
};

// הרשימות לסידור — השורות והכתיבה של גיוס, והזריעה והסידור בליבה; הכתיבה המקומית כבר דורכת את הדחיפה.
var LOOKUP_CFG = {
  rows:   function (kind) { return lookupRows(kind); },
  put:    function (row) { lookupPut(row); },
  after:  function () { schedulePush(); },
  render: function () { render(); }
};

// tables היא פונקציה ולא מערך — TABLES מוצהר אחרי הבלוק, וקריאה בו כאן הייתה מקבלת undefined.
// טבלה שאינה נדחפת מוכרזת ב-noPush עם המסלול שדוחף אותה — רשומת אב או סוד.
var MIRROR_CFG = {
  prefix: self.APP.prefix + 'mirror_',
  tables: function () { return TABLES.map(function (m) { return m.t; }); },
  // ריק ומוצהר — שדה חסר נקרא «לא נשאל», וריק נקרא «נמדד ואין».
  noPush: [],
  empty:  function () { return []; },
  clean:  function (t, rows) { return stripRows(t, rows); },
  fail:   function (where, e) { console.error('[mirror] ' + where, e); },
};

var LS_CFG = {
  // cachePrefix נגזר משם האפליקציה שבתצורה ולא מקידומת האחסון — שם אחסון שישתנה היה מחזיר רשימה ריקה, והבאנר היה חוזר בכל טעינה.
  cachePrefix: self.APP.id + '-',
  logKey: 'g_ls_log',
  // הסימן נושא את תחילית האפליקציה — ה-origin משותף, וסימן אחד היה נדרס בכל דחייה.
  dismissKey: 'g_sw_dismissed',
  // מפתח שאינו במרשם נמחק בעלייה.
  keys: function () {
    return [LS_CFG.logKey, LS_CFG.dismissKey, DEV_CFG.key, PEND_CFG.key,
            LOG_CFG.logQueueKey]
      .concat(eraKeys(), mirrorTables().map(mirrorKey));
  }
};

// האפליקציה בפרויקט Supabase נפרד — ולכן sh_sync_log נוצרת בקובץ הסכימה שלה.
var LOG_CFG = {
  client: function () { return S.sb; },
  logQueueKey: 'g_log_queue',
  device: function () { try { return getDeviceId(); } catch (e) { return null; } },
  user: function () { var u = gauthUser(); return u ? (u.full_name || u.login) : null; }
};

// אין כאן תור ולכן אין extra — הסימונים הם מקור האמת היחיד.
var PEND_CFG = {
  key: 'g_pending',
  // סימון שקידומתו אינה כאן יורד בעלייה — אין לו כותב ואין שורה שתידחף ותוריד אותו.
  marks: function () { return PUSH_TABLES.map(function (t) { return pendRowKey(t, ''); }); },
  // בתום ההחזקה, תגית ממתין שנותרה צריכה להיכנס לשורות שכבר רונדרו — render שומר על מיקום הגלילה.
  redraw: function () { try { renderSoft(); } catch (e) { } }
};

// הריקון הוא syncNow ואין פונקציית דחיפה נפרדת — דחיפה בלי משיכה שקדמה לה מחזירה לחיים שורה שנמחקה במכשיר אחר.
var RTY_CFG = {
  flush:   function () { return syncNow(); },
  pending: function () { try { return pendCount() > 0; } catch (e) { return false; } },
};

// שורת החותמת מוחרגת מהמראה ב-stripRows — דחיפת-מצב שלה הייתה מחזירה לענן חותמת ישנה.
// ok() אינו נוגע ב-_lastPullOk — הוא עד המשיכה המלאה, ושיחה מוצלחת אחרת אינה עדות על מצב הענן.
var PL_CFG = {
  every:  3000,
  // אין כניסה — הבדיקה המחזורית פעילה כל עוד הלשונית גלויה, ותנאי של משתמש מחובר לא היה מתקיים כאן לעולם.
  // הבדיקה המחזורית — כל עוד הלשונית גלויה ויש משתמש מחובר
  active: function () { return document.visibilityState !== 'hidden' && !!gauthUser(); },
  seen:   function () { return S._gSeenTs; },
  note:   function (ts) { S._gSeenTs = ts; },
  ok:     function () { S._lastSeenOk = Date.now(); },
  pull:   function () { return syncNow(); },
  client: function () { return S.sb; },
  table:  function () { return KV_TABLE; },
};

var PUSH_CFG = {
  tables: PUSH_TABLES,
  chunk:  500,
  delay:  400,
  rows:   function (t) { return MIRROR[t] || []; },
  key:    function (t, row) { return rowPendingKey(t, row); },
  send:   function (t, rows) {
    return netTimeout(S.sb.from(t).upsert(stripRows(t, rows), { onConflict: tableMeta(t).key }));
  },
  run:    function () { syncNow(); },
};

var ERA_CFG = {
  prefix: self.APP.prefix,
  client: function () { return S.sb; },
  table:  function () { return KV_TABLE; },
  refresh: function () { return syncNow(); },
  log:    function (action, entries) { return logAwait(action, entries); }
};

// מזהה מכשיר אינו מזהה רשומה — אינו עובר ב-newClientId, ודי בשמונה תווים קריאים ביומן.
// מזהה שכבר במכשיר אינו משתנה לעולם — החלפתו מנתקת רישומים קיימים ביומן ממקורם.
var DEV_CFG = { key: 'g_device_id' };

document.title = self.APP.name;

// ── מעטפת המסך ──
var VIEW_LOADING = '<div class="view-loading" role="status" aria-label="טוען"><span class="view-spin"></span></div>';

// הכפתור הצף — הוספה במסך שיש בו מה להוסיף; בלוח הבקרה ובהגדרות אין.
var FAB_ACT = { cards: 'donor-new', plan: 'plan-new', tasks: 'task-new', notes: 'note-new',
                loans: 'loan-new', budget: 'event-new', shtarot: 'sht-new' };

var VIEWS = { dash: viewDash, cards: viewCards, plan: viewPlan, tasks: viewTasks, notes: viewNotes,
              loans: viewLoans, budget: viewBudget, shtarot: viewShtarot, settings: viewSettings };

// ההגדרות — למנהלים בלבד (מנהל ב-Google, או שגריר מנהל בשטרות — `canSettings`): מי שאינו מנהל אינו רואה את המסך, ובמקומו — «חשבון» (התראות במכשיר ויציאה), בחלון.
var ACCOUNT_TAB = { id: 'account', ic: 'user', label: 'חשבון' };
function moreTabs() { return MORE.map(function (t) { return t.id === 'settings' && !canSettings(gauthUser()) ? ACCOUNT_TAB : t; }); }

function tabOf(id) {
  var all = TABS.concat(moreTabs());
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return TABS[0];
}

function inMore(id) { return moreTabs().some(function (t) { return t.id === id; }); }


function renderShell() {
  // המשניים נצבעים גם הם, ומוצגים רק במסך רחב — שם «עוד» נעלם והסרגל פורס את כל המסכים.
  var tabsHTML = TABS.concat(moreTabs()).map(function (t) {
    var cls = (state.screen === t.id ? 'on' : '') + (inMore(t.id) ? ' wide-only' : '');
    return '<button data-act="tab" data-tab="' + t.id + '" class="' + cls.trim() + '">' +
      '<span class="ic">' + icon(t.ic) + '</span><span>' + t.label + '</span></button>';
  }).join('') +
    '<button data-act="more" class="narrow-only' + (inMore(state.screen) ? ' on' : '') + '" aria-haspopup="dialog">' +
      '<span class="ic">' + icon('more') + '</span><span>עוד</span></button>';
  var t = tabOf(state.screen);

  shellBare(false);
  $('header.topbar').innerHTML =
      '<div class="brand"><svg class="brand-mark" aria-hidden="true"><use href="#app-mark"/></svg><span class="brand-t">' + esc(t.title || t.label) + '</span></div>' +
      '<nav class="tabbar">' + tabsHTML + '</nav>' +
      '<button class="hd-av" data-act="ga-account" aria-label="החשבון" title="החשבון"><b class="lc">' + esc(initials((gauthUser() || {}).full_name)) + '</b></button>';
  var fab = $('#app > .fab'), act = FAB_ACT[state.screen];
  if (!act) { if (fab) fab.remove(); return; }
  if (!fab) { $('#app').insertAdjacentHTML('beforeend', '<button class="fab" aria-label="הוספה">' + icon('plus') + '</button>'); fab = $('#app > .fab'); }
  fab.setAttribute('data-act', act);
}

// ציור שלא המשתמש ביקש (סנכרון, תגית ממתין) — ממתין לסוף המילוי שבדשבורד
var _softT = 0;
function renderSoft() {
  clearTimeout(_softT);
  var left = state.screen === 'dash' ? motionLeft() : 0;
  if (left > 0) _softT = setTimeout(renderSoft, left); else render();
}
function render() {
  renderShell();
  // שטרות — מסך שכבר מצויר מתעדכן בחלקיו: הרשימה ארוכה, והכרטיס הפתוח נושא שדות ומקום גלילה.
  if (state.screen === 'shtarot' && S.lastViewKey === 'shtarot' && shtRefresh()) return;
  // הלוואות — כמו בשטרות: מסך שכבר מצויר מתעדכן בחלקיו, וטופס שפתוח בחלון ההלוואה אינו נדרס
  if (state.screen === 'loans' && S.lastViewKey === 'loans' && loansPartial()) return;
  // הערת הכרטיס — שדה שמקלידים בו אינו נדרס; הציור הבא, אחרי היציאה ממנו
  var ae = document.activeElement;
  if (ae && ae.dataset && ae.dataset.inp === 'card-note' && $('#view').contains(ae)) return;
  // חלון כרטיס שנבנה מחדש — הגלילה שבתוכו חוזרת למקומה
  var win = $('#view .card-win'), scr = win ? scrollKeep(win) : [];
  $('#view').innerHTML = (VIEWS[state.screen] || viewDash)();
  scrollPut(scr);
  if (state.screen === 'loans') loansAfter();
  // חלון «מועדפים» שפתוח מעל המשימות — מתעדכן עם המסך (סימון, השלמה, כוכב)
  if (state.screen === 'tasks') tasksStarRefresh();
  // קופצים לראש רק במעבר מסך — render נקראת גם מהבדיקה המחזורית, וגלילה ללא תנאי הייתה מקפיצה את המסך באמצע עבודה.
  if (state.screen !== S.lastViewKey) { window.scrollTo(0, 0); S.lastViewKey = state.screen; }
  cheerCheck();
}

// כניסה למסך — לוח הבקרה והתכנית בחודש של היום; הכרטיסים בלי סינון, לפי א״ב ובלי כרטיס פתוח.
function go(screen) {
  if (screen === 'account') { gauthAccountOpen(); return; }
  if (screen === 'settings' && !canSettings(gauthUser())) screen = 'dash';
  // איש שנשאר פתוח בשטרות — הנעילה שלו משתחררת ביציאה מהמסך.
  if (state.sht.open) shtClose();
  state.screen = screen;
  var m = monthKeyOf(dayToday());
  if (screen === 'dash') { state.month = m; state.dashPayAll = false; }
  if (screen === 'plan') { state.planMonth = m; state.planOpen = {}; }
  if (screen === 'cards') state.cards = { q: '', aff: '', pf: '', sort: 'abc', open: null, plOpen: null, tlOpen: false };
  if (screen === 'loans') { state.loansQ = ''; state.loansStatus = ''; state.loansSort = ''; state.loansOpen = null; state.lnWin = ''; }
  if (screen === 'budget') state.budgetOpen = null;
  if (screen === 'shtarot') { state.sht.q = ''; state.sht.f = 'queue'; state.sht.amb_f = ''; state.sht.lim = 0; state.sht.nav = []; state.sht.giveOpen = false; }
  if (screen === 'tasks') { state.tasks_ui.extra = ''; state.tasks_ui.q = ''; }
  closeModal();
  render();
}

// החיפוש מצייר את גוף המסך בלבד — ציור מלא היה מחליף את השדה ומפיל את המקלדת באמצע ההקלדה.
function tasksRefresh() {
  var box = $('#tasks-body');
  if (box) box.innerHTML = tasksBodyHTML(); else render();
}

function loansRefresh() {
  var box = $('#loans-list');
  if (box) box.innerHTML = loansBodyHTML(); else render();
}

// בשטרות הרשימה ארוכה והכרטיס נושא שדות — הציור החלקי שומר על החיפוש, על הגלילה ועל מה שהוקלד.
function shtListRefresh() {
  var box = $('#sht-list');
  if (box) box.innerHTML = shtListHTML(); else render();
}

// החלון של הכרטיס נבנה מחדש — הגלילה שבתוכו חוזרת למקומה, ולא לראש הכרטיס.
function cardsRefresh() {
  var box = $('#cards-list');
  if (!box) { render(); return; }
  var win = box.querySelector('.card-win'), scr = win ? scrollKeep(win) : [];
  box.innerHTML = cardRowsHTML();
  scrollPut(scr);
}

// ── גרירה ──
// כל גרירה עוברת במנגנון שבליבה — הרשימות בהגדרות והפתקים; המחיל לכל סוג רשום ב-dragDef.
document.addEventListener('pointerdown', function (e) { dragDown(e); });
document.addEventListener('pointermove', function (e) { dragMove(e); });
document.addEventListener('pointerup', function (e) { dragUp(e); });
document.addEventListener('pointercancel', function (e) { dragCancel(e); });

// ── פעולות ──
// אין onclick עם קוד בתוך מאפיין — המסכים נבנים כמחרוזות, וגרש בשם תורם שובר את הקוד והופך הזרקה לביצוע.
// saveRefresh אינה ממתינה לרשת — הכתיבה כבר במראה ובתור, והסנכרון מרנדר שוב ברקע.
function saveRefresh() {
  applyMirrorToState();
  render();
  pendRender();
}

function findIn(list, id) {
  for (var i = 0; i < list.length; i++) if (idEq(list[i].client_id, id)) return list[i];
  return null;
}

// מחיקה רכה אחרי אישור — ומחיקת אב מפילה איתה את הבנים (PC_CHILDREN).
function delAsk(msg, table, id, done) {
  return ask(MSG_DELETE_ACT, msg, MSG_DELETE_ACT, null, null, true).then(function (yes) {
    if (!yes) return;
    return softDelete(table, id).then(function () { if (done) done(); return afterSave(MSG_DELETED); }).catch(errToast);
  });
}

function saver(fn, msg) { return function (el) { return runSave(function () { return fn(el.dataset.id, el); }, msg); }; }

var DOM_ACTIONS = {
  'sw-apply':            function (el) { swApply(el); },
  'sw-dismiss':          function () { swHideUpdate(); },
  // התראות התשתית מנותבות במפה — הכפתור נבנה ב-JS, ומאזין ישיר עליו היה מחוץ למנגנון.
  'alert-close':         function (el) { alertClose(el); },
  'tab': function (el) { go(el.dataset.tab); },
  // השורה בטבלת «היום לפי שגריר» — מסננת את הרשימה לשגריר שלה, ולחיצה נוספת מבטלת
  'sht-amb-f': function (el) { state.sht.amb_f = state.sht.amb_f === el.dataset.v ? '' : el.dataset.v; state.sht.lim = 0; render(); },
  'more': function () {
    openModal('', '<div class="more-tiles">' + moreTabs().map(function (t) {
      return '<button data-act="tab" data-tab="' + t.id + '" class="' + (state.screen === t.id ? 'on' : '') + '">' +
        '<span class="ic">' + icon(t.ic) + '</span><span>' + esc(t.label) + '</span></button>';
    }).join('') + '</div>', '', '<span class="more-hd" role="img" aria-label="' + TTL_MORE + '">' + icon('more') + '</span>');
  },
  'modal-close': function () { modalDismiss(); },
  'ask-yes': function () { closeAsk(true); },
  'ask-no': function () { closeAsk(false); },

  // ── לוח הבקרה ──
  // הדשבורד מתחיל בחודש הראשון של האפליקציה — אין חודש לפניו.
  'month': function (el) { var k = shiftMonth(state.month, +el.dataset.d); if (k < APP_FIRST_MONTH) return; state.month = k; state.dashPayAll = false; render(); cheerMonth(); },
  'dash-pay-all': function () { state.dashPayAll = !state.dashPayAll; render(); },
  'dash-who': function (el) { go('tasks'); state.tasks_ui.who = el.dataset.who; render(); },
  'card-go': function (el) { go('cards'); state.cards.open = el.dataset.id; render(); },

  // ── כרטיסים ──
  'cards-sort': function (el) { state.cards.sort = el.dataset.v; render(); },
  'card-toggle': function (el) {
    state.cards.open = state.cards.open === el.dataset.id ? null : el.dataset.id;
    state.cards.plOpen = null; state.cards.tlOpen = false;
    cardsRefresh();
  },
  'pledge-toggle': function (el) {
    state.cards.plOpen = state.cards.plOpen === el.dataset.id ? null : el.dataset.id;
    cardsRefresh();
  },
  'card-close': function () { state.cards.open = null; cardsRefresh(); },
  'card-share': function (el) { cardShare(el.dataset.id); },
  'card-tl': function () { state.cards.tlOpen = !state.cards.tlOpen; cardsRefresh(); },
  // העיגול שבפס — פותח וסוגר את פרטי הכרטיס (שגריר, תפקיד, טלפון, שייכויות, הערות)
  'card-who': function (el) {
    var band = el.closest('.cp-band'), more = band && band.querySelector('.cp-more');
    if (!more) return;
    more.hidden = !more.hidden;
    el.setAttribute('aria-expanded', String(!more.hidden));
  },
  'card-star': function (el) {
    var d = donorById(el.dataset.id);
    if (!d) return;
    return update('g_donors', d.client_id, { starred: !d.starred }).then(function () { cardsRefresh(); }).catch(errToast);
  },
  'donor-new': function () { formDonor(null); },
  'donor-edit': function (el) { formDonor(donorById(el.dataset.id)); },
  'donor-save': saver(saveDonor, MSG_SAVED_OK),
  'dx-add': function () { datesAdd(); },
  'dx-toggle': function (el) { datesToggle(el); },
  'card-call': function (el) { cardDial(el.dataset.id, 'tel'); },
  'card-wa': function (el) { cardDial(el.dataset.id, 'wa'); },
  'dx-del': function (el) { datesDel(el.dataset.i); },
  'dx-edit': function (el) { datesEdit(el.dataset.i); },
  'dx-off': function (el) { datesOff(el.dataset.i, el.dataset.id); },
  'dx-also-rm': function (el) { datesAlsoRm(el.dataset.id); },
  'donor-del': function (el) {
    return delAsk(MSG_DEL_DONOR, 'g_donors', el.dataset.id, function () { state.cards.open = null; });
  },
  'pledge-new': function (el) { formPledge(null, el.dataset.donor); },
  'pledge-edit': function (el) { formPledge(pledgeById(el.dataset.id)); },
  'pledge-save': function (el) {
    return runSave(function () { return savePledge(el.dataset.id, el.dataset.donor); }, 'ההתחייבות נשמרה');
  },
  'pledge-del': function (el) { return delAsk(MSG_DEL_PLEDGE, 'g_pledges', el.dataset.id); },
  'pay-new': function (el) { formPay(null, el.dataset.pledge, el.dataset.donor); },
  'method-pick': function (el) { if (/^(sht|sc)-/.test(el.dataset.target)) return shtMethodPick(el); methodPick(el); },
  'pay-edit': function (el) { var t = findIn(state.txns, el.dataset.id); if (t) formPay(t); },
  'pay-save': function (el) {
    return runSave(function () { return savePay(el.dataset.id, el.dataset.pledge); }, 'התשלום נשמר');
  },
  'pay-del': function (el) { return delAsk(MSG_DEL_PAY, 'g_txns', el.dataset.id); },

  // ── תכנית ──
  'plan-share': function (el) { planShare(el.dataset.amb); },
  'tasks-share': function () { tasksShare(); },
  'plan-grp': function (el) { var a = el.dataset.amb; state.planOpen[a] = !state.planOpen[a]; render(); },
  // גם התכנית אינה חוזרת לפני החודש הראשון של האפליקציה.
  'plan-month': function (el) { var k = shiftMonth(state.planMonth, +el.dataset.d); if (k < APP_FIRST_MONTH) return; state.planMonth = k; render(); },
  'plan-new': function () { formPlan(null); },
  'plan-edit': function (el) { var r = findIn(state.plan, el.dataset.id); if (r) formPlan(r); },
  'plan-save': saver(savePlan, MSG_SAVED_OK),
  'plan-del': function (el) { return delAsk(MSG_DEL_PLAN, 'g_plan_items', el.dataset.id); },
  // ידני בלבד — השורה יורדת לתחתית ואינה נספרת בצפי ובבפועל.
  'plan-irr': function (el) {
    var r = findIn(state.plan, el.dataset.id);
    if (!r) return;
    return update('g_plan_items', r.client_id, { irrelevant: !r.irrelevant }).then(function () { render(); }).catch(errToast);
  },

  // ── משימות ──
  'task-who': function (el) { state.tasks_ui.who = el.dataset.who; render(); },
  // «הושלמו» · «לא רלוונטיות» — לחיצה פורשת, ונוספת סוגרת
  'task-extra': function (el) {
    state.tasks_ui.extra = state.tasks_ui.extra === el.dataset.stage ? '' : el.dataset.stage;
    render();
  },
  'task-starred': function () { tasksStarred(); },
  'task-new': function () { formTask(null); },
  'task-open': function (el) { var t = findIn(state.tasks, el.dataset.id); if (t) formTask(t); },
  // העיגול שבשורת המשימה — שואל: בעבודה ⟵ הושלמה, ומהושלמה או מלא רלוונטית — חזרה לעבודה
  'task-step': function (el) { return taskStep(el.dataset.id).then(function (ch) { if (ch) render(); }).catch(errToast); },
  'task-star': function (el) {
    var t = findIn(state.tasks, el.dataset.id);
    if (!t) return;
    return update('g_tasks', t.client_id, { starred: !t.starred }).then(function () { render(); }).catch(errToast);
  },
  // תת-משימה — העיגול בשורה מסמן «הושלם» בלי לפתוח; בעורך — הוספה, הסרה וסימון שנשמרים עם המשימה
  'task-sub': function (el) { var p = taskSubToggle(el); return p && p.then(function () { render(); }).catch(errToast); },
  'sub-add': function () { subAdd(); },
  // בורר התאריך, השעה והחזרה שבטופס המשימה
  'dtp-open': function () { dtToggle(); },
  'dtp-day': function (el) { dtDay(el); },
  'dtp-mon': function (el) { dtMon(el); },
  'dtp-dow': function (el) { dtDow(el); },
  'dtp-clear': function () { dtClear(); },
  'dtp-done': function () { dtDone(); },
  'sub-rm': function (el) { subRm(el); },
  'sub-ed-dot': function (el) { subEdDot(el); },
  'task-save': saver(saveTask, MSG_TASK_SAVED),
  'task-del': function (el) { return delAsk(MSG_DEL_TASK, 'g_tasks', el.dataset.id); },

  // ── רשומות · הלוואות · תקציב ──
  'note-new': function () { formNote(null); },
  'note-edit': function (el) { var n = findIn(state.notes, el.dataset.id); if (n) formNote(n); },
  'note-close': function () { return runSave(function () { return closeNoteFull(true); }, MSG_SAVED_OK); },
  'note-del': function (el) { return delAsk(MSG_DEL_NOTE, 'g_notes', el.dataset.id, function () { closeNoteFull(false); }); },
  'loan-new': function () { state.loansOpen = 'new'; render(); },
  'loan-close': function () { state.loansOpen = null; render(); },
  'loan-save': function (el) {
    return runSave(function () { return saveLoan(el.dataset.id); }, MSG_SAVED_OK);
  },
  'loan-del': function (el) {
    return delAsk(MSG_DEL_LOAN, 'g_loans', el.dataset.id, function () { if (state.loansOpen === el.dataset.id) state.loansOpen = null; });
  },
  'loan-kind': loanKindPick,
  'loan-via': loanViaPick,
  'plan-dlg': planDlg,
  'plan-mode': planMode,
  'plan-go': planGo,
  'ck-mode': ckMode,
  'fin-mode': finMode,
  'set-count': setCount,
  'fee-when': feeWhenPick,
  'broker-open': brokerOpen,
  'broker-rm': brokerRm,
  'broker-save': function () { return runSave(brokerSave, MSG_SAVED_OK); },
  'fee-step-add': feeStepAdd,
  'fee-step-rm': feeStepRm,
  'ln-win': function (el) { state.lnWin = el.dataset.k; render(); },
  'ln-win-close': function () { state.lnWin = ''; render(); },
  // מדד של סוג הלוואה בדשבורד — נפתח ונסגר בכפתור שלו
  'ix-toggle': function (el) { state.ixOpen[el.dataset.k] = !state.ixOpen[el.dataset.k]; render(); },
  // מחלון «תאריכי פירעון» — חלון ההלוואה נפתח מעליו
  'loan-open': function (el) { state.loansOpen = el.dataset.id; render(); },
  'loan-move-add': function (el) { return runSave(function () { return addLoanMove(el.dataset.id); }, MSG_SAVED_OK); },
  'loan-move-edit': function (el) { var m = findIn(state.loanMoves, el.dataset.id); if (m) formLoanMove(m); },
  'loan-move-save': saver(saveLoanMove, MSG_SAVED_OK),
  'loan-move-del': function (el) { return delLoanMove(el.dataset.id); },
  'event-new': function () { formEvent(null); },
  'event-edit': function (el) { var e = findIn(state.events, el.dataset.id); if (e) formEvent(e); },
  'event-save': saver(saveEvent, MSG_SAVED_OK),
  'event-del': function (el) {
    return delAsk(MSG_DEL_EVENT, 'g_events', el.dataset.id, function () { if (state.budgetOpen === el.dataset.id) state.budgetOpen = null; });
  },
  'event-toggle': function (el) { state.budgetOpen = state.budgetOpen === el.dataset.id ? null : el.dataset.id; render(); },
  'budget-new': function (el) { formBudget(null, el.dataset.event); },
  'budget-edit': function (el) { var b = findIn(state.budget, el.dataset.id); if (b) formBudget(b); },
  'budget-save': function (el) { return runSave(function () { return saveBudget(el.dataset.id, el.dataset.event); }, MSG_SAVED_OK); },
  'budget-del': function (el) { return delAsk(MSG_DEL_BUDGET, 'g_budget_items', el.dataset.id); },

  // ── שטרות ──
  'sht-give-toggle': function () { state.sht.giveOpen = !state.sht.giveOpen; var g = $('#sht-give'); if (g) g.innerHTML = shtGiveHTML(); },
  'sht-filter': function (el) { state.sht.f = el.dataset.v; state.sht.lim = 0; render(); },
  'sht-more': function () { state.sht.lim = (state.sht.lim || SHT_PAGE) + SHT_PAGE * 4; shtListRefresh(); },
  'sht-open': function (el) { return shtOpen(el.dataset.id); },
  'sht-step': function (el) { return shtStep(+el.dataset.d); },
  'sht-close': function () { shtClose(); render(); },
  'sht-st': function (el) { shtStatusPick(el); },
  'sht-call-save': function () { return runSave(shtCallSave, MSG_CALL_SAVED); },
  'sht-call-edit': function (el) { var c = callById(el.dataset.id); if (c) formCall(c); },
  'sht-call-update': saver(saveCall, MSG_CALL_SAVED),
  'sht-call-del': function (el) {
    return delAsk(MSG_DEL_SHT_CALL, 'g_shtar_calls', el.dataset.id, function () { if (state.sht.call === el.dataset.id) state.sht.call = null; });
  },
  'sht-next': function (el) { var c = callById(el.dataset.id); if (c) formNext(c); },
  'sht-next-to': function (el) { shtNextTo(el); },
  'sht-next-save': saver(saveNext, MSG_SHT_MOVED),
  'sht-new': function () { formShtar(null); },
  'sht-edit': function (el) { var p = personById(el.dataset.id); if (p) formShtar(p); },
  'sht-save': saver(saveShtar, MSG_SAVED_OK),
  'sht-del': function (el) { return delAsk(MSG_DEL_SHT, 'g_shtar_people', el.dataset.id, function () { shtClose(); }); },

  // בהגדרות, ליד כל שגריר — הקישור האישי שלו לדף השטרות.
  'sht-link': function (el) { return shtLinkCopy(el.dataset.id); },
  'amb-mgr': function (el) { return ambMgrToggle(el.dataset.v); },

  // ── הגדרות: הרשימות ──
  // הזריעה קודמת לכל עריכה — רשימה שמוצגת מנקודת הפתיחה אינה נושאת שורות, ופריט אחד שנוסף היה מוחק את השאר.
  'look-add': function (el) {
    var l = listDef(el.dataset.k);
    if (!l) { uiNoDialog('look-add', el.dataset.k); return; }
    lookupSeed(l.kind, l.dflt);
    lookupForm(l.kind, null);
  },
  'look-edit': function (el) {
    var l = listDef(el.dataset.k);
    if (l) lookupSeed(l.kind, l.dflt);
    var r = lookupById(el.dataset.id);
    if (!r) { uiNoDialog('look-edit', el.dataset.id); return; }
    lookupForm(r.kind, r);
  },
  'look-save': function (el) {
    var inp = $('#l-label');
    if (!inp) { uiNoDialog('look-save', 'l-label'); return; }
    var txt = inp.value.trim(), id = el.dataset.id, kind = el.dataset.k;
    if (!txt) { toast(MSG_NEED_VALUE, null, 'warn'); return; }
    // השורה שנערכת מוחרגת מהבדיקה — אחרת היא מתנגשת בעצמה.
    var others = lookupRows(kind).filter(function (x) { return !idEq(x.client_id, id); })
      .map(function (x) { return x.label; });
    if (uniqHas(others, txt)) { toast(MSG_VALUE_EXISTS, null, 'warn'); return; }
    return runSave(function () {
      var r = id ? lookupById(id) : null;
      var row = r ? Object.assign({}, r, { label: txt, updated_at: Date.now() })
                  : { client_id: newClientId(), kind: kind, label: txt,
                      sort: lookupRows(kind).length + 1, deleted: false, deleted_at: null };
      lookupPut(row);
      return row;
    }, MSG_SAVED_OK);
  },
  'look-del': function (el) {
    var r = lookupById(el.dataset.id);
    if (!r) { uiNoDialog('look-del', el.dataset.id); return; }
    if (r.kind === LK_BROKER && state.loans.some(function (l) { return l.broker_client_id === r.client_id; })) { toast(MSG_BROKER_USED, null, 'warn'); return; }
    return ask(MSG_REMOVE_ACT, MSG_DEL_LOOKUP, MSG_REMOVE_ACT, null, null, true).then(function (yes) {
      if (!yes) return;
      // המחיקה סימון וחותמת על אותה שורה — tombKill חותם את deleted_at ברגע ה-updated_at שלה.
      lookupPut(tombKill(Object.assign({}, r)));
      return afterSave(MSG_REMOVED);
    });
  },

  // ── הגדרות: יעד ──
  'target-bonus': function () { formTargetBonus(); },
  'target-bonus-save': function () { return runSave(saveTargetBonus, MSG_GOAL_BONUS_SAVED); },
  'target-default': function () { formTargetDefault(); },
  'target-default-save': function () { return runSave(saveTargetDefault, MSG_GOAL_DEFAULT_SAVED); },
  'reload':            function () { location.reload(); },
  'combo-pick':        function (el) { return comboPick(el); },
  'combo-make':        function (el) { return comboMake(el); },
  'combo-more':        function (el) { return comboMore(el); },
  'donor-new-cancel':  function (el) { donorNewCancel(el.dataset.id); },
  'donor-new-save':    function (el) { return donorNewSave(el.dataset.id); },
};

// ── מאזינים גלובליים ──
Object.assign(DOM_ACTIONS, GAUTH_ACTIONS, DATEPAIR_ACTIONS);
actWire(DOM_ACTIONS);

// החיפוש מרנדר רק את הרשימה — רינדור מלא בונה מחדש את השדה ומאבד את הפוקוס אחרי כל תו.
document.addEventListener('input', function (e) {
  if (comboInput(e)) return;
  var el = e.target;
  if (!el.dataset) return;
  if (el.dataset.inp === 'cards-q') { state.cards.q = el.value; cardsRefresh(); }
  if (el.dataset.inp === 'loans-q') { state.loansQ = el.value; loansRefresh(); }
  if (el.dataset.inp === 'tasks-q') { state.tasks_ui.q = el.value; tasksRefresh(); }
  if (el.dataset.inp === 'dtp-time') dtInput(el);
  if (el.dataset.inp === 'sht-q') { state.sht.q = el.value; state.sht.lim = 0; shtListRefresh(); }
  if (el.dataset.inp === 'pay-so') soSync();
  if (el.dataset.inp === 'ck-sync') { ckSync(); intSync('p'); planSync(); feeSync(); }
  if (el.dataset.inp === 'plan-sync') planSync();
  if (el.dataset.inp === 'fee') feeSync();
  if (el.dataset.inp === 'broker') brokerSync();
  if (el.dataset.inp === 'int-p') intSync('p');
  if (el.dataset.inp === 'int-t') intSync('t');
  if (el.dataset.inp === 'p-so' || el.id === 'p-amount') pSoSync();
});

// Enter בשורת תת-משימה פותח את הבאה — ואינו שומר את הטופס
document.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('sub-in')) { e.preventDefault(); e.stopPropagation(); subAdd(); }
}, true);
document.addEventListener('note-close', function () { DOM_ACTIONS['note-close'](); });
document.addEventListener('change', function (e) {
  var el = e.target;
  if (!el.dataset) return;
  if (el.dataset.inp === 'dtp-rep' || el.dataset.inp === 'dtp-c') { dtInput(el); return; }
  if (el.dataset.inp === 'card-note') { var pn = cardNoteSave(el); if (pn) pn.then(function () { render(); }).catch(errToast); return; }
  if (el.dataset.chg === 'cards-aff') { state.cards.aff = el.value; cardsRefresh(); return; }
  if (el.dataset.chg === 'loans-status') { state.loansStatus = el.value; loansRefresh(); return; }
  if (el.dataset.chg === 'loans-sort') { state.loansSort = el.value; loansRefresh(); return; }
  if (el.dataset.chg === 'broker') { brokerSync(); return; }
  if (el.dataset.chg === 'broker-add') { brokerAdd(el); return; }
  if (el.dataset.chg === 'fee') { feeSync(); return; }
  if (el.dataset.chg === 'fin-on') { finOn(el); return; }
  if (el.dataset.chg === 'plan-on') { planOn(el); return; }
  if (el.dataset.chg === 'sc-status') { callStatusPick(el.value); return; }
  if (el.dataset.chg === 'sht-res') { state.sht.f = el.value || 'queue'; state.sht.lim = 0; render(); return; }
  if (el.dataset.chg === 'sht-amb-f') { state.sht.amb_f = el.value; state.sht.lim = 0; render(); return; }
  if (el.dataset.chg === 'cards-pf') { state.cards.pf = el.value; cardsRefresh(); return; }
  if (el.dataset.chg === 'p-now') { var nb = $('#p-now-box'); if (nb) nb.hidden = !el.checked; return; }
  if (el.dataset.chg === 'note-color') { noteColorPick(el.value); return; }
  // תאריך שנבחר מעביר את החודש אחריו — שני שדות שסותרים זה את זה היו נשמרים בשקט.
  if (el.dataset.chg === 'so-uneq') { soUneqToggle(el.dataset.px); return; }
  if (el.dataset.chg === 'so-free') { soFreeToggle(el.dataset.px); return; }
  if (el.dataset.chg === 'ck-sync' || el.dataset.chg === 'ck-uneq') { ckSync(); return; }
  if (el.dataset.chg === 'when-date') {
    var mInp = document.getElementById(el.dataset.m);
    if (mInp && el.value) mInp.value = monthKeyOf(el.value);
    return;
  }
  // שייכות — בטופס הכרטיס; נשמרת עם השמירה.
  if (el.dataset.chg === 'aff-pick') { var ch = el.closest('.chip'); if (ch) ch.classList.toggle('on', el.checked); return; }
  if (el.dataset.chg === 'pay-pledge') { payPledgePick(el); return; }
});

// focusin ולא focus — focus אינו עולה בעץ, ומאזין על השדה עצמו מת עם חלון הדו-שיח שנבנה מחדש.
document.addEventListener('focusin', comboFocus);

// ── עלייה ──
// אין להזיז את mirrorLoad אחרי הסנכרון הראשון — המסך עולה מהדיסק לפני שנוגעים ברשת.
function boot() {
  viewBare(VIEW_LOADING);
  // קריאה מהעותק המקומי לפני כל נגיעה ברשת — זה ההבדל בין עבודה אופליין לספינר.
  applyMirrorToState();
  pendRender();

  if (mirrorHasData()) {
    render();
    syncNow();
    return Promise.resolve();
  }

  // אין עותק מקומי כלל — כאן רשת היא חובה.
  return syncNow().then(function (okPull) {
    if (okPull || mirrorHasData()) { render(); return; }
    viewBare('<div class="load-err"><div class="load-err-card">' +
      '<h1>שגיאת טעינה</h1><div class="sub">אין עדיין עותק מקומי של הנתונים, ולא הצלחנו לטעון מהשרת. ' +
      'התחברו לרשת פעם אחת — מכאן והלאה האפליקציה תעבוד גם בלעדיה.</div>' +
      '<button class="reload-btn btn block" data-act="reload">רענון</button>' +
      '</div></div>');
  });
}

// המילוי שעוד לא התחיל — ממתינים לו עד שלוש שניות (פעימות של עשירית)
var CALM_TRIES = 30;
function start() {
  shell.render = renderSoft;
  // הסנכרון — אחרי שהמילוי שבדשבורד נגמר: המסך רץ מיד מהעותק שבמכשיר, ומה שהתחדש בענן מתווסף אליו בסוף
  shell.calm = function (n) {
    n = +n || 0;
    var left = state.screen !== 'dash' || document.hidden ? 0 : motionLeft() || (motionHeld() && n < CALM_TRIES ? 100 : 0);
    return left > 0 ? new Promise(function (r) { setTimeout(r, left); }).then(function () { return shell.calm(n + 1); }) : Promise.resolve();
  };
  state.month = state.planMonth = monthKeyOf(dayToday());
  // בלי ספריית החיבור — מסך השגיאה של שומר העלייה (core/boot.js), אחד בכל האפליקציות.
  if (!window.supabase || !window.supabase.createClient) return;
  // הלקוח — עם הסשן של האפליקציה (core/gauth.js)
  S.sb = sbWatch(window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, gauthClientOpts()));
  return true;
}
// התראה שנלחצה — לאן היא מובילה (go, מהשרת): card:<כרטיס> — הכרטיס פתוח · loan:<הלוואה> — ההלוואה פתוחה ·
// tasks — המשימות · dates — הכרטיסים לפי התאריכים; כשהאפליקציה פתוחה — מה-service worker או מהמעטפת (window.shellGo)
function appGo(g) {
  var m = /^(card|loan):(.+)$/.exec(String(g || ''));
  if (m && m[1] === 'card' && donorById(m[2])) { go('cards'); state.cards.open = m[2]; render(); return; }
  if (m && m[1] === 'loan' && findIn(state.loans, m[2])) { go('loans'); state.loansOpen = m[2]; render(); return; }
  if (g === 'tasks') { go('tasks'); return; }
  if (g === 'dates') { go('cards'); state.cards.sort = 'date'; render(); }
}
window.shellGo = appGo;

function startData() {
  // הליבה עולה לפני המסך — הסימונים, הגיבוי והמראה, והמסך עולה מהדיסק לפני שנוגעים ברשת.
  bootRun();
  // התראה שנלחצה ופתחה את האפליקציה — אחרי הציור הראשון, למקום שההתראה מובילה אליו
  Promise.resolve(boot()).then(function () { var g = goTake(); if (g) appGo(g); });
}

// האחסון נפתח לפני כל קריאה ממנו — אחרי שה-CFG הוגדרו, כי המרשם קורא אותם.
await lsOpen();
if (start()) {
  window.bootOk();
  // הכניסה — מסך הכניסה מעל הכל, עד שנכנס משתמש מהרשימה; והנתונים רק אחריה
  await gauthGate();
  startData();
} else window.bootOk();
