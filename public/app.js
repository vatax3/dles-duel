import { PRESETS, DEFAULT_GAMES, RANK_POINTS, resolveGame, parseShare, dayResult as computeDay } from './games.js';
import { ITEMS, SLOTS, CARDS, CHESTS, RARITIES, REWARDS, DAILY, itemById, applyCards, seasonStandings, rewardFor, itemPrice,
  periodRange, periodKey, addDays, monthName } from './economy.js';
import { avatarEl, avatarImage, avatarSVG } from './avatar.js';
import { isXmasSeason, xmasEnabled, xmasOn, applyXmas, xmasBurst, decorateShare } from './xmas.js';

// ================= Utils =================
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const parseIso = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const shiftDate = (iso, n) => { const d = parseIso(iso); d.setDate(d.getDate() + n); return isoDate(d); };
const fmtDate = iso => parseIso(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtShort = iso => parseIso(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const fmtLong = iso => parseIso(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const mondayOf = iso => { const d = parseIso(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDate(d); };
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
};
const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } } };
let toastT;
function toast(msg, err = false) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', err); t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 4000); }

class Locked extends Error { }
async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...opts, headers: { ...(opts.body && typeof opts.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(meId ? { 'X-Player': meId } : {}), ...(opts.headers || {}) } });
  let data = null; try { data = await res.json(); } catch { }
  if (res.status === 401 && data?.locked) { showGate('code'); throw new Locked('Code requis'); }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Erreur ${res.status}`), { status: res.status, data });
  return data;
}

// ================= État =================
let players = [], meId = store.get('dd_me'), accessCode = false, notifyOn = false;
let scores = [], gameConfig = null, GAMES = [];
let eco = { coins: {}, inventory: {}, chests: {}, plays: [], pending: {}, awards: [], shop: [], start: '', tomorrow: '' };
let selDate = today(), forId = null, period = '30', statGame = null;

const PALETTE = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];
const playerById = id => players.find(p => p.id === id);
const nameOf = id => playerById(id)?.name || id;
const emojiOf = id => playerById(id)?.emoji || '';
const label = id => (emojiOf(id) ? `${emojiOf(id)} ` : '') + nameOf(id);
const activePlayers = () => players.filter(p => !p.archived);
const colorIdx = id => { const p = playerById(id); if (!p) return -1; return p.color ?? (p.slot < 8 ? p.slot : -1); };
const color = id => { const i = colorIdx(id); return i >= 0 ? `var(--c${i + 1})` : 'var(--cx)'; };
const colorHex = id => { const i = colorIdx(id); return i >= 0 ? PALETTE[i] : '#6b7280'; };
const dot = id => el('span', { class: 'dot', style: `background:${color(id)}` });
const setGames = () => { GAMES = (gameConfig || DEFAULT_GAMES).map(resolveGame).filter(Boolean); };
const activeGames = () => GAMES.filter(g => g.active);
const docOf = (date, p) => scores.find(s => s.date === date && s.player === p);
const allDates = () => [...new Set(scores.map(s => s.date))].sort();
const cache = new Map();
// Résultat brut d'une journée (points de place uniquement)
function rawDay(date) {
  const k = 'raw:' + date; if (cache.has(k)) return cache.get(k);
  const docs = {}; for (const s of scores) if (s.date === date) docs[s.player] = s;
  const ids = players.map(p => p.id).filter(id => docs[id]);
  const r = computeDay(GAMES, ids, docs); r.ids = ids; cache.set(k, r); return r;
}
const playsOn = date => eco.plays.filter(x => x.date === date);
// Résultat avec les cartes : points = total (place + cartes), raw = points de place, dayWinner selon le total
function dayResult(date) {
  if (cache.has(date)) return cache.get(date);
  const r0 = rawDay(date), c = applyCards(r0, playsOn(date));
  const r = { ...r0, raw: r0.points, points: c.total, bonus: c.bonus, cards: c.details, dayWinner: r0.compared ? c.winner : r0.dayWinner };
  cache.set(date, r); return r;
}
const avatarOf = id => playerById(id)?.avatar || null;
const av = (id, size = 32, cls = '') => avatarEl(avatarOf(id), colorHex(id), size, cls);
const titleOf = id => itemById(avatarOf(id)?.title)?.name || '';
const isWin = (w, p) => Array.isArray(w) && w.includes(p);
// joueurs « habituels » : non archivés et ayant joué ces 14 derniers jours
const regulars = () => { const from = shiftDate(today(), -14); const s = new Set(scores.filter(x => x.date >= from).map(x => x.player)); return activePlayers().filter(p => s.has(p.id)).map(p => p.id); };

// ================= Entrée : code puis « qui es-tu ? » =================
function showGate(step) {
  $('#appView').classList.add('hidden'); $('#gateView').classList.remove('hidden');
  $('#codeStep').classList.toggle('hidden', step !== 'code');
  $('#whoStep').classList.toggle('hidden', step !== 'who');
  $('#gateStatus').textContent = '';
  if (step === 'code') $('#code').focus();
  if (step === 'who') {
    const box = $('#who'); box.innerHTML = '';
    for (const p of activePlayers()) box.append(el('button', { class: 'chip', onclick: () => chooseMe(p.id) }, dot(p.id), label(p.id)));
    if (!activePlayers().length) box.append(el('div', { class: 'hint' }, 'Aucun joueur pour l\'instant : ajoute-toi ci-dessous.'));
  }
}
function gateError(msg) { const s = $('#gateStatus'); s.textContent = msg; s.classList.add('err'); }
async function unlock() {
  try { await api('/api/unlock', { method: 'POST', body: JSON.stringify({ code: $('#code').value }) }); $('#code').value = ''; await boot(); }
  catch (e) { if (!(e instanceof Locked)) gateError(e.message); }
}
$('#codeBtn').addEventListener('click', unlock);
$('#code').addEventListener('keydown', e => { if (e.key === 'Enter') unlock(); });
async function chooseMe(id) { meId = id; store.set('dd_me', id); forId = id; await enterApp(); }
async function addSelf() {
  const name = $('#newName').value.trim(); if (!name) return gateError('Donne ton prénom.');
  try { const r = await api('/api/players', { method: 'POST', body: JSON.stringify({ name }) }); $('#newName').value = ''; await loadState(); await chooseMe(r.player.id); }
  catch (e) { if (!(e instanceof Locked)) gateError(e.message); }
}
$('#newBtn').addEventListener('click', addSelf);
$('#newName').addEventListener('keydown', e => { if (e.key === 'Enter') addSelf(); });
$('#switchMe').addEventListener('click', () => { store.set('dd_me', null); meId = null; showGate('who'); });
$('#lockBtn').addEventListener('click', async () => { try { await api('/api/lock', { method: 'POST' }); } catch { } es?.close(); showGate('code'); });

// ================= Chargement & temps réel =================
let es = null;
async function loadState() {
  const s = await api('/api/state');
  players = s.players; gameConfig = s.games; scores = s.scores; accessCode = s.accessCode; notifyOn = s.notify; if (s.eco) eco = s.eco;
  setGames();
}
function connectEvents() {
  es?.close();
  es = new EventSource('/api/events');
  let t;
  es.onopen = () => { $('#live').classList.add('on'); $('#liveTxt').textContent = 'en direct'; };
  es.onerror = () => { $('#live').classList.remove('on'); $('#liveTxt').textContent = 'reconnexion…'; };
  es.onmessage = e => { if (e.data === 'chat') return loadChat(); clearTimeout(t); t = setTimeout(refresh, 200); };
}
const editing = () => document.activeElement && $('#entry').contains(document.activeElement);
async function refresh() {
  try {
    await loadState();
    if (meId && !playerById(meId)) { store.set('dd_me', null); meId = null; return showGate('who'); }
    if (!playerById(forId) || playerById(forId).archived) forId = meId;
    buildForPicker();
    if (!editing() && !pending) buildForm(); // ne jamais reconstruire sous les doigts de quelqu'un qui tape
    renderAll();
  } catch (e) { if (!(e instanceof Locked)) showBanner('Connexion au serveur perdue, nouvel essai…'); }
}
async function boot() {
  try { await loadState(); }
  catch (e) { if (!(e instanceof Locked)) { showGate(null); gateError('Serveur injoignable.'); } return; }
  if (!meId || !playerById(meId) || playerById(meId).archived) return showGate('who');
  await enterApp();
}
async function enterApp() {
  $('#gateView').classList.add('hidden'); $('#appView').classList.remove('hidden');
  forId = meId;
  $('#lockBtn').classList.toggle('hidden', !accessCode);
  $('#apiUrl').textContent = location.origin + '/api/text';
  api(`/api/token/${meId}`).then(d => { $('#apiToken').textContent = 'Bearer ' + d.token; }).catch(() => { });
  buildForPicker(); buildForm(); $('#date').value = selDate; route(); renderAll();
  connectEvents(); $('#chatFab').classList.remove('hidden'); loadChat();
  await handleShareTarget();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && meId && !$('#appView').classList.contains('hidden')) refresh(); });

// Partage Android (Web Share Target) : l'app s'ouvre sur /?text=…
async function handleShareTarget() {
  const u = new URL(location.href);
  const text = ['title', 'text', 'url'].map(k => u.searchParams.get(k)).filter(Boolean).join('\n');
  if (!text) return;
  history.replaceState(null, '', '/');
  try {
    const r = await api('/api/text', { method: 'POST', body: JSON.stringify({ text, player: meId }) });
    toast(r.message); await refresh();
  } catch (e) {
    toast(e.message + ' Colle-le à la main.', true);
    $('#paste').value = text; onPaste(text);
  }
}

// ================= Saisie : un joueur à la fois, enregistrement automatique =================
let inputs = {};
function buildForPicker() {
  const box = $('#forChips'); box.innerHTML = '';
  box.append(el('span', { class: 'hint', style: 'margin:0 4px 0 0' }, 'Pour :'));
  const ordered = [playerById(meId), ...activePlayers().filter(p => p.id !== meId)].filter(Boolean);
  for (const p of ordered) {
    const has = !!docOf(selDate, p.id);
    box.append(el('button', { class: 'chip' + (p.id === forId ? ' on' : ''), title: has ? 'Scores déjà saisis' : null, onclick: () => switchFor(p.id) },
      dot(p.id), label(p.id), p.id === meId ? ' (toi)' : '', has ? ' ✓' : ''));
  }
}
let entryOpen = false;
$('#reopenEntry').addEventListener('click', () => { entryOpen = true; buildForm(); $('#paste').focus(); });
async function switchFor(id) {
  if (id === forId) return;
  await flushSave();
  forId = id; entryOpen = false; buildForPicker(); buildForm(); $('#paste').value = ''; setStatus('');
}
function buildForm() {
  const box = $('#entry'); box.innerHTML = ''; inputs = {};
  const doc = docOf(selDate, forId) || {};
  // les jeux pas encore joués (par ce joueur, ce jour-là) d'abord
  const todo = activeGames().filter(g => doc[g.id] == null), done = activeGames().filter(g => doc[g.id] != null);
  const row = g => {
    const n = el('input', { type: 'number', min: g.min, max: g.max, inputmode: 'numeric', placeholder: '–', 'aria-label': g.name });
    const f = el('input', { type: 'checkbox' });
    n.addEventListener('input', () => { n.classList.remove('auto'); if (n.value) f.checked = false; scheduleSave(1200); });
    n.addEventListener('blur', () => { if (pending) scheduleSave(200); });
    f.addEventListener('change', () => { if (f.checked) n.value = ''; n.disabled = f.checked; scheduleSave(300); });
    inputs[g.id] = { num: n, fail: f };
    const desc = g.desc ? el('div', { class: 'gdesc hidden' }, g.desc) : null;
    return el('div', { class: 'erow' + (doc[g.id] != null ? ' done' : '') },
      el('div', { class: 'gname' }, `${g.ic} `, el('b', {}, g.name),
        g.desc ? el('button', { class: 'info', type: 'button', title: 'Description', 'aria-label': `Description de ${g.name}`, onclick: () => desc.classList.toggle('hidden') }, 'ⓘ') : null,
        g.url ? el('a', { class: 'play', href: g.url, target: '_blank', rel: 'noopener' }, 'Jouer ↗') : null,
        el('small', {}, g.sub), g.timer ? el('small', { class: 'timer' }, `⏱ ${g.timer}`) : null),
      el('div', { class: 'cell' }, n, g.canFail ? el('label', { title: 'Raté' }, f, el('span', {}, 'Raté')) : null),
      desc);
  };
  todo.forEach(g => box.append(row(g)));
  if (todo.length && done.length) box.append(el('div', { class: 'donehead' }, `Déjà joué (${done.length})`));
  done.forEach(g => box.append(row(g)));
  if (!activeGames().length) box.append(el('div', { class: 'empty' }, 'Aucun jeu actif — va dans Réglages.'));
  if (!todo.length && done.length) box.prepend(el('div', { class: 'donehead', style: 'color:var(--accent)' }, `Tous les jeux du jour sont faits 🎉`));
  setInputs(doc);
  // tout est saisi : on replie la saisie pour voir le duel tout de suite
  const collapsed = !todo.length && done.length > 0 && !entryOpen;
  $('#entryBox').classList.toggle('hidden', collapsed); $('#doneBar').classList.toggle('hidden', !collapsed);
  $('#doneWho').textContent = forId === meId ? 'Toi' : nameOf(forId);
}
function setInputs(vals) {
  for (const g of activeGames()) {
    const inp = inputs[g.id]; if (!inp) continue;
    const v = vals ? vals[g.id] : null;
    inp.num.classList.remove('auto');
    inp.fail.checked = v === 'X'; inp.num.disabled = v === 'X';
    inp.num.value = (v == null || v === 'X') ? '' : v;
  }
}
function readForm() {
  const out = {};
  for (const g of activeGames()) {
    const inp = inputs[g.id]; if (!inp) continue;
    if (g.canFail && inp.fail.checked) { out[g.id] = 'X'; continue; }
    if (inp.num.value === '') { out[g.id] = null; continue; }
    const n = Math.round(Number(inp.num.value));
    out[g.id] = isFinite(n) ? Math.max(g.min, Math.min(g.max, n)) : null;
  }
  return out;
}
function onPaste(text) {
  const found = parseShare(text, activeGames());
  for (const [id, v] of Object.entries(found)) {
    const inp = inputs[id]; if (!inp) continue;
    if (v === 'X') { inp.fail.checked = true; inp.num.value = ''; inp.num.disabled = true; }
    else { inp.fail.checked = false; inp.num.disabled = false; inp.num.value = v; inp.num.classList.add('auto'); }
  }
  const names = Object.keys(found).map(id => GAMES.find(g => g.id === id).name);
  if (names.length) { setStatus(`${nameOf(forId)} : ${names.join(', ')} détecté…`); scheduleSave(150, true); }
  else setStatus(text.trim() ? 'Rien reconnu, remplis à la main.' : '');
}
$('#paste').addEventListener('input', e => onPaste(e.target.value));
$('#pasteBtn').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) return toast('Le presse-papiers est vide.', true);
    $('#paste').value = text; onPaste(text);
  } catch { toast('Le navigateur refuse l\'accès au presse-papiers : colle à la main dans la zone.', true); $('#paste').focus(); }
});
function setStatus(msg, kind = '', id = '#status') { const s = $(id); s.textContent = msg; s.classList.toggle('err', kind === 'err'); s.classList.toggle('ok', kind === 'ok'); }

let pending = null, saveTimer = null, rebuildAfter = false;
function scheduleSave(delay, rebuild = false) {
  pending = { pid: forId, date: selDate, vals: readForm() };
  rebuildAfter = rebuildAfter || rebuild;
  clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, delay);
}
async function flushSave() {
  clearTimeout(saveTimer);
  const job = pending; if (!job) return;
  pending = null;
  const prev = docOf(job.date, job.pid) || {};
  const next = {}; for (const [k, v] of Object.entries(prev)) if (k !== 'date' && k !== 'player') next[k] = v;
  Object.assign(next, job.vals); // les jeux en pause gardent leur score
  const changed = Object.keys({ ...prev, ...next }).some(k => k !== 'date' && k !== 'player' && (prev[k] ?? null) !== (next[k] ?? null));
  if (!changed) { if (rebuildAfter) { rebuildAfter = false; $('#paste').value = ''; } return; }
  setStatus('Enregistrement…');
  try {
    await api(`/api/scores/${job.date}/${job.pid}`, { method: 'PUT', body: JSON.stringify({ values: next }) });
    const t = new Date();
    setStatus(`Enregistré ✓ ${nameOf(job.pid)} · ${pad(t.getHours())}:${pad(t.getMinutes())}`, 'ok');
    const rebuild = rebuildAfter; rebuildAfter = false;
    if (rebuild) $('#paste').value = '';
    await loadState(); buildForPicker();
    if (rebuild && !editing()) buildForm();
    renderAll();
  } catch (e) { if (!(e instanceof Locked)) { setStatus(`Échec de l'enregistrement : ${e.message}`, 'err'); pending = job; } }
}
addEventListener('pagehide', () => { if (pending) flushSave(); });

async function setDate(d) {
  await flushSave();
  selDate = d; entryOpen = false; $('#date').value = d; $('#paste').value = ''; setStatus('');
  buildForPicker(); buildForm(); renderDuel();
}
$('#date').addEventListener('change', e => e.target.value && setDate(e.target.value));
$('#prevDay').addEventListener('click', () => setDate(shiftDate(selDate, -1)));
$('#nextDay').addEventListener('click', () => setDate(shiftDate(selDate, 1)));
$('#todayBtn').addEventListener('click', () => setDate(today()));

// ================= Onglets =================
// Chaque onglet / sous-onglet a son adresse (#classement/stats, #profil/collection/bob…) : le bouton retour suit la navigation.
const TABS = {
  today: { slug: 'jour', subs: [] },
  ranking: { slug: 'classement', subs: [['season', 'Saison', 'saison'], ['stats', 'Stats', 'stats'], ['palmares', 'Palmarès', 'palmares'], ['history', 'Historique', 'historique']] },
  shop: { slug: 'boutique', subs: [] },
  profile: { slug: 'profil', subs: [['overview', 'Aperçu', 'apercu'], ['avatar', 'Avatar', 'avatar'], ['collection', 'Collection', 'collection']] },
  settings: { slug: 'reglages', subs: [['players', 'Joueurs', 'joueurs'], ['games', 'Jeux', 'jeux'], ['app', 'Appli', 'appli']] },
};
let curTab = 'today', curSub = null;
function go(tab, sub, arg) {
  const T = TABS[tab]; if (!T) return;
  if (T.subs.length && !T.subs.some(x => x[0] === sub)) sub = store.get('dd_sub_' + tab) || T.subs[0][0];
  const ss = T.subs.find(x => x[0] === sub);
  const h = '#' + T.slug + (ss ? '/' + ss[2] : '') + (arg ? '/' + encodeURIComponent(arg) : '');
  if (location.hash === h) route(); else location.hash = h;
}
const showTab = (name, sub) => go(name, sub);
function route() {
  const [slug, sslug, arg] = location.hash.replace(/^#/, '').split('/');
  let tab = Object.keys(TABS).find(k => TABS[k].slug === slug) || 'today';
  const subs = TABS[tab].subs;
  let sub = subs.find(x => x[2] === sslug)?.[0];
  if (subs.length && !sub) sub = subs.some(x => x[0] === store.get('dd_sub_' + tab)) ? store.get('dd_sub_' + tab) : subs[0][0];
  if (tab === 'profile') { profId = arg && playerById(decodeURIComponent(arg)) ? decodeURIComponent(arg) : meId; if (sub === 'avatar' && profId !== meId) sub = 'overview'; }
  if (sub) store.set('dd_sub_' + tab, sub);
  const changed = tab !== curTab || sub !== curSub;
  curTab = tab; curSub = sub;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
  for (const t of Object.keys(TABS)) $('#tab-' + t).classList.toggle('hidden', t !== tab);
  $('#tab-' + tab).querySelectorAll(':scope > [data-sub]').forEach(d => d.classList.toggle('hidden', d.dataset.sub !== sub));
  const nav = $('#subnav'); nav.innerHTML = ''; nav.classList.toggle('hidden', !subs.length);
  for (const [id, lbl] of subs) {
    if (tab === 'profile' && id === 'avatar' && profId !== meId) continue;
    nav.append(el('button', { class: id === sub ? 'on' : '', role: 'tab', 'aria-selected': id === sub ? 'true' : 'false',
      onclick: () => go(tab, id, tab === 'profile' && profId !== meId ? profId : undefined) }, lbl));
  }
  renderCurrent();
  if (changed) scrollTo(0, 0);
}
function renderCurrent() {
  if (curTab === 'ranking') {
    if (curSub === 'season') renderSeason();
    else if (curSub === 'stats') renderStats();
    else if (curSub === 'palmares') { renderPalmares(); renderAllWins(); renderBadges(); }
  }
  if (modalOpen) return;
  if (curTab === 'shop') renderShop();
  if (curTab === 'profile') renderProfile();
}
addEventListener('hashchange', () => { if (meId && !$('#appView').classList.contains('hidden')) route(); });
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
document.querySelectorAll('#period button').forEach(b => b.addEventListener('click', () => {
  period = b.dataset.p; document.querySelectorAll('#period button').forEach(x => x.classList.toggle('on', x === b)); renderStats();
}));
$('#gameSel').addEventListener('change', e => { statGame = e.target.value; renderStatGame(periodDates()); });

// ================= Rendu : jour =================
const fmtV = v => v == null || v === '' ? '–' : String(v);
function renderHead() {
  const box = $('#headScore'); box.innerHTML = '';
  if (!meId) return;
  const nChests = (eco.chests[meId] || []).length;
  box.append(el('button', { class: 'pill coinpill', title: 'Boutique et coffres', onclick: () => go('shop') },
    `🪙 ${fmtN(eco.coins[meId] || 0)}`, nChests ? el('span', { class: 'chestdot' }, `🎁${nChests}`) : null));
  box.append(el('button', { class: 'meav', title: `Ton profil (${nameOf(meId)})`, 'aria-label': 'Ton profil', onclick: () => go('profile', 'overview') }, av(meId, 34)));
}
// Journées gagnées depuis le début (avant : dans le header)
function renderAllWins() {
  const box = $('#allWins'); box.innerHTML = '';
  const c = {};
  for (const d of allDates()) { const w = dayResult(d).dayWinner; if (w && w !== 'tie') c[w] = (c[w] || 0) + 1; }
  const top = Object.entries(c).sort((a, b) => b[1] - a[1]);
  if (!top.length) { box.append(el('div', { class: 'empty' }, 'Pas encore de journée gagnée.')); return; }
  box.append(el('div', { class: 'chips' }, ...top.map(([p, n], i) => el('span', { class: 'pill hp big' + (i === 0 ? ' w' : '') }, av(p, 24), `${nameOf(p)} 🏆 ${n}`))));
}
function dayOrder(r) { return [...r.ids].sort((a, b) => r.points[b] - r.points[a] || r.wins[b] - r.wins[a]); }
function placeOf(r, order) { const pl = {}; order.forEach((p, i) => { pl[p] = i > 0 && r.points[p] === r.points[order[i - 1]] ? pl[order[i - 1]] : i + 1; }); return pl; }
function renderDuel() {
  const box = $('#duel'); box.innerHTML = '';
  $('#duelTitle').textContent = selDate === today() ? "Le duel d'aujourd'hui" : `Le duel — ${fmtDate(selDate)}`;
  const r = dayResult(selDate);
  const waiting = (selDate === today() ? regulars() : []).filter(p => !r.docs[p]);
  $('#shareImg').classList.toggle('hidden', !r.compared);
  if (!r.ids.length) { box.append(el('div', { class: 'empty' }, 'Aucun score ce jour-là.' + (waiting.length ? ` En attente de ${waiting.map(nameOf).join(', ')}.` : ''))); return; }
  const order = dayOrder(r), pl = placeOf(r, order);
  // podium (3 premiers) puis le reste
  if (r.compared) {
    const pod = el('div', { class: 'podium' });
    const step = (p, cls) => p ? el('div', { class: `step ${cls}`, style: `border-top:4px solid ${color(p)}` },
      el('div', { class: 'emo' }, av(p, cls === 's1' ? 64 : 52)),
      el('div', { class: 'nm' }, label(p)), el('div', { class: 'pts' }, r.points[p], bonusChip(r, p)), el('div', { class: 'pl' }, `${pl[p] === 1 ? '1er' : `${pl[p]}e`} · ${r.wins[p]} jeu${r.wins[p] > 1 ? 'x' : ''} gagné${r.wins[p] > 1 ? 's' : ''}`))
      : el('div', { class: 'step empty' });
    pod.append(step(order[1], 's2'), step(order[0], 's1'), step(order[2], 's3'));
    box.append(pod);
  }
  if (order.length > 3 || !r.compared) {
    const rank = el('div', { class: 'rank' });
    for (const p of (r.compared ? order.slice(3) : order)) {
      const played = GAMES.filter(g => r.docs[p]?.[g.id] != null).length;
      rank.append(el('div', { class: 'r' }, el('div', { class: 'pos' }, r.compared ? `${pl[p]}.` : '·'),
        el('div', { class: 'row', style: 'gap:8px;flex-wrap:nowrap' }, av(p, 30), el('div', {}, el('b', {}, label(p)), el('div', { class: 'sub' }, `${played} jeu${played > 1 ? 'x' : ''} joué${played > 1 ? 's' : ''}`))),
        el('div', { class: 'pts', title: 'Points du jour' }, r.compared ? r.points[p] : '–', r.compared ? bonusChip(r, p) : null)));
    }
    box.append(rank);
  }
  const msg = r.ids.length < 2 ? 'Il faut au moins deux joueurs pour comparer.' : r.dayWinner === 'tie' ? 'Égalité en tête.' : !r.compared ? 'Aucun jeu en commun.' : r.dayWinner ? `🏆 ${label(r.dayWinner)} mène la journée.` : null;
  box.append(el('div', { class: 'hint', style: 'margin:0 0 10px' }, [msg, waiting.length ? `En attente de ${waiting.map(nameOf).join(', ')}.` : null].filter(Boolean).join(' ')));
  box.append(...cardsOfDay(selDate, r));
  const t = el('table');
  t.append(el('tr', {}, el('th', {}, 'Jeu'), ...order.map(p => el('th', {}, label(p)))));
  // cartes → affichées dans la case qu'elles touchent (pas de ligne à part)
  const cardCell = {};
  const putCard = (g, p, d, delta) => ((cardCell[g] ||= {})[p] ||= []).push({ d, delta });
  const rankPts = (g, p) => r.ranks[g]?.[p] ? (RANK_POINTS[r.ranks[g][p] - 1] ?? 1) : 0;
  for (const d of r.cards || []) {
    if (d.game) {
      putCard(d.game, d.player, d, d.deltas?.[d.player] || 0);
      if (d.target) putCard(d.game, d.target, d, d.deltas?.[d.target] || 0);
    } else if (d.card === 'c_freeze' && d.target && d.deltas?.[d.target]) {
      // le gel porte sur le meilleur jeu de la cible
      const best = Object.keys(r.ranks).sort((a, b) => rankPts(b, d.target) - rankPts(a, d.target))[0];
      if (best) putCard(best, d.target, d, d.deltas[d.target]);
    }
  }
  const cardTip = ({ d, delta }) => {
    const c = CARDS[d.card] || { name: 'Carte' };
    return `${c.ic || '🃏'} ${c.name} de ${nameOf(d.player)}${d.target ? ` contre ${nameOf(d.target)}` : ''} : ${delta ? signed(delta) : (d.note || 'sans effet')}`;
  };
  for (const g of GAMES.filter(g => g.active || r.ids.some(p => r.docs[p]?.[g.id] != null))) {
    const w = r.perGame[g.id], rk = r.ranks[g.id];
    t.append(el('tr', {}, el('td', { title: [g.desc, g.timer && `⏱ ${g.timer}`].filter(Boolean).join('\n') || null }, g.url ? el('a', { class: 'glink', href: g.url, target: '_blank', rel: 'noopener' }, `${g.ic} ${g.name}`) : `${g.ic} ${g.name}`), ...order.map(p => {
      const v = r.docs[p]?.[g.id];
      const cc = cardCell[g.id]?.[p], extra = cc ? cc.reduce((s, x) => s + x.delta, 0) : 0;
      const base = rk && rk[p] ? (RANK_POINTS[rk[p] - 1] ?? 1) : null;
      const pts = base == null ? null : extra
        ? el('small', { class: 'rk' }, el('s', {}, `+${base}`), ' ', el('b', { class: 'cpts' + (base + extra < base ? ' neg' : '') }, signed(base + extra)))
        : el('small', { class: 'rk', title: `${rk[p]}e place` }, `+${base}`);
      const tag = cc ? el('span', { class: 'ctag' + (extra ? (extra < 0 ? ' neg' : '') : ' off'), title: cc.map(cardTip).join('\n') }, cc.map(x => (CARDS[x.d.card]?.ic || '🃏')).join('')) : null;
      return el('td', { class: ['v', isWin(w, p) ? 'win' : '', v === 'X' ? 'x' : '', cc ? 'carded' : '', cc && !extra ? 'off' : ''].join(' '), title: cc ? cc.map(cardTip).join('\n') : null }, tag, fmtV(v), pts);
    })));
  }
  t.append(el('tr', {}, el('td', {}, el('b', {}, 'Total')), ...order.map(p => el('td', { class: 'v' }, el('b', {}, r.compared ? r.points[p] : '–')))));
  box.append(el('div', { class: 'scroll' }, t));
  // confettis : une fois par jour et par appareil, quand tous les habitués ont posté
  if (r.compared && !waiting.length && r.dayWinner && r.dayWinner !== 'tie' && r.ids.length >= 2) {
    const key = `dd_confetti_${selDate}`;
    if (!store.get(key) && !$('#tab-today').classList.contains('hidden')) { store.set(key, '1'); confetti(colorHex(r.dayWinner)); toast(`${xmasOn() ? '🎄' : '🏆'} ${label(r.dayWinner)} remporte la journée !`); }
  }
}

// ================= Confettis =================
function confetti(main) {
  const c = $('#confetti'), ctx = c.getContext('2d'); if (!ctx) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (xmasOn()) return xmasBurst(c, main);
  c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
  const cols = [main, '#e5b53b', '#6aaa64', '#e9ecf2', ...PALETTE];
  const parts = Array.from({ length: 160 }, () => ({ x: Math.random() * c.width, y: -Math.random() * c.height * 0.4, vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 5,
    s: (5 + Math.random() * 7) * devicePixelRatio, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of parts) { p.x += p.vx; p.y += p.vy * devicePixelRatio; p.vy += 0.05; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
    if (t - t0 < 3500) requestAnimationFrame(frame); else ctx.clearRect(0, 0, c.width, c.height);
  })(t0);
}

// ================= Image du résultat à partager =================
$('#shareImg').addEventListener('click', async () => {
  const r = dayResult(selDate); if (!r.compared) return;
  const order = dayOrder(r), pl = placeOf(r, order);
  const games = GAMES.filter(g => r.ids.some(p => r.docs[p]?.[g.id] != null));
  const imgs = Object.fromEntries(await Promise.all(order.map(async p => [p, await avatarImage(avatarOf(p), colorHex(p), 128)])));
  const W = 1080, rowH = 64, colW = Math.min(170, Math.floor((W - 380) / Math.max(1, order.length)));
  const H = 260 + order.length * 92 + 70 + games.length * rowH + 90;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const font = (w, s, mono) => `${w} ${s}px ${mono ? '"JetBrains Mono", ui-monospace, monospace' : '"Space Grotesk", system-ui, sans-serif'}`;
  x.fillStyle = '#0f1115'; x.fillRect(0, 0, W, H);
  const noel = xmasOn(); if (noel) decorateShare(x, W, H);
  x.fillStyle = '#e9ecf2'; x.font = font(700, 56); x.fillText('Duel des ', 60, 100); const w1 = x.measureText('Duel des ').width;
  x.fillStyle = noel ? '#e5483f' : '#6aaa64'; x.fillText(noel ? 'dles 🎄' : 'dles', 60 + w1, 100);
  x.fillStyle = '#8b93a5'; x.font = font(500, 32); x.fillText(fmtLong(selDate), 60, 156);
  let y = 220;
  order.forEach((p, i) => {
    x.fillStyle = i === 0 ? '#2a2312' : '#171a21'; roundRect(x, 60, y, W - 120, 76, 14); x.fill();
    if (i === 0) { x.strokeStyle = '#e5b53b'; x.lineWidth = 2; x.stroke(); }
    if (imgs[p]) x.drawImage(imgs[p], 70, y + 10, 56, 56); else { x.fillStyle = colorHex(p); x.beginPath(); x.arc(110, y + 38, 12, 0, 7); x.fill(); }
    x.fillStyle = '#8b93a5'; x.font = font(700, 30, true); x.fillText(`${pl[p]}.`, 140, y + 49);
    x.fillStyle = '#e9ecf2'; x.font = font(700, 34); x.fillText(`${label(p)}${p === r.dayWinner ? '  🏆' : ''}`, 200, y + 50);
    x.font = font(700, 38, true); x.textAlign = 'right'; x.fillText(`${r.points[p]} pts`, W - 90, y + 52);
    if (r.bonus?.[p]) { const pw = x.measureText(`${r.points[p]} pts`).width; x.font = font(700, 24, true); x.fillStyle = r.bonus[p] > 0 ? '#e5b53b' : '#d65c5c'; x.fillText(`🃏 ${signed(r.bonus[p])}`, W - 110 - pw, y + 50); }
    x.textAlign = 'left';
    y += 92;
  });
  y += 30;
  x.font = font(500, 24); x.fillStyle = '#8b93a5';
  order.forEach((p, i) => { x.textAlign = 'center'; x.fillText(nameOf(p).slice(0, 10), 380 + colW * i + colW / 2, y); });
  x.textAlign = 'left'; y += 20;
  for (const g of games) {
    x.fillStyle = '#171a21'; roundRect(x, 60, y, W - 120, rowH - 8, 10); x.fill();
    x.fillStyle = '#e9ecf2'; x.font = font(500, 28); x.fillText(`${g.ic} ${g.name}`, 80, y + 38);
    order.forEach((p, i) => {
      const v = r.docs[p]?.[g.id], cx = 380 + colW * i + colW / 2;
      if (isWin(r.perGame[g.id], p)) { x.fillStyle = '#6aaa64'; roundRect(x, cx - colW / 2 + 8, y + 6, colW - 16, rowH - 20, 8); x.fill(); x.fillStyle = '#0b0d10'; }
      else x.fillStyle = v === 'X' ? '#d65c5c' : '#e9ecf2';
      x.font = font(700, 28, true); x.textAlign = 'center'; x.fillText(fmtV(v), cx, y + 38); x.textAlign = 'left';
    });
    y += rowH;
  }
  x.fillStyle = '#8b93a5'; x.font = font(500, 22); x.fillText('Points par jeu selon la place : 10 · 7 · 5 · 3 · 2 · 1', 60, H - 40);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const file = new File([blob], `duel-dles-${selDate}.png`, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Duel des dles', text: `Résultats du ${fmtDate(selDate)}` }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = el('a', { href: URL.createObjectURL(blob), download: file.name }); document.body.append(a); a.click(); a.remove();
  toast('Image téléchargée ✓');
});
function roundRect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

// ================= Rendu : historique =================
function renderHistory() {
  const box = $('#history'); box.innerHTML = '';
  const dates = allDates().reverse();
  if (!dates.length) { box.append(el('div', { class: 'empty' }, 'Rien encore. Rentrez vos premiers scores !')); return; }
  const games = GAMES.filter(g => scores.some(s => s[g.id] != null));
  const t = el('table');
  t.append(el('tr', {}, el('th', {}, 'Jour'), el('th', {}, 'Joueurs'), ...games.map(g => el('th', { title: g.name }, g.ic)), el('th', {}, 'Vainqueur')));
  for (const d of dates) {
    const r = dayResult(d);
    t.append(el('tr', { class: 'clickrow', title: 'Ouvrir ce jour', onclick: () => { go('today'); setDate(d); } },
      el('td', {}, fmtDate(d)),
      el('td', { style: 'white-space:nowrap' }, r.ids.map(p => el('span', { class: 'dot', style: `background:${color(p)};margin:0 1px`, title: nameOf(p) }))),
      ...games.map(g => { const w = r.perGame[g.id]; return el('td', { style: 'font-size:12px;white-space:nowrap' }, Array.isArray(w) ? w.map(p => el('span', { class: 'dot', style: `background:${color(p)};margin:0 1px`, title: nameOf(p) })) : w === 'tie' ? '=' : ''); }),
      el('td', {}, r.dayWinner && r.dayWinner !== 'tie' ? el('span', { class: 'pill w' }, `${label(r.dayWinner)} · ${r.points[r.dayWinner]}`) : el('span', { class: 'pill' }, r.dayWinner === 'tie' ? 'égalité' : 'incomplet'))));
  }
  box.append(t);
  box.append(el('div', { class: 'hint' }, 'Joueurs = qui a posté. Pastille sous un jeu = qui l\'a gagné, « = » = égalité. Clique sur un jour pour le corriger.'));
}

// ================= Rendu : stats =================
function periodDates() {
  const ds = allDates(); if (period === 'all') return ds;
  const from = shiftDate(today(), -(+period - 1)); return ds.filter(d => d >= from);
}
function renderStats() {
  const top = $('#statsTop'), cbox = $('#chart');
  top.innerHTML = ''; cbox.innerHTML = ''; $('#h2h').innerHTML = '';
  const dates = periodDates();
  const duel = dates.filter(d => dayResult(d).compared > 0);
  if (!duel.length) { top.append(el('div', { class: 'empty' }, 'Pas encore de journée en duel sur cette période.')); $('#statsGame').innerHTML = ''; return; }
  const st = {};
  const S = p => st[p] ||= { days: 0, dayWins: 0, firsts: 0, points: 0 };
  for (const d of duel) {
    const r = dayResult(d);
    for (const p of r.ids) { S(p).days++; S(p).points += r.points[p]; S(p).firsts += r.wins[p]; if (r.dayWinner === p) S(p).dayWins++; }
  }
  let sU = null, sN = 0;
  for (const d of allDates().reverse()) { const r = dayResult(d); if (!r.compared) continue; if (r.dayWinner === 'tie') break; if (!sU) { sU = r.dayWinner; sN = 1; } else if (r.dayWinner === sU) sN++; else break; }

  const ids = Object.keys(st).sort((a, b) => st[b].points - st[a].points || st[b].dayWins - st[a].dayWins);
  const t = el('table');
  t.append(el('tr', {}, el('th', {}, '#'), el('th', {}, 'Joueur'), el('th', { title: 'Total des points de place' }, 'Points'), el('th', { title: 'Moyenne de points par jour joué' }, 'Pts / jour'),
    el('th', { title: 'Journées gagnées' }, 'Journées'), el('th', { title: 'Part des journées jouées qui ont été gagnées' }, '% gagnées'), el('th', {}, 'Jours joués'), el('th', { title: 'Nombre de 1ʳᵉˢ places sur un jeu' }, '1ʳᵉˢ places')));
  ids.forEach((p, i) => t.append(el('tr', {},
    el('td', { class: 'v' }, ['🥇', '🥈', '🥉'][i] || i + 1), el('td', {}, dot(p), label(p), playerById(p)?.archived ? el('span', { class: 'pill', style: 'margin-left:6px' }, 'archivé') : null),
    el('td', { class: 'v' + (i === 0 ? ' win' : '') }, st[p].points),
    el('td', { class: 'v' }, (st[p].points / st[p].days).toFixed(1)),
    el('td', { class: 'v' }, st[p].dayWins), el('td', { class: 'v' }, `${Math.round(100 * st[p].dayWins / st[p].days)} %`),
    el('td', { class: 'v' }, st[p].days), el('td', { class: 'v' }, st[p].firsts))));
  top.append(el('div', { class: 'scroll' }, t));
  const ties = duel.filter(d => dayResult(d).dayWinner === 'tie').length;
  top.append(el('div', { class: 'hint' }, `${duel.length} jours en duel sur la période${ties ? `, dont ${ties} avec égalité en tête` : ''}. Série en cours : ${sU ? `${nameOf(sU)}, ${sN} journée${sN > 1 ? 's' : ''} gagnée${sN > 1 ? 's' : ''} d'affilée` : 'aucune'}. Classement aux points cumulés : jouer souvent compte, la moyenne par jour donne le niveau.`));

  renderChart(cbox, duel, ids.slice(0, 8));
  if (ids.length > 8) cbox.append(el('div', { class: 'hint' }, 'Graphique limité aux 8 premiers du classement.'));
  renderH2H(duel, ids);

  const dset = new Set(dates);
  const games = GAMES.filter(g => scores.some(s => dset.has(s.date) && s[g.id] != null));
  const sel = $('#gameSel'); sel.innerHTML = '';
  for (const g of games) sel.append(el('option', { value: g.id }, `${g.ic} ${g.name}`));
  if (!games.some(g => g.id === statGame)) statGame = games[0]?.id || null;
  sel.value = statGame || '';
  renderStatGame(dates);
}
function renderH2H(duel, ids) {
  const box = $('#h2h');
  if (ids.length < 2) return;
  const res = {}; // res[a][b] = [victoires de a contre b, défaites]
  for (const a of ids) { res[a] = {}; for (const b of ids) res[a][b] = [0, 0]; }
  for (const d of duel) {
    const r = dayResult(d);
    for (const a of r.ids) for (const b of r.ids) {
      if (a === b || !res[a] || !res[a][b]) continue;
      // uniquement les jeux joués par les deux ce jour-là
      let pa = 0, pb = 0;
      for (const g of GAMES) { const rk = r.ranks[g.id]; if (rk && rk[a] && rk[b]) { if (rk[a] < rk[b]) pa++; else if (rk[b] < rk[a]) pb++; } }
      if (pa > pb) res[a][b][0]++; else if (pb > pa) res[a][b][1]++;
    }
  }
  const t = el('table', { class: 'h2h' });
  t.append(el('tr', {}, el('th', {}, 'Contre →'), ...ids.map(b => el('th', {}, label(b)))));
  for (const a of ids) t.append(el('tr', {}, el('td', {}, dot(a), el('b', {}, label(a))), ...ids.map(b => {
    if (a === b) return el('td', { class: 'self' }, '—');
    const [w, l] = res[a][b];
    return el('td', { class: 'v' + (w > l ? ' lead' : ''), title: `${nameOf(a)} a battu ${nameOf(b)} ${w} fois, perdu ${l} fois` }, w + l ? `${w}–${l}` : '·');
  })));
  box.append(t, el('div', { class: 'hint' }, 'Journées gagnées – perdues de la ligne contre la colonne, en ne comparant que les jeux joués par les deux ce jour-là.'));
}
function renderStatGame(dates) {
  const box = $('#statsGame'); box.innerHTML = '';
  const g = GAMES.find(x => x.id === statGame); if (!g) return;
  const st = {};
  for (const d of dates) {
    const r = dayResult(d), w = r.perGame[g.id];
    for (const p of r.ids) {
      const v = r.docs[p]?.[g.id]; if (v == null) continue;
      const s = st[p] ||= { played: 0, duels: 0, wins: 0, fails: 0, vals: [] };
      s.played++; if (v === 'X') s.fails++; s.vals.push(v === 'X' ? (g.fail ?? g.max) : Number(v));
      if (w) s.duels++; if (isWin(w, p)) s.wins++;
    }
  }
  let streakU = null, streakN = 0;
  for (const d of allDates().reverse()) { const x = dayResult(d).perGame[g.id]; if (!x) continue; if (x === 'tie' || x.length > 1) break; if (!streakU) { streakU = x[0]; streakN = 1; } else if (x[0] === streakU) streakN++; else break; }
  const avgOf = s => s.vals.reduce((a, b) => a + b, 0) / s.vals.length;
  const ids = Object.keys(st).sort((a, b) => st[b].wins - st[a].wins || (g.lower ? 1 : -1) * (avgOf(st[a]) - avgOf(st[b])));
  const fmtAvg = s => { const m = avgOf(s); return !g.lower ? Math.round(m).toLocaleString('fr-FR') : m.toFixed(2); };
  const fmtRec = s => { const b = g.lower ? Math.min(...s.vals) : Math.max(...s.vals); return g.canFail && g.lower && b === g.fail ? 'X' : b.toLocaleString('fr-FR'); };
  const t = el('table');
  t.append(el('tr', {}, el('th', {}, 'Joueur'), el('th', {}, 'Parties'), el('th', { title: '1ʳᵉˢ places / parties comparées' }, 'Victoires'), el('th', {}, 'Moyenne'), el('th', {}, 'Record'), el('th', {}, 'Ratés')));
  ids.forEach((p, i) => { const s = st[p]; t.append(el('tr', {},
    el('td', {}, dot(p), label(p), streakU === p && streakN > 1 ? el('span', { class: 'pill', style: 'margin-left:6px' }, `série ${streakN}`) : null),
    el('td', { class: 'v' }, s.played), el('td', { class: 'v' + (i === 0 && s.wins > 0 ? ' win' : '') }, `${s.wins} / ${s.duels}`),
    el('td', { class: 'v' }, fmtAvg(s)), el('td', { class: 'v' }, fmtRec(s)), el('td', { class: 'v' }, g.canFail ? s.fails : '–'))); });
  box.append(t);
  box.append(el('div', { class: 'hint' }, `${g.sub}${g.lower ? ', plus bas = mieux' : ', plus haut = mieux'}. Moyenne : un raté compte comme le pire score.`));
}

function renderChart(box, duel, ids) {
  box.append(el('div', { class: 'legend', style: 'flex-wrap:wrap' }, ...ids.map(p => el('span', {}, dot(p), label(p)))));
  const cum = Object.fromEntries(ids.map(p => [p, []])); const run = Object.fromEntries(ids.map(p => [p, 0]));
  duel.forEach(d => { const r = dayResult(d); ids.forEach(p => { run[p] += r.points[p] || 0; cum[p].push(run[p]); }); });
  const W = 640, H = 240, L = 40, R = 104, T = 20, B = 26;
  const n = duel.length, yMax = Math.max(1, ...ids.map(p => run[p]));
  const x = i => n === 1 ? L + (W - L - R) / 2 : L + i * (W - L - R) / (n - 1);
  const y = v => T + (H - T - B) * (1 - v / yMax);
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Points cumulés : ' + ids.map(p => `${nameOf(p)} ${run[p]}`).join(', ') });
  const raw = yMax / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = Math.max(1, [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw));
  for (let v = 0; v <= yMax; v += step) {
    svg.append(sv('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--grid)', 'stroke-width': 1 }));
    const tx = sv('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', fill: 'var(--muted)', 'font-size': 11, 'font-family': 'JetBrains Mono, monospace' }); tx.textContent = v; svg.append(tx);
  }
  const ticks = Math.min(n, 6);
  for (let k = 0; k < ticks; k++) {
    const i = ticks === 1 ? 0 : Math.round(k * (n - 1) / (ticks - 1));
    const tx = sv('text', { x: x(i), y: H - 6, 'text-anchor': 'middle', fill: 'var(--muted)', 'font-size': 11 }); tx.textContent = fmtShort(duel[i]); svg.append(tx);
  }
  for (const p of ids) {
    if (n > 1) svg.append(sv('polyline', { points: cum[p].map((v, i) => `${x(i)},${y(v)}`).join(' '), fill: 'none', stroke: color(p), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    svg.append(sv('circle', { cx: x(n - 1), cy: y(cum[p][n - 1]), r: 4, fill: color(p), stroke: 'var(--panel)', 'stroke-width': 2 }));
  }
  const ends = ids.slice(0, 4).map(p => ({ p, v: cum[p][n - 1], yy: y(cum[p][n - 1]) })).sort((a, b) => a.yy - b.yy);
  for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 14) ends[i].yy = ends[i - 1].yy + 14;
  for (const e of ends) { const lb = sv('text', { x: x(n - 1) + 10, y: e.yy + 4, fill: 'var(--text)', 'font-size': 12 }); lb.textContent = `${nameOf(e.p)} ${e.v}`; svg.append(lb); }
  const cross = sv('line', { y1: T, y2: H - B, stroke: 'var(--muted)', 'stroke-width': 1, 'stroke-dasharray': '3 3', visibility: 'hidden' });
  const hv = ids.map(p => sv('circle', { r: 4, fill: color(p), stroke: 'var(--panel)', 'stroke-width': 2, visibility: 'hidden' }));
  svg.append(cross, ...hv);
  const hit = sv('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' });
  svg.append(hit);
  const tip = el('div', { class: 'tip' });
  box.append(svg, tip);
  const show = evt => {
    const rect = svg.getBoundingClientRect(); const sx = (evt.clientX - rect.left) * W / rect.width;
    const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((sx - L) / ((W - L - R) / (n - 1)))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    ids.forEach((p, k) => { hv[k].setAttribute('cx', x(i)); hv[k].setAttribute('cy', y(cum[p][i])); hv[k].setAttribute('visibility', 'visible'); });
    const r = dayResult(duel[i]);
    tip.innerHTML = '';
    tip.append(el('div', { style: 'color:var(--muted)' }, fmtDate(duel[i]), r.dayWinner && r.dayWinner !== 'tie' ? ` · 🏆 ${nameOf(r.dayWinner)}` : ' · égalité'),
      ...[...ids].sort((a, b) => cum[b][i] - cum[a][i]).map(p => el('div', {}, dot(p), `${nameOf(p)} `, el('b', {}, cum[p][i]), r.points[p] != null ? el('span', { style: 'color:var(--muted)' }, ` (+${r.points[p]})`) : null)));
    tip.style.display = 'block';
    const px = x(i) * rect.width / W; tip.style.left = Math.min(rect.width - tip.offsetWidth, Math.max(0, px - tip.offsetWidth / 2)) + 'px'; tip.style.top = '28px';
  };
  hit.addEventListener('mousemove', show); hit.addEventListener('touchstart', e => show(e.touches[0]), { passive: true });
  hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); hv.forEach(c => c.setAttribute('visibility', 'hidden')); });
}

// ================= Palmarès (semaines et mois, tout l'historique) =================
function championsBy(keyOf, fmtKey, limit) {
  const groups = {};
  for (const d of allDates()) { const r = dayResult(d); if (!r.compared) continue; const k = keyOf(d); const gp = groups[k] ||= {}; for (const p of r.ids) gp[p] = (gp[p] || 0) + r.points[p]; }
  return Object.keys(groups).sort().reverse().slice(0, limit).map(k => {
    const gp = groups[k], order = Object.keys(gp).sort((a, b) => gp[b] - gp[a]);
    const tie = order.length > 1 && gp[order[0]] === gp[order[1]];
    return { k, label: fmtKey(k), champ: order[0], pts: gp[order[0]], tie, second: order[1], secondPts: gp[order[1]] };
  });
}
function renderPalmares() {
  const box = $('#palmares'); box.innerHTML = '';
  const thisWeek = mondayOf(today()), thisMonth = today().slice(0, 7);
  const weeks = championsBy(mondayOf, k => k === thisWeek ? 'Cette semaine (en cours)' : `Semaine du ${fmtShort(k)}`, 8);
  const months = championsBy(d => d.slice(0, 7), k => { const s = parseIso(k + '-01').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); return (k === thisMonth ? `${s} (en cours)` : s).replace(/^./, c => c.toUpperCase()); }, 6);
  if (!weeks.length) { box.append(el('div', { class: 'empty' }, 'Pas encore de palmarès.')); return; }
  const col = (title, list) => el('div', {}, el('h3', {}, title), ...list.map(x => el('div', { class: 'line' },
    el('span', { class: 'when' }, x.label),
    el('span', {}, x.tie ? '🤝 ' : '🏆 ', dot(x.champ), el('b', {}, label(x.champ)), ` ${x.pts} pts`, x.tie ? ` = ${nameOf(x.second)}` : ''))));
  const titles = {};
  for (const x of weeks) if (x.k !== thisWeek && !x.tie) titles[x.champ] = (titles[x.champ] || 0) + 1;
  const tl = Object.entries(titles).sort((a, b) => b[1] - a[1]);
  box.append(el('div', { class: 'palm' }, col('Champions de la semaine', weeks), col('Champions du mois', months)));
  if (tl.length) box.append(el('div', { class: 'hint' }, 'Titres hebdo (semaines terminées affichées) : ' + tl.map(([p, n]) => `${label(p)} ×${n}`).join(' · ')));
}

// ================= Badges (tout l'historique) =================
function longestStreak(dates) {
  let best = 0, cur = 0, prev = null;
  for (const d of dates) { cur = prev && shiftDate(prev, 1) === d ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
  return best;
}
function badgeDefs() {
  const byP = {};
  for (const s of scores) (byP[s.player] ||= []).push(s);
  const dayWins = {}, perfect = {};
  for (const d of allDates()) {
    const r = dayResult(d);
    if (r.dayWinner && r.dayWinner !== 'tie') dayWins[r.dayWinner] = (dayWins[r.dayWinner] || 0) + 1;
    if (r.compared >= 3) for (const p of r.ids) if (r.wins[p] === r.compared) perfect[p] = (perfect[p] || 0) + 1;
  }
  const has = id => GAMES.some(g => g.id === id);
  const count = (p, id, test) => (byP[p] || []).filter(s => s[id] != null && s[id] !== 'X' && test(Number(s[id]))).length;
  const DEFS = [
    { ic: '👑', name: 'Roi du jour', tip: 'Journées gagnées', n: p => dayWins[p] || 0 },
    { ic: '💯', name: 'Journée parfaite', tip: '1er sur tous les jeux comparés (3 jeux min.)', n: p => perfect[p] || 0 },
    { ic: '🔥', name: 'Série de 7 jours', tip: 'A posté 7 jours d\'affilée (record de série affiché)', n: p => { const s = longestStreak((byP[p] || []).map(x => x.date).sort()); return s >= 7 ? s : 0; }, fmt: n => `${n} j` },
    { ic: '🟩', name: 'Wordle en 2', tip: 'Wordle trouvé en 2 essais ou moins', game: 'wordle', n: p => count(p, 'wordle', v => v <= 2) },
    { ic: '📐', name: 'Angle du 1er coup', game: 'angle', tip: 'Angle trouvé au premier essai', n: p => count(p, 'angle', v => v === 1) },
    { ic: '🌍', name: 'Globle en 3', game: 'globle', tip: 'Globle trouvé en 3 essais ou moins', n: p => count(p, 'globle', v => v <= 3) },
    { ic: '⛏️', name: 'Crafteur', game: 'minecraftle', tip: 'Minecraftle en 3 essais ou moins', n: p => count(p, 'minecraftle', v => v <= 3) },
    { ic: '🦐', name: 'Abysses', game: 'krillion', tip: 'Krillion à 500 points ou plus', n: p => count(p, 'krillion', v => v >= 500) },
    { ic: '🎈', name: 'Stratosphère', game: 'noillirk', tip: 'Noillirk à 500 points ou plus', n: p => count(p, 'noillirk', v => v >= 500) },
    { ic: '👁️', name: 'Œil de lynx', game: 'perceptle', tip: 'Perceptle à 90 ou plus', n: p => count(p, 'perceptle', v => v >= 90) },
    { ic: '📏', name: 'Bon coup d\'œil', game: 'magnitudle', tip: 'Magnitudle à 450 ou plus', n: p => count(p, 'magnitudle', v => v >= 450) },
    { ic: '🕰️', name: 'Historien', game: 'eraly', tip: 'Eraly à 600 points ou plus', n: p => count(p, 'eraly', v => v >= 600) },
  ].filter(b => !b.game || has(b.game));
  return { DEFS, byP };
}
function renderBadges() {
  const box = $('#badges'); box.innerHTML = '';
  const { DEFS, byP } = badgeDefs();
  const ids = activePlayers().map(p => p.id).filter(p => byP[p]);
  if (!ids.length) { box.append(el('div', { class: 'empty' }, 'Pas encore de badges.')); return; }
  const wrap = el('div', { class: 'badges' });
  for (const p of ids) {
    const got = DEFS.map(b => ({ b, n: b.n(p) })).filter(x => x.n > 0);
    wrap.append(el('div', { class: 'bp' }, el('div', { class: 'who' }, dot(p), label(p)),
      el('div', { class: 'chips' }, got.length ? got.map(({ b, n }) => el('span', { class: 'badge', title: b.tip }, `${b.ic} ${b.name}`, el('b', {}, b.fmt ? b.fmt(n) : `×${n}`))) : el('span', { class: 'hint', style: 'margin:0' }, 'Aucun pour l\'instant'))));
  }
  box.append(wrap, el('div', { class: 'hint' }, 'Survole un badge pour voir comment l\'obtenir. ' + DEFS.map(b => `${b.ic} ${b.tip.toLowerCase()}`).join(' · ') + '.'));
}

// ================= Réglages : joueurs =================
function renderPlayers() {
  const list = $('#plist'); list.innerHTML = '';
  for (const p of players) {
    const nScores = scores.filter(s => s.player === p.id).length;
    const nameBox = el('div', {}, el('b', {}, p.name), p.id === meId ? ' (toi)' : '', el('small', {}, `${nScores} jour${nScores > 1 ? 's' : ''} de scores${p.archived ? ' · archivé' : ''}`),
      el('div', { class: 'swatches' }, ...PALETTE.map((hex, i) => el('button', { class: colorIdx(p.id) === i ? 'on' : '', style: `background:${hex}`, title: 'Choisir cette couleur', 'aria-label': `Couleur ${i + 1}`, onclick: () => patchPlayer(p.id, { color: i }) }))));
    const rename = () => {
      const inp = el('input', { value: p.name, maxlength: 24, style: 'width:100%' });
      const ok = async () => { try { await api(`/api/players/${p.id}`, { method: 'PATCH', body: JSON.stringify({ name: inp.value }) }); await refresh(); } catch (e) { if (!(e instanceof Locked)) setStatus(e.message, 'err', '#pStatus'); } };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') renderPlayers(); });
      nameBox.replaceWith(el('div', { class: 'row', style: 'flex-wrap:nowrap' }, inp, el('button', { class: 'sm primary', onclick: ok }, 'OK')));
      inp.focus(); inp.select();
    };
    const emo = el('button', { class: 'emo-btn', title: 'Changer l\'emoji', 'aria-label': `Emoji de ${p.name}`, onclick: () => {
      const inp = el('input', { value: p.emoji || '', maxlength: 8, placeholder: '😀', style: 'width:52px;text-align:center;font-size:18px;padding:4px' });
      const ok = () => patchPlayer(p.id, { emoji: inp.value });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') renderPlayers(); });
      inp.addEventListener('blur', ok);
      emo.replaceWith(inp); inp.focus();
    } }, p.emoji || '＋');
    list.append(el('div', { class: 'gitem' + (p.archived ? ' off' : '') },
      el('div', { class: 'ic' }, emo), nameBox,
      el('div', { class: 'acts' },
        el('button', { class: 'sm', onclick: rename }, 'Renommer'),
        p.id !== meId ? el('button', { class: 'sm', onclick: () => patchPlayer(p.id, { archived: !p.archived }) }, p.archived ? 'Réactiver' : 'Archiver') : null,
        !nScores && p.id !== meId ? el('button', { class: 'sm', title: 'Supprimer', 'aria-label': `Supprimer ${p.name}`, onclick: () => deletePlayer(p.id) }, '✕') : null)));
  }
  if (notifyOn) list.append(el('div', { class: 'row', style: 'margin-top:8px' }, el('button', { class: 'sm', onclick: async () => { try { await api('/api/recap', { method: 'POST' }); toast('Récap envoyé ✓'); } catch (e) { toast(e.message, true); } } }, '📨 Envoyer le récap de la semaine maintenant')));
}
async function patchPlayer(id, body) { try { await api(`/api/players/${id}`, { method: 'PATCH', body: JSON.stringify(body) }); await refresh(); } catch (e) { if (!(e instanceof Locked)) setStatus(e.message, 'err', '#pStatus'); } }
async function deletePlayer(id) { try { await api(`/api/players/${id}`, { method: 'DELETE' }); await refresh(); } catch (e) { if (!(e instanceof Locked)) setStatus(e.message, 'err', '#pStatus'); } }
async function addPlayer() {
  const name = $('#addName').value.trim(); if (!name) return setStatus('Donne un nom.', 'err', '#pStatus');
  try { await api('/api/players', { method: 'POST', body: JSON.stringify({ name }) }); $('#addName').value = ''; setStatus(`${name} ajouté ✓`, 'ok', '#pStatus'); await refresh(); }
  catch (e) { if (!(e instanceof Locked)) setStatus(e.message, 'err', '#pStatus'); }
}
$('#addBtn').addEventListener('click', addPlayer);
$('#addName').addEventListener('keydown', e => { if (e.key === 'Enter') addPlayer(); });

// ================= Réglages : jeux =================
function renderGamesTab() {
  const list = $('#glist'); list.innerHTML = '';
  const cfg = gameConfig || DEFAULT_GAMES;
  cfg.forEach((stored, i) => {
    const g = resolveGame(stored); if (!g) return;
    list.append(el('div', { class: 'gitem' + (g.active ? '' : ' off') },
      el('div', { class: 'ic' }, g.ic),
      el('div', {}, el('b', {}, g.name), el('small', {}, `${g.sub}${g.timer ? ` · ⏱ ${g.timer}` : ''}${g.custom ? ' · perso' : ''}${g.active ? '' : ' · en pause'}`), g.desc ? el('small', { class: 'gdesc2' }, g.desc) : null),
      el('div', { class: 'acts' },
        el('button', { class: 'sm', title: 'Monter', 'aria-label': 'Monter', disabled: i === 0, onclick: () => moveGame(i, -1) }, '↑'),
        el('button', { class: 'sm', title: 'Descendre', 'aria-label': 'Descendre', disabled: i === cfg.length - 1, onclick: () => moveGame(i, 1) }, '↓'),
        el('button', { class: 'sm', onclick: () => toggleGame(i) }, g.active ? 'Pause' : 'Activer'),
        el('button', { class: 'sm', title: 'Retirer de la liste (les scores restent)', 'aria-label': 'Retirer', onclick: () => removeGame(i) }, '✕'))));
  });
  const cat = $('#catalog'); cat.innerHTML = '';
  const have = new Set(cfg.map(c => c.id));
  const rest = Object.entries(PRESETS).filter(([id]) => !have.has(id));
  if (!rest.length) cat.append(el('div', { class: 'empty' }, 'Tout le catalogue est déjà dans ta liste.'));
  for (const [id, p] of rest) cat.append(el('div', { class: 'cat' },
    el('div', { class: 'row', style: 'gap:8px;flex-wrap:nowrap;align-items:flex-start' }, el('span', { style: 'font-size:20px' }, p.ic),
      el('div', { class: 't' }, p.url ? el('a', { href: p.url, target: '_blank', rel: 'noopener', style: 'color:inherit' }, p.name) : p.name,
        el('small', {}, `${p.sub}${p.timer ? ` · ⏱ ${p.timer}` : ''}`), p.desc ? el('small', { class: 'gdesc2' }, p.desc) : null)),
    el('button', { class: 'sm', 'aria-label': `Ajouter ${p.name}`, onclick: () => addPreset(id) }, '+')));
}
let cfgQueue = Promise.resolve();
async function saveConfig(next) {
  await flushSave();
  gameConfig = next; setGames(); buildForm(); renderAll();
  cfgQueue = cfgQueue.then(() => api('/api/config', { method: 'PUT', body: JSON.stringify({ games: next }) }))
    .catch(e => toast(`Liste des jeux non enregistrée : ${e.message}`, true));
}
const cfgCopy = () => (gameConfig || DEFAULT_GAMES).map(c => ({ ...c }));
function moveGame(i, d) { const c = cfgCopy(); const [x] = c.splice(i, 1); c.splice(i + d, 0, x); saveConfig(c); }
function toggleGame(i) { const c = cfgCopy(); c[i].active = c[i].active === false; saveConfig(c); }
function removeGame(i) { const c = cfgCopy(); c.splice(i, 1); saveConfig(c); }
function addPreset(id) { const c = cfgCopy(); c.push({ id, active: true }); saveConfig(c); }
$('#cAdd').addEventListener('click', () => {
  const name = $('#cName').value.trim();
  if (!name) return setStatus('Donne un nom au jeu.', 'err', '#cStatus');
  let url = $('#cUrl').value.trim(); if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  const c = cfgCopy();
  c.push({ id: 'c_' + Date.now().toString(36), custom: true, active: true, name: name.slice(0, 30), ic: $('#cIc').value.trim().slice(0, 4) || '🎲', url,
    keyword: $('#cKw').value.trim() || name, kind: $('#cKind').value, max: Math.max(1, Math.round(+$('#cMax').value || 10)),
    lower: $('#cLower').checked, canFail: $('#cFail').checked, desc: $('#cDesc').value.trim().slice(0, 300), timer: $('#cTimer').value.trim().slice(0, 40) });
  saveConfig(c);
  ['#cName', '#cIc', '#cUrl', '#cKw', '#cDesc', '#cTimer'].forEach(s => $(s).value = '');
  setStatus(`${name} ajouté ✓`, 'ok', '#cStatus');
});

// ================= Export / import =================
function toCsv() {
  const games = GAMES.filter(g => scores.some(s => s[g.id] != null));
  const lines = [['date', 'joueur', ...games.map(g => g.name), 'points', 'premieres_places', 'vainqueur_du_jour'].join(';')];
  for (const d of allDates()) {
    const r = dayResult(d);
    for (const p of r.ids) lines.push([d, nameOf(p), ...games.map(g => r.docs[p][g.id] ?? ''), r.points[p], r.wins[p], r.dayWinner === 'tie' ? 'égalité' : r.dayWinner ? nameOf(r.dayWinner) : ''].join(';'));
  }
  return lines.join('\n');
}
$('#copyCsv').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(toCsv()); toast('CSV copié ✓'); } catch { toast('Copie refusée par le navigateur', true); }
});
$('#importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const r = await api('/api/import', { method: 'POST', body: JSON.stringify(data) });
    setStatus(`${r.imported} fiches importées ✓${r.createdPlayers.length ? ` · joueurs créés : ${r.createdPlayers.join(', ')}` : ''}`, 'ok', '#ioStatus'); await refresh();
  } catch (err) { if (!(err instanceof Locked)) setStatus(`Import impossible : ${err.message}`, 'err', '#ioStatus'); }
  e.target.value = '';
});

// ================= Installation PWA =================
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installWrap').classList.remove('hidden'); });
$('#installBtn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#installWrap').classList.add('hidden'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });

// ================= Cartes bonus : affichage dans « Le jour » =================
const fmtN = n => Number(n).toLocaleString('fr-FR');
const signed = n => n > 0 ? `+${n}` : String(n);
const gameName = id => { const g = GAMES.find(x => x.id === id); return g ? `${g.ic} ${g.name}` : id; };
function bonusChip(r, p) {
  const b = r.bonus?.[p]; if (!b) return null;
  return el('span', { class: 'bchip' + (b < 0 ? ' neg' : ''), title: `Points de place : ${r.raw[p]} · cartes : ${signed(b)}` }, `🃏 ${signed(b)}`);
}
function playText(x) {
  const c = CARDS[x.card]; if (!c) return '';
  return `${c.ic} ${c.name}${x.game ? ` sur ${gameName(x.game)}` : ''}${x.target ? ` contre ${nameOf(x.target)}` : ''}`;
}
function cardsOfDay(date, r) {
  const out = [];
  if (r.cards?.length) {
    const box = el('div', { class: 'cardsday' }, el('div', { class: 'cdt' }, '🃏 Cartes du jour'));
    for (const d of r.cards) {
      const eff = Object.entries(d.deltas).filter(([, n]) => n).map(([p, n]) => `${nameOf(p)} ${signed(n)}`).join(', ');
      box.append(el('div', { class: 'cdl' }, av(d.player, 22), el('b', {}, nameOf(d.player)), ' · ', playText(d), ' → ',
        el('span', { class: eff ? 'eff' : 'muted' }, eff || d.note || 'sans effet'), eff && d.note ? el('span', { class: 'muted' }, ` (${d.note})`) : null));
    }
    out.push(box);
  }
  if (date === today()) {
    const ps = Object.keys(eco.pending || {}).filter(p => playerById(p));
    if (ps.length) out.push(el('div', { class: 'hint', style: 'margin:0 0 10px' }, `🂠 Pour demain : ${ps.map(nameOf).join(', ')} ${ps.length > 1 ? 'ont' : 'a'} posé une carte face cachée.`));
  }
  return out;
}

// ================= Saison (semaine / mois) =================
let seasonKind = 'week', seasonKey = null;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function countdownTo(lastDay) {
  const ms = parseIso(addDays(lastDay, 1)) - Date.now(); if (ms <= 0) return 'bientôt';
  const h = Math.floor(ms / 36e5), d = Math.floor(h / 24);
  return d ? `${d} j ${h % 24} h` : h ? `${h} h ${Math.floor(ms / 6e4) % 60} min` : `${Math.max(1, Math.floor(ms / 6e4))} min`;
}
const rewardText = rw => rw ? [`${rw.coins} 🪙`, rw.chest && `${CHESTS[rw.chest].ic} ${CHESTS[rw.chest].name.toLowerCase()}`, rw.title && '👑 titre de champion'].filter(Boolean).join(' + ') : '';
function renderSeason() {
  const box = $('#season'); box.innerHTML = '';
  const cur = periodKey(seasonKind, today());
  if (!seasonKey || seasonKey > cur || seasonKey.length !== cur.length) seasonKey = cur;
  const [a, b] = periodRange(seasonKind, seasonKey);
  const isCur = seasonKey === cur;
  const st = seasonStandings(allDates().filter(d => d >= a && d <= b), rawDay, playsOn);
  const title = seasonKind === 'week' ? `Semaine du ${fmtShort(a)} au ${fmtShort(b)}` : cap(monthName(seasonKey));
  const seg = el('div', { class: 'seg' }, ...[['week', 'Semaine'], ['month', 'Mois']].map(([k, t]) =>
    el('button', { class: seasonKind === k ? 'on' : '', onclick: () => { seasonKind = k; seasonKey = null; renderSeason(); } }, t)));
  const prevKey = periodKey(seasonKind, addDays(a, -1)), nextKey = periodKey(seasonKind, addDays(b, 1));
  const nav = el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' },
    el('button', { 'aria-label': 'Période précédente', disabled: !allDates().some(d => d < a), onclick: () => { seasonKey = prevKey; renderSeason(); } }, '‹'),
    el('b', { class: 'stitle' }, title),
    el('button', { 'aria-label': 'Période suivante', disabled: isCur, onclick: () => { seasonKey = nextKey; renderSeason(); } }, '›'));
  const card = el('div', { class: 'card' }, el('div', { class: 'row between', style: 'margin-bottom:6px' }, seg, nav),
    el('div', { class: 'hint', style: 'margin:0 0 12px' }, isCur ? `⏳ En cours · fin dans ${countdownTo(b)}` : b < eco.start ? 'Terminée (avant le lancement des récompenses)' : 'Terminée'));
  box.append(card);
  if (!st.length) { card.append(el('div', { class: 'empty' }, 'Pas encore de journée en duel sur cette période.')); }
  const awarded = p => eco.awards.find(x => x.kind === seasonKind && x.key === seasonKey && x.player === p);
  const list = el('div', { class: 'srank' });
  for (const s of st) {
    const got = awarded(s.p), plan = isCur ? rewardFor(seasonKind, s) : null;
    const rw = got ? rewardText({ coins: got.coins, chest: got.chest, title: got.title }) : plan ? rewardText(plan) : '';
    list.append(el('div', { class: 'sr' + (s.place === 1 ? ' first' : '') },
      el('div', { class: 'pos' }, ['🥇', '🥈', '🥉'][s.place - 1] || `${s.place}.`),
      av(s.p, 44),
      el('div', { class: 'who' }, el('b', {}, label(s.p)), titleOf(s.p) ? el('span', { class: 'ptitle' }, titleOf(s.p)) : null,
        el('div', { class: 'sub' }, `${s.days} j joué${s.days > 1 ? 's' : ''} · ${s.wins} journée${s.wins > 1 ? 's' : ''} gagnée${s.wins > 1 ? 's' : ''}`),
        rw ? el('div', { class: 'rw' + (got ? ' got' : '') }, got ? `✓ Reçu : ${rw}` : `À gagner : ${rw}`) : null),
      el('div', { class: 'pts' }, fmtN(s.pts), s.bonus ? el('small', { class: 'bchip' + (s.bonus < 0 ? ' neg' : '') }, `🃏 ${signed(s.bonus)}`) : null)));
  }
  card.append(list);
  const R = REWARDS[seasonKind];
  box.append(el('div', { class: 'card' }, el('h2', {}, 'Récompenses'),
    el('div', { class: 'rwgrid' },
      ...R.podium.map((rw, i) => el('div', { class: 'rwc' }, el('div', { class: 'medal' }, ['🥇', '🥈', '🥉'][i]), el('div', {}, rewardText(rw)))),
      el('div', { class: 'rwc' }, el('div', { class: 'medal' }, '🎖️'), el('div', {}, `${R.rest.coins} 🪙 si ${R.rest.minDays} jours joués ou plus`))),
    el('div', { class: 'hint' }, `Chaque jour : +${DAILY.played} 🪙 si tu postes, +${DAILY.winner} 🪙 de plus si tu gagnes la journée (versés le lendemain). Points de saison = points de place + cartes ; à égalité, on départage aux journées gagnées puis aux jours joués. Les récompenses tombent à la fin ${seasonKind === 'week' ? 'de la semaine (dimanche minuit)' : 'du mois'}.`)));
}

// ================= Profil =================
let profId = null, avSlot = 'hat', modalOpen = false;
const ownedItems = p => Object.keys(eco.inventory[p] || {}).filter(id => itemById(id));
const owns = (p, id) => itemById(id)?.free || !!eco.inventory[p]?.[id];
const rarityTag = r => el('span', { class: 'rar', style: `color:${RARITIES[r].color};border-color:${RARITIES[r].color}` }, RARITIES[r].name);
async function ecoCall(path, method, body) {
  try { const r = await api(path, { method, body: JSON.stringify({ player: meId, ...body }) }); await loadState(); cache.clear(); return r; }
  catch (e) { if (!(e instanceof Locked)) toast(e.message, true); return null; }
}
function renderProfile() {
  const box = $('#profile'); box.innerHTML = '';
  if (!playerById(profId)) profId = meId;
  const p = profId;
  if (curSub === 'avatar') { box.append(avatarPanel()); return; }
  box.append(el('div', { class: 'row', style: 'gap:6px;margin-bottom:12px' }, ...activePlayers().map(x =>
    el('button', { class: 'chip' + (x.id === p ? ' on' : ''), onclick: () => go('profile', curSub, x.id === meId ? undefined : x.id) }, av(x.id, 20), nameOf(x.id), x.id === meId ? ' (toi)' : ''))));
  if (curSub === 'collection') box.append(collectionPanel(p));
  else box.append(profileHero(p), profileStats(p));
}
// Album : tous les objets par emplacement, possédés en couleur, manquants en silhouette
function collectionPanel(p) {
  const all = Object.values(ITEMS).filter(i => !i.free);
  const have = all.filter(i => owns(p, i.id)).length;
  const card = el('div', { class: 'card' }, el('div', { class: 'row between', style: 'margin-bottom:6px' },
    el('h2', { style: 'margin:0' }, `🎨 Collection${p === meId ? '' : ` de ${nameOf(p)}`}`), el('span', { class: 'pill' }, `${have} / ${all.length}`)));
  card.append(el('div', { class: 'bar', style: 'margin-bottom:6px' }, el('div', { style: `width:${Math.round(100 * have / all.length)}%;background:${colorHex(p)}` })));
  const uniques = Object.keys(eco.inventory[p] || {}).map(itemById).filter(i => i?.unique);
  for (const [slot, name] of SLOTS) {
    const items = [...all.filter(i => i.slot === slot), ...(slot === 'title' ? uniques : [])];
    const n = items.filter(i => owns(p, i.id)).length;
    card.append(el('h3', { class: 'sub3' }, `${name} `, el('span', { class: 'muted' }, `${n}/${items.length}`)));
    card.append(el('div', { class: 'coll' }, ...items.map(it => {
      const got = owns(p, it.id), t = el('div', { class: 'ci' + (got ? '' : ' miss'), style: `--rc:${RARITIES[it.rarity].color}`, title: got ? `${it.name} (${RARITIES[it.rarity].name.toLowerCase()})` : `??? (${RARITIES[it.rarity].name.toLowerCase()})` });
      if (slot === 'title') t.append(el('div', { class: 'ttl' }, got ? '🏷️' : '?'));
      else { const s = el('div'); s.innerHTML = avatarSVG({ [slot]: it.id }, got ? colorHex(p) : '#3a3f4b', 52); t.append(s); }
      t.append(el('small', {}, got ? it.name : '???'));
      return t;
    })));
  }
  const hand = Object.entries(eco.inventory[p] || {}).filter(([id]) => CARDS[id]);
  card.append(el('h3', { class: 'sub3' }, 'Cartes en main'), hand.length
    ? el('div', { class: 'chips' }, ...hand.map(([id, n]) => el('span', { class: 'badge', title: CARDS[id].desc }, `${CARDS[id].ic} ${CARDS[id].name}`, el('b', {}, `×${n}`))))
    : el('div', { class: 'hint', style: 'margin:0' }, 'Aucune carte en main.'));
  return card;
}
// Boutique : coffres à ouvrir en haut, puis les offres
function renderShop() {
  const box = $('#shop'); box.innerHTML = '';
  box.append(chestsPanel(), shopPanel());
}
// Jour : encart « Ta carte pour demain »
function renderMyCard() {
  const box = $('#myCard'); box.innerHTML = '';
  box.append(...[...cardsPanel().childNodes]);
}
function profileHero(p) {
  const wk = eco.awards.filter(x => x.player === p && x.kind === 'week' && x.place === 1).length;
  const mo = eco.awards.filter(x => x.player === p && x.kind === 'month' && x.place === 1);
  const nItems = ownedItems(p).filter(id => !CARDS[id]).length, total = Object.values(ITEMS).filter(i => !i.free).length;
  return el('div', { class: 'card hero' }, av(p, 112, 'big'),
    el('div', { class: 'hinfo' }, el('div', { class: 'hname' }, label(p)), titleOf(p) ? el('div', { class: 'ptitle big' }, titleOf(p)) : null,
      el('div', { class: 'row', style: 'gap:6px;margin-top:8px' },
        el('span', { class: 'pill coin' }, `🪙 ${fmtN(eco.coins[p] || 0)}`),
        el('span', { class: 'pill', title: 'Objets d\'avatar collectionnés' }, `🎨 ${nItems}/${total}`),
        wk ? el('span', { class: 'pill w', title: 'Semaines gagnées' }, `🏆 ×${wk}`) : null,
        ...mo.map(x => el('span', { class: 'pill w', title: 'Champion du mois' }, `👑 ${cap(monthName(x.key))}`)))));
}
function profileStats(p) {
  const card = el('div', { class: 'card' }, el('h2', {}, 'Statistiques'));
  const days = allDates().filter(d => dayResult(d).compared && dayResult(d).ids.includes(p));
  if (!days.length) { card.append(el('div', { class: 'empty' }, 'Pas encore de journée en duel.')); return card; }
  const pts = days.map(d => dayResult(d).points[p]), won = days.filter(d => dayResult(d).dayWinner === p);
  const best = days.reduce((a, d) => dayResult(d).points[p] > dayResult(a).points[p] ? d : a, days[0]);
  const posted = scores.filter(s => s.player === p).map(s => s.date).sort();
  let cur = 0; for (let d = posted.includes(today()) ? today() : shiftDate(today(), -1); posted.includes(d); d = shiftDate(d, -1)) cur++;
  const tiles = [['Jours en duel', days.length], ['Journées gagnées', `${won.length} (${Math.round(100 * won.length / days.length)} %)`], ['Points / jour', (pts.reduce((a, b) => a + b, 0) / days.length).toFixed(1)],
    ['Meilleur jour', `${dayResult(best).points[p]} pts · ${fmtShort(best)}`], ['Série en cours', `${cur} j`], ['Meilleure série', `${longestStreak(posted)} j`]];
  card.append(el('div', { class: 'stats-grid' }, ...tiles.map(([k, v]) => el('div', { class: 'stat' }, el('div', { class: 'k' }, k), el('div', { class: 'val sm' }, v)))));
  // 30 derniers jours
  const W = 600, H = 90, n = 30, bw = W / n;
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H + 16}`, class: 'spark', role: 'img', 'aria-label': 'Points des 30 derniers jours' });
  const vals = Array.from({ length: n }, (_, i) => { const d = shiftDate(today(), i - n + 1), r = dayResult(d); return { d, v: r.compared && r.ids.includes(p) ? r.points[p] : null, w: r.dayWinner === p }; });
  const max = Math.max(10, ...vals.map(x => x.v || 0));
  vals.forEach((x, i) => {
    const h = x.v == null ? 2 : Math.max(3, (x.v / max) * H);
    const rect = sv('rect', { x: i * bw + 2, y: H - h, width: bw - 4, height: h, rx: 2, fill: x.v == null ? 'var(--line)' : colorHex(p), opacity: x.w ? 1 : 0.6 });
    const t = sv('title', {}); t.textContent = `${fmtDate(x.d)} : ${x.v == null ? 'pas de duel' : `${x.v} pts${x.w ? ' 🏆' : ''}`}`; rect.append(t); svg.append(rect);
  });
  for (const [i, txt] of [[0, fmtShort(vals[0].d)], [n - 1, 'auj.']]) { const t = sv('text', { x: i * bw + bw / 2, y: H + 13, 'text-anchor': i ? 'end' : 'start', fill: 'var(--muted)', 'font-size': 11 }); t.textContent = txt; svg.append(t); }
  card.append(el('h3', { class: 'sub3' }, '30 derniers jours'), svg);
  // forces et faiblesses par jeu
  const per = [];
  for (const g of GAMES) {
    const rk = days.map(d => dayResult(d).ranks[g.id]?.[p]).filter(Boolean); if (rk.length < 2) continue;
    per.push({ g, n: rk.length, first: rk.filter(x => x === 1).length / rk.length, avg: rk.reduce((a, b) => a + b, 0) / rk.length });
  }
  per.sort((a, b) => b.first - a.first || a.avg - b.avg);
  if (per.length) {
    card.append(el('h3', { class: 'sub3' }, 'Forces et faiblesses'));
    card.append(el('div', { class: 'gbars' }, ...per.map((x, i) => el('div', { class: 'gb' },
      el('div', { class: 'gl' }, `${x.g.ic} ${x.g.name}`, i === 0 ? el('span', { class: 'tag good' }, 'point fort') : i === per.length - 1 && per.length > 2 ? el('span', { class: 'tag bad' }, 'à travailler') : null),
      el('div', { class: 'bar' }, el('div', { style: `width:${Math.round(x.first * 100)}%;background:${colorHex(p)}` })),
      el('div', { class: 'gv' }, `${Math.round(x.first * 100)} % de 1res places · place moy. ${x.avg.toFixed(1)} · ${x.n} parties`)))));
  }
  // rival
  const vs = {};
  for (const d of days) { const r = dayResult(d); for (const o of r.ids) if (o !== p) { const v = vs[o] ||= { w: 0, l: 0 }; if (r.points[p] > r.points[o]) v.w++; else if (r.points[p] < r.points[o]) v.l++; } }
  const riv = Object.entries(vs).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l) || Math.abs(a[1].w - a[1].l) - Math.abs(b[1].w - b[1].l))[0];
  if (riv) card.append(el('div', { class: 'rival' }, '⚔️ Rival : ', av(riv[0], 24), el('b', {}, label(riv[0])), ` — ${riv[1].w} victoire${riv[1].w > 1 ? 's' : ''}, ${riv[1].l} défaite${riv[1].l > 1 ? 's' : ''} (points du jour)`));
  // badges
  const { DEFS } = badgeDefs();
  const got = DEFS.map(b => ({ b, n: b.n(p) })).filter(x => x.n > 0);
  card.append(el('h3', { class: 'sub3' }, 'Badges'), el('div', { class: 'chips' }, got.length ? got.map(({ b, n }) => el('span', { class: 'badge', title: b.tip }, `${b.ic} ${b.name}`, el('b', {}, b.fmt ? b.fmt(n) : `×${n}`))) : el('span', { class: 'hint', style: 'margin:0' }, 'Aucun pour l\'instant')));
  return card;
}

// ---------- Cartes ----------
let cardForm = null;
function cardsPanel() {
  const card = el('div', { class: 'card' }, el('h2', {}, '🃏 Ta carte pour demain'));
  const pend = eco.pending?.[meId];
  if (pend && !pend.hidden) card.append(el('div', { class: 'pending' }, el('div', {}, el('b', {}, 'Posée pour demain : '), playText(pend), el('div', { class: 'hint', style: 'margin:2px 0 0' }, 'Révélée à minuit. Tu peux encore la reprendre.')),
    el('button', { class: 'sm', onclick: async () => { if (await ecoCall('/api/eco/card', 'DELETE', {})) { toast('Carte reprise'); renderAll(); } } }, 'Reprendre')));
  const others = Object.keys(eco.pending || {}).filter(x => x !== meId && playerById(x));
  if (others.length) card.append(el('div', { class: 'hint', style: 'margin:0 0 10px' }, `🂠 ${others.map(nameOf).join(', ')} ${others.length > 1 ? 'ont' : 'a'} déjà posé une carte pour demain.`));
  const hand = Object.entries(eco.inventory[meId] || {}).filter(([id]) => CARDS[id]);
  const grid = el('div', { class: 'cgrid hand' });
  if (!hand.length) grid.append(el('div', { class: 'empty', style: 'width:100%' }, 'Aucune carte en main. ', el('button', { class: 'sm', onclick: () => go('shop') }, '🛒 Aller à la boutique')));
  for (const [id, n] of hand) {
    const c = CARDS[id];
    const tile = el('div', { class: 'ccard' }, el('div', { class: 'cic' }, c.ic), el('div', { class: 'cn' }, c.name, n > 1 ? el('span', { class: 'qty' }, `×${n}`) : null), el('div', { class: 'cd' }, c.desc));
    if (cardForm === id) {
      const gsel = c.game ? el('select', {}, ...activeGames().map(g => el('option', { value: g.id }, `${g.ic} ${g.name}`))) : null;
      const tsel = c.target ? el('select', {}, ...activePlayers().filter(x => x.id !== meId).map(x => el('option', { value: x.id }, label(x.id)))) : null;
      tile.append(el('div', { class: 'cform' }, gsel, tsel, el('div', { class: 'row', style: 'gap:6px' },
        el('button', { class: 'sm primary', onclick: async () => {
          const r = await ecoCall('/api/eco/card', 'POST', { card: id, game: gsel?.value, target: tsel?.value });
          if (r) { cardForm = null; toast(`${c.ic} ${c.name} posée pour demain, face cachée`); renderAll(); }
        } }, 'Poser'), el('button', { class: 'sm ghost', onclick: () => { cardForm = null; renderMyCard(); } }, 'Annuler'))));
    } else tile.append(el('button', { class: 'sm', disabled: !!pend, onclick: () => { cardForm = id; renderMyCard(); } }, 'Poser pour demain'));
    grid.append(tile);
  }
  card.append(grid, el('div', { class: 'hint' }, 'Une carte par jour, posée la veille avant minuit, face cachée : elle est révélée à minuit et compte dans le total du jour et la saison. Les stats par jeu ne changent pas.'));
  return card;
}

// ---------- Coffres ----------
function chestsPanel() {
  const list = eco.chests[meId] || [];
  const SRC = { welcome: 'cadeau de bienvenue', week: 'récompense de la semaine', month: 'récompense du mois', shop: 'boutique' };
  const card = el('div', { class: 'card' }, el('h2', {}, `🎁 Coffres${list.length ? ` (${list.length})` : ''}`));
  if (!list.length) { card.append(el('div', { class: 'empty' }, 'Aucun coffre à ouvrir. Monte sur le podium de la semaine pour en gagner !')); return card; }
  card.append(el('div', { class: 'chestlist' }, ...list.map(c => el('button', { class: `chestbtn t-${c.tier}`, onclick: () => openChest(c) },
    el('span', { class: 'cbic' }, CHESTS[c.tier].ic), el('span', {}, el('b', {}, CHESTS[c.tier].name), el('small', {}, SRC[c.source] || c.source || '')), el('span', { class: 'go' }, 'Ouvrir')))));
  return card;
}
function lootTile(x) {
  const r = RARITIES[x.rarity], tile = el('div', { class: 'loot', style: `--rc:${r.color}` });
  if (x.type === 'item') {
    const it = itemById(x.id);
    if (it.slot === 'title') tile.append(el('div', { class: 'lprev ttl' }, '🏷️'));
    else { const s = el('div', { class: 'lprev' }); s.innerHTML = avatarSVG({ ...(avatarOf(meId) || {}), [it.slot]: it.id }, colorHex(meId), 72); tile.append(s); }
    tile.append(el('div', { class: 'ln' }, it.name), rarityTag(x.rarity));
  } else if (x.type === 'card') { const c = CARDS[x.id]; tile.append(el('div', { class: 'lprev big' }, c.ic), el('div', { class: 'ln' }, `Carte ${c.name}`), el('small', {}, 'carte bonus')); }
  else tile.append(el('div', { class: 'lprev big' }, '🪙'), el('div', { class: 'ln' }, `+${x.coins} pièces`), el('small', {}, x.dup ? `doublon : ${itemById(x.dup)?.name || ''}` : rarityTag(x.rarity)));
  return tile;
}
async function openChest(c) {
  modalOpen = true;
  const chest = el('div', { class: `bigchest shake t-${c.tier}` }, CHESTS[c.tier].ic);
  const res = el('div', { class: 'lootgrid' });
  const close = el('button', { class: 'primary hidden', onclick: () => { modal.remove(); modalOpen = false; renderAll(); } }, 'Super !');
  const modal = el('div', { class: 'modal', role: 'dialog', 'aria-label': CHESTS[c.tier].name }, el('div', { class: 'mbox' }, el('h2', {}, CHESTS[c.tier].name), chest, res, close));
  document.body.append(modal);
  const [r] = await Promise.all([ecoCall('/api/eco/open', 'POST', { chest: c.id }), new Promise(ok => setTimeout(ok, 1300))]);
  if (!r) { modal.remove(); modalOpen = false; return; }
  chest.classList.remove('shake'); chest.classList.add('opened');
  r.result.forEach((x, i) => { const t = lootTile(x); t.style.animationDelay = `${0.25 + i * 0.45}s`; res.append(t); });
  const top = r.result.find(x => x.rarity === 'legendary') || r.result.find(x => x.rarity === 'epic');
  setTimeout(() => { close.classList.remove('hidden'); if (top) confetti(RARITIES[top.rarity].color); }, 400 + r.result.length * 450);
}

// ---------- Avatar ----------
function avatarPanel() {
  const cur = { ...(avatarOf(meId) || {}) };
  const card = el('div', { class: 'card' }, el('h2', {}, '🎨 Ton avatar'));
  const preview = el('div', { class: 'avprev' }, av(meId, 128));
  const tabs = el('div', { class: 'seg wrap' }, ...SLOTS.map(([k, t]) => el('button', { class: avSlot === k ? 'on' : '', onclick: () => { avSlot = k; renderProfile(); } }, t)));
  const OPTIONAL = new Set(['hat', 'glasses', 'face', 'frame', 'title']);
  const opts = Object.values(ITEMS).filter(it => it.slot === avSlot && owns(meId, it.id));
  if (avSlot === 'title') for (const id of ownedItems(meId)) if (itemById(id)?.unique) opts.push(itemById(id));
  const missing = Object.values(ITEMS).filter(it => it.slot === avSlot && !owns(meId, it.id)).length;
  const set = async v => { const next = { ...cur }; if (v) next[avSlot] = v; else delete next[avSlot]; if (await ecoCall('/api/eco/avatar', 'PUT', { avatar: next })) renderAll(); };
  const grid = el('div', { class: 'avgrid' });
  if (OPTIONAL.has(avSlot)) grid.append(el('button', { class: 'avopt' + (!cur[avSlot] ? ' on' : ''), onclick: () => set(null) }, el('div', { class: 'none' }, '∅'), el('small', {}, 'Aucun')));
  for (const it of opts) {
    const b = el('button', { class: 'avopt' + ((cur[avSlot] || (OPTIONAL.has(avSlot) ? null : { eyes: 'eyes_round', mouth: 'mouth_smile', bg: 'bg_plain' }[avSlot])) === it.id ? ' on' : ''), style: `--rc:${RARITIES[it.rarity].color}`, onclick: () => set(it.id) });
    if (it.slot === 'title') b.append(el('div', { class: 'none ttl' }, '🏷️'));
    else { const s = el('div'); s.innerHTML = avatarSVG({ ...cur, [avSlot]: it.id }, colorHex(meId), 64); b.append(s); }
    b.append(el('small', {}, it.name)); grid.append(b);
  }
  card.append(el('div', { class: 'avwrap' }, preview, el('div', { style: 'flex:1;min-width:0' }, tabs, grid,
    el('div', { class: 'hint' }, missing ? `${missing} objet${missing > 1 ? 's' : ''} « ${SLOTS.find(s => s[0] === avSlot)[1].toLowerCase()} » encore à trouver : coffres et boutique.` : 'Tu as tout dans cette catégorie !'))));
  return card;
}

// ---------- Boutique ----------
function shopPanel() {
  const coins = eco.coins[meId] || 0;
  const card = el('div', { class: 'card' }, el('div', { class: 'row between', style: 'margin-bottom:12px' }, el('h2', { style: 'margin:0' }, '🛒 Boutique'), el('span', { class: 'pill coin' }, `🪙 ${fmtN(coins)}`)));
  const buy = async (item, name, price) => {
    if (!confirm(`Acheter « ${name} » pour ${price} pièces ?`)) return;
    const r = await ecoCall('/api/eco/buy', 'POST', { item }); if (r) { toast(`${name} acheté ✓`); renderAll(); }
  };
  const btn = (item, name, price, owned) => el('button', { class: 'sm' + (owned ? '' : ' primary'), disabled: owned || coins < price, onclick: () => buy(item, name, price) }, owned ? 'Possédé' : `${price} 🪙`);
  card.append(el('h3', { class: 'sub3' }, 'Objets de la semaine', el('span', { class: 'muted' }, ' · nouvelle sélection lundi')));
  card.append(el('div', { class: 'shopgrid' }, ...eco.shop.map(id => {
    const it = itemById(id), price = itemPrice(id), s = el('div', { class: 'lprev' });
    if (it.slot === 'title') s.append(el('div', { class: 'ttl' }, '🏷️')); else s.innerHTML = avatarSVG({ ...(avatarOf(meId) || {}), [it.slot]: id }, colorHex(meId), 72);
    return el('div', { class: 'loot static', style: `--rc:${RARITIES[it.rarity].color}` }, s, el('div', { class: 'ln' }, it.name), rarityTag(it.rarity), btn(id, it.name, price, owns(meId, id)));
  })));
  card.append(el('h3', { class: 'sub3' }, 'Cartes et coffres'));
  card.append(el('div', { class: 'shopgrid' },
    ...Object.values(CARDS).map(c => el('div', { class: 'loot static', title: c.desc }, el('div', { class: 'lprev big' }, c.ic), el('div', { class: 'ln' }, c.name), el('small', { class: 'cd' }, c.desc), btn(c.id, `la carte ${c.name}`, c.price, false))),
    el('div', { class: 'loot static', title: 'Trois tirages au hasard' }, el('div', { class: 'lprev big' }, CHESTS.common.ic), el('div', { class: 'ln' }, CHESTS.common.name), el('small', { class: 'cd' }, '3 tirages : objets, cartes ou pièces'), btn('chest_common', 'un coffre commun', CHESTS.common.price, false))));
  return card;
}

// ================= Global =================
function showBanner(msg) { const b = $('#banner'); b.textContent = msg; b.classList.toggle('hidden', !msg); }
function renderAll() {
  cache.clear(); showBanner('');
  $('#meName').textContent = label(meId);
  renderHead(); renderDuel(); renderMyCard(); renderHistory(); renderPlayers(); renderGamesTab();
  renderCurrent(); renderDots();
}
// Pastilles : jeux du jour pas tous saisis / carte pas posée ; coffres à ouvrir
function renderDots() {
  const doc = docOf(today(), meId) || {};
  const missing = activeGames().some(g => doc[g.id] == null);
  const idle = Object.keys(eco.inventory[meId] || {}).some(id => CARDS[id]) && !eco.pending?.[meId];
  const dt = $('#dotToday'); dt.classList.toggle('hidden', !(missing || idle));
  dt.title = [missing && 'Des jeux du jour à saisir', idle && 'Pas encore de carte posée pour demain'].filter(Boolean).join(' · ');
  const n = (eco.chests[meId] || []).length, ds = $('#dotShop');
  ds.textContent = n || ''; ds.classList.toggle('hidden', !n); ds.title = `${n} coffre${n > 1 ? 's' : ''} à ouvrir`;
}

// ================= Mode Noël =================
applyXmas(xmasEnabled());
if (isXmasSeason()) {
  $('#xmasCard').classList.remove('hidden');
  const tg = $('#xmasToggle'); tg.checked = xmasOn();
  tg.addEventListener('change', () => { store.set('dd_xmas', tg.checked ? null : 'off'); applyXmas(tg.checked); });
}

boot();


// ================= Discussion =================
const REACTIONS = ['😂', '🔥', '👏', '😭', '💀', '👀'];
let chat = [], chatMore = false, chatOpen = false, chatLoading = false;
const chatSeen = () => Number(store.get('dd_chat_seen') || 0);
async function loadChat() {
  try {
    const d = await api('/api/chat');
    // on garde l'historique déjà chargé plus ancien que la page reçue
    const first = d.messages[0]?.id ?? Infinity;
    chat = [...chat.filter(m => m.id < first), ...d.messages];
    if (!chat.length || chat.length === d.messages.length) chatMore = d.more;
    renderChat();
  } catch (e) { if (!(e instanceof Locked)) console.warn('discussion :', e.message); }
}
async function loadOlder() {
  if (!chatMore || chatLoading || !chat.length) return;
  chatLoading = true;
  const list = $('#chatList'), h = list.scrollHeight;
  try {
    const d = await api(`/api/chat?before=${chat[0].id}`);
    chat = [...d.messages, ...chat]; chatMore = d.more;
    renderChat(); list.scrollTop = list.scrollHeight - h;
  } catch (e) { toast(e.message, true); } finally { chatLoading = false; }
}
function chatBadge() {
  const seen = chatSeen(), n = chatOpen ? 0 : chat.filter(m => m.id > seen && m.player !== meId).length;
  const b = $('#chatBadge'); b.textContent = n > 9 ? '9+' : n; b.classList.toggle('hidden', !n);
  $('#chatFab').classList.toggle('unread', !!n);
}
const linkify = text => text.split(/(https?:\/\/[^\s<]+)/g).map((part, i) => i % 2 ? el('a', { href: part, target: '_blank', rel: 'noopener' }, part) : part);
const hhmm = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayLabel = iso => {
  const d = new Date(iso), t = new Date(), y = new Date(Date.now() - 864e5), same = (a, b) => a.toDateString() === b.toDateString();
  return same(d, t) ? "Aujourd'hui" : same(d, y) ? 'Hier' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
};
function renderChat() {
  chatBadge();
  if (!chatOpen) return;
  const list = $('#chatList'), atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60 || !list.childElementCount;
  list.innerHTML = '';
  if (chatMore) list.append(el('button', { class: 'ghost chatmore', onclick: loadOlder }, 'Messages plus anciens'));
  if (!chat.length) list.append(el('div', { class: 'hint chatempty' }, 'Aucun message pour l’instant. Lance le chambrage 😏'));
  let lastDay = '', lastWho = null, lastAt = 0;
  for (const m of chat) {
    const day = new Date(m.at).toDateString();
    if (day !== lastDay) { list.append(el('div', { class: 'chatday' }, dayLabel(m.at))); lastDay = day; lastWho = null; }
    const reacts = Object.entries(m.reactions || {}).filter(([, ps]) => ps.length);
    const chips = reacts.length ? el('div', { class: 'reacts' }, reacts.map(([e, ps]) =>
      el('button', { class: 'rchip' + (ps.includes(meId) ? ' on' : ''), title: ps.map(nameOf).join(', '), onclick: () => react(m.id, e) }, `${e} ${ps.length}`))) : null;
    if (m.kind === 'bot' || !m.player) {
      list.append(el('div', { class: 'cmsg bot', 'data-id': m.id }, el('span', {}, m.text), el('time', {}, hhmm(m.at)), reactBar(m), chips));
      lastWho = null; continue;
    }
    const mine = m.player === meId, t = new Date(m.at).getTime(), grouped = lastWho === m.player && t - lastAt < 5 * 60e3;
    lastWho = m.player; lastAt = t;
    list.append(el('div', { class: 'cmsg' + (mine ? ' mine' : '') + (grouped ? ' grouped' : ''), 'data-id': m.id },
      grouped ? el('span', { class: 'cav' }) : el('span', { class: 'cav' }, av(m.player, 30)),
      el('div', { class: 'cbody' },
        grouped ? null : el('div', { class: 'cmeta' }, el('b', { style: `color:${colorHex(m.player)}` }, playerById(m.player) ? nameOf(m.player) : 'Ancien joueur'), ' ', el('time', {}, hhmm(m.at))),
        el('div', { class: 'cbubble', title: grouped ? hhmm(m.at) : null }, linkify(m.text)),
        chips),
      el('div', { class: 'cactions' }, reactBar(m), mine ? el('button', { class: 'cdel', title: 'Supprimer', onclick: () => delMsg(m.id) }, '🗑') : null)));
  }
  if (atBottom) list.scrollTop = list.scrollHeight;
  markSeen();
}
const reactBar = m => el('span', { class: 'rbar' }, REACTIONS.map(e => el('button', { title: `Réagir ${e}`, onclick: () => react(m.id, e) }, e)));
function markSeen() { if (chatOpen && chat.length) { store.set('dd_chat_seen', String(Math.max(chatSeen(), chat.at(-1).id))); chatBadge(); } }
async function react(id, emoji) {
  const m = chat.find(x => x.id === id);
  if (m) { const ps = (m.reactions[emoji] ||= []); const i = ps.indexOf(meId); i >= 0 ? ps.splice(i, 1) : ps.push(meId); renderChat(); }
  try { await api('/api/chat/react', { method: 'POST', body: JSON.stringify({ player: meId, id, emoji }) }); } catch (e) { toast(e.message, true); loadChat(); }
}
async function delMsg(id) {
  if (!confirm('Supprimer ce message ?')) return;
  try { await api(`/api/chat/${id}`, { method: 'DELETE', body: JSON.stringify({ player: meId }) }); chat = chat.filter(m => m.id !== id); renderChat(); } catch (e) { toast(e.message, true); }
}
async function sendChat() {
  const inp = $('#chatInput'), text = inp.value.trim();
  if (!text) return;
  $('#chatSend').disabled = true;
  try {
    await api('/api/chat', { method: 'POST', body: JSON.stringify({ player: meId, text }) });
    inp.value = ''; autoGrow(); await loadChat(); const l = $('#chatList'); l.scrollTop = l.scrollHeight;
  } catch (e) { toast(e.message, true); } finally { $('#chatSend').disabled = false; inp.focus(); }
}
function autoGrow() { const t = $('#chatInput'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 120) + 'px'; }
function setChat(open) {
  chatOpen = open;
  $('#chatPanel').classList.toggle('hidden', !open);
  document.body.classList.toggle('chat-open', open);
  if (open) { renderChat(); const l = $('#chatList'); l.scrollTop = l.scrollHeight; if (matchMedia('(min-width:641px)').matches) $('#chatInput').focus(); }
  else chatBadge();
}
$('#chatFab').addEventListener('click', () => setChat(!chatOpen));
$('#chatClose').addEventListener('click', () => setChat(false));
$('#chatForm').addEventListener('submit', e => { e.preventDefault(); sendChat(); });
$('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendChat(); } });
$('#chatInput').addEventListener('input', autoGrow);
$('#chatList').addEventListener('scroll', e => { if (e.target.scrollTop < 40) loadOlder(); });
$('#chatList').addEventListener('click', e => { // mobile : un appui sur la bulle montre la barre de réactions
  const msg = e.target.closest('.cmsg'); if (!msg || e.target.closest('button,a')) return;
  const was = msg.classList.contains('show'); $('#chatList').querySelectorAll('.cmsg.show').forEach(x => x.classList.remove('show')); msg.classList.toggle('show', !was);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && chatOpen) setChat(false); });
