// Duel des dles — serveur auto-hébergé. Aucune dépendance : Node ≥ 22 (node:sqlite).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_GAMES, resolveGame, sanitizeConfig, parseShare, dayResult } from './public/games.js';
import { ITEMS, SLOTS, CARDS, CHESTS, WELCOME, DAILY, itemById, applyCards, seasonStandings, rewardFor, rollChest, shopOfWeek, itemPrice,
  addDays, weekKey, weekEnd, monthKey, monthEnd, periodRange, monthName } from './public/economy.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const ACCESS_CODE = (process.env.ACCESS_CODE || '').trim();      // facultatif : code commun pour entrer sur le site
const NOTIFY_URL = process.env.NOTIFY_URL || '';
const NOTIFY_DELAY = (+process.env.NOTIFY_DELAY_SECONDS || 90) * 1000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const TZ = process.env.TZ || 'Europe/Paris';
const ACCESS_DAYS = 365;

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- Secret (signature des cookies et jetons) ----------
const secretFile = path.join(DATA_DIR, 'secret');
const SECRET = process.env.SECRET || (fs.existsSync(secretFile) ? fs.readFileSync(secretFile, 'utf8').trim()
  : (() => { const s = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(secretFile, s, { mode: 0o600 }); return s; })());
const hmac = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const apiToken = id => hmac('api:' + id).slice(0, 32);

// ---------- Base SQLite ----------
const db = new DatabaseSync(path.join(DATA_DIR, 'duel.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS scores (date TEXT NOT NULL, player TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT, PRIMARY KEY (date, player));
  CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT NOT NULL, slot INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  -- Économie : pièces (journal de mouvements, ref unique = jamais versé deux fois), objets et cartes, coffres, cartes posées
  CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT UNIQUE, info TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inventory (player TEXT NOT NULL, item TEXT NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY (player, item));
  CREATE TABLE IF NOT EXISTS chests (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, tier TEXT NOT NULL, source TEXT, created_at TEXT NOT NULL, opened_at TEXT, result TEXT);
  CREATE TABLE IF NOT EXISTS card_plays (date TEXT NOT NULL, player TEXT NOT NULL, card TEXT NOT NULL, game TEXT, target TEXT, created_at TEXT NOT NULL, PRIMARY KEY (date, player));
  -- Discussion : player NULL = message automatique ; ref unique = message auto jamais posté deux fois
  CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT, text TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'msg', ref TEXT UNIQUE, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chat_react (msg INTEGER NOT NULL, player TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (msg, player, emoji));
`);
// Migrations de colonnes (bases créées par une version précédente)
for (const [col, type] of [['emoji', 'TEXT'], ['color', 'INTEGER'], ['avatar', 'TEXT']]) {
  if (!db.prepare('PRAGMA table_info(players)').all().some(c => c.name === col)) db.exec(`ALTER TABLE players ADD COLUMN ${col} ${type}`);
}
const q = {
  allScores: db.prepare('SELECT date, player, data, updated_at FROM scores ORDER BY date'),
  dayScores: db.prepare('SELECT player, data FROM scores WHERE date = ?'),
  getScore: db.prepare('SELECT data FROM scores WHERE date = ? AND player = ?'),
  upsert: db.prepare(`INSERT INTO scores (date, player, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(date, player) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`),
  del: db.prepare('DELETE FROM scores WHERE date = ? AND player = ?'),
  countScores: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE player = ?'),
  recentPlayers: db.prepare('SELECT DISTINCT player FROM scores WHERE date >= ?'),
  getCfg: db.prepare('SELECT value FROM config WHERE key = ?'),
  setCfg: db.prepare('INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
  players: db.prepare('SELECT id, name, slot, archived, emoji, color, avatar FROM players ORDER BY slot'),
  player: db.prepare('SELECT id, name, slot, archived, emoji, color, avatar FROM players WHERE id = ?'),
  setAvatar: db.prepare('UPDATE players SET avatar = ? WHERE id = ?'),
  setEmoji: db.prepare('UPDATE players SET emoji = ? WHERE id = ?'),
  setColor: db.prepare('UPDATE players SET color = ? WHERE id = ?'),
  playerByName: db.prepare('SELECT id FROM players WHERE lower(name) = lower(?)'),
  maxSlot: db.prepare('SELECT COALESCE(MAX(slot), -1) AS m FROM players'),
  addPlayer: db.prepare('INSERT INTO players (id, name, slot, archived, created_at) VALUES (?, ?, ?, 0, ?)'),
  renamePlayer: db.prepare('UPDATE players SET name = ? WHERE id = ?'),
  archivePlayer: db.prepare('UPDATE players SET archived = ? WHERE id = ?'),
  delPlayer: db.prepare('DELETE FROM players WHERE id = ?'),
};
const getGamesConfig = () => { const r = q.getCfg.get('games'); return r ? JSON.parse(r.value) : null; };
const resolvedGames = () => (getGamesConfig() || DEFAULT_GAMES).map(resolveGame).filter(Boolean);
const parseAvatar = s => { try { const o = JSON.parse(s || 'null'); return o && typeof o === 'object' ? o : null; } catch { return null; } };
const listPlayers = () => q.players.all().map(p => ({ id: p.id, name: p.name, slot: p.slot, archived: !!p.archived, emoji: p.emoji || '', color: p.color ?? null, avatar: parseAvatar(p.avatar) }));
const getPlayer = id => (typeof id === 'string' && q.player.get(id)) || null;

// ---------- Migrations de la liste de jeux (une seule fois chacune) ----------
// Ajoute à la liste existante les jeux passés « par défaut » après coup.
for (const id of ['perceptle', 'noillirk', 'magnitudle', 'eraly', 'drawtheplot']) {
  const key = `migr_add_${id}`;
  if (q.getCfg.get(key)) continue;
  const cfg = getGamesConfig();
  if (cfg && !cfg.some(g => g.id === id)) q.setCfg.run('games', JSON.stringify([...cfg, { id, active: true }]));
  q.setCfg.run(key, '1');
}

// ---------- Joueurs ----------
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 24);
function slugify(name) {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'joueur';
  let id = base, i = 2; while (getPlayer(id)) id = `${base}-${i++}`;
  return id;
}
function createPlayer(name, id = null) {
  const n = cleanName(name); if (!n) throw Object.assign(new Error('Nom vide'), { status: 400 });
  if (!id && q.playerByName.get(n)) throw Object.assign(new Error(`« ${n} » existe déjà`), { status: 409 });
  const pid = id && /^[a-z0-9_-]{1,40}$/i.test(id) && !getPlayer(id) ? id : slugify(n);
  q.addPlayer.run(pid, n, q.maxSlot.get().m + 1, new Date().toISOString());
  return getPlayer(pid);
}
// Reprise d'une ancienne config par variable PLAYERS="val:Val[:PIN],pips:Pips" (uniquement si la table est vide)
if (!q.players.all().length && process.env.PLAYERS) {
  for (const s of process.env.PLAYERS.split(',').map(x => x.trim()).filter(Boolean)) {
    const [id, name] = s.split(':'); try { createPlayer(name || id, id); } catch { }
  }
  console.log(`Joueurs initialisés depuis PLAYERS : ${listPlayers().map(p => p.name).join(', ')}`);
}

// ---------- Utilitaires ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const fmtLocal = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const todayLocal = () => fmtLocal(new Date());
function cleanValues(values) {
  const out = {};
  if (!values || typeof values !== 'object') return out;
  for (const [k, v] of Object.entries(values).slice(0, 80)) {
    if (!/^[a-z0-9_]{1,40}$/i.test(k)) continue;
    if (v === null || v === '') continue;
    if (v === 'X') { out[k] = 'X'; continue; }
    const n = Number(v); if (isFinite(n) && n >= 0 && n <= 1e7) out[k] = Math.round(n);
  }
  return out;
}
function writeScore(date, player, values) {
  const clean = cleanValues(values);
  if (!Object.keys(clean).length) q.del.run(date, player);
  else q.upsert.run(date, player, JSON.stringify(clean), new Date().toISOString(), null);
  broadcast();
  scheduleNotify(date, player);
  scheduleScoresBot(date, player);
  return clean;
}

// ---------- Accès (code commun facultatif) ----------
function parseCookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); }); return o; }
function bearerPlayer(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const t = auth.slice(7).trim();
  return listPlayers().find(p => safeEq(apiToken(p.id), t)) || null;
}
function hasAccess(req) {
  if (!ACCESS_CODE) return true;
  if (bearerPlayer(req)) return true;
  const c = parseCookies(req).acc; if (!c) return false;
  const [body, sig] = c.split('.'); if (!body || !sig || !safeEq(hmac(body), sig)) return false;
  const [kind, exp, codeHash] = Buffer.from(body, 'base64url').toString().split('|');
  return kind === 'acc' && +exp > Date.now() && codeHash === hmac('code:' + ACCESS_CODE).slice(0, 12); // changer le code invalide les anciens accès
}
function accessCookie(req) {
  const body = Buffer.from(`acc|${Date.now() + ACCESS_DAYS * 864e5}|${hmac('code:' + ACCESS_CODE).slice(0, 12)}`).toString('base64url');
  const secure = process.env.COOKIE_SECURE === 'true' || req.headers['x-forwarded-proto'] === 'https';
  return `acc=${body}.${hmac(body)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ACCESS_DAYS * 86400}${secure ? '; Secure' : ''}`;
}
const attempts = new Map(); // anti-bruteforce du code : 10 essais / 10 min / IP
function tooMany(ip) { const now = Date.now(), a = (attempts.get(ip) || []).filter(t => now - t < 6e5); attempts.set(ip, a); return a.length >= 10; }

// ---------- Temps réel (SSE) ----------
const clients = new Set();
let bTimer = null;
function broadcast() { clearTimeout(bTimer); bTimer = setTimeout(() => { for (const res of clients) res.write('data: change\n\n'); }, 150); }
let cTimer = null;
function broadcastChat() { clearTimeout(cTimer); cTimer = setTimeout(() => { for (const res of clients) res.write('data: chat\n\n'); }, 80); }
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

// ---------- Notifications (ntfy / Discord / Slack) ----------
const pending = new Map();
function scheduleNotify(date, player) {
  if (!NOTIFY_URL) return;
  const key = `${date}|${player}`;
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => { pending.delete(key); sendNotify(date, player).catch(e => console.error('notification :', e.message)); }, NOTIFY_DELAY));
}
async function sendNotify(date, player) {
  const games = resolvedGames();
  const docs = {}; for (const r of q.dayScores.all(date)) docs[r.player] = JSON.parse(r.data);
  if (!docs[player]) return;
  const players = listPlayers(), nameOf = id => players.find(p => p.id === id)?.name || id;
  const n = Object.keys(docs[player]).length;
  const label = date === todayLocal() ? "aujourd'hui" : `du ${date.split('-').reverse().join('/')}`;
  let msg = `${nameOf(player)} a posté ses scores ${label} (${n} jeu${n > 1 ? 'x' : ''}).`;
  const ids = Object.keys(docs);
  const r = dayResult(games, ids, docs);
  if (r.compared) {
    msg += '\n' + [...ids].sort((a, b) => r.points[b] - r.points[a]).map(id => `${nameOf(id)} ${r.points[id]} pts`).join(' · ');
    if (r.dayWinner && r.dayWinner !== 'tie') msg += ` — 🏆 ${nameOf(r.dayWinner)} en tête`;
  }
  // joueurs « habituels » (actifs ces 14 derniers jours) qui n'ont pas encore posté
  const since = fmtLocal(new Date(Date.now() - 14 * 864e5));
  const missing = q.recentPlayers.all(since).map(x => x.player).filter(id => !docs[id] && players.some(p => p.id === id && !p.archived)).map(nameOf);
  if (missing.length) msg += `\nÀ toi de jouer : ${missing.join(', ')} !`;
  if (PUBLIC_URL) msg += `\n${PUBLIC_URL}`;
  await postNotify(msg);
}
async function postNotify(msg, title = 'Duel des dles') {
  const isDiscord = /discord(app)?\.com\/api\/webhooks/.test(NOTIFY_URL);
  const isSlack = /hooks\.slack\.com/.test(NOTIFY_URL);
  const opts = isDiscord || isSlack
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(isDiscord ? { content: msg } : { text: msg }) }
    : { method: 'POST', headers: { 'Title': title, 'Tags': 'trophy', ...(PUBLIC_URL ? { 'Click': PUBLIC_URL } : {}) }, body: msg };
  const res = await fetch(NOTIFY_URL, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

// ---------- Récap hebdomadaire (lundi matin, via NOTIFY_URL) ----------
const RECAP_HOUR = +(process.env.RECAP_HOUR ?? 9);
const localParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
async function weeklyRecap(force = false) {
  if (!NOTIFY_URL) return;
  const now = new Date(), lp = localParts(now);
  if (!force && (lp.weekday !== 'Mon' || +lp.hour < RECAP_HOUR)) return;
  const end = fmtLocal(new Date(now.getTime() - 864e5));            // dimanche
  const start = fmtLocal(new Date(now.getTime() - 7 * 864e5));       // lundi précédent
  const key = `recap_${start}`;
  if (!force && q.getCfg.get(key)) return;
  const games = resolvedGames(), players = listPlayers(), nameOf = id => players.find(p => p.id === id)?.name || id;
  const byDate = {};
  for (const r of q.allScores.all()) if (r.date >= start && r.date <= end) (byDate[r.date] ||= {})[r.player] = JSON.parse(r.data);
  const pts = {}, wins = {}, days = {};
  for (const [date, docs] of Object.entries(byDate)) {
    const ids = Object.keys(docs), r = { ...dayResult(games, ids, docs), ids };
    if (!r.compared) continue;
    const c = applyCards(r, eq.playsOn.all(date)); // cartes bonus comprises
    for (const id of ids) { pts[id] = (pts[id] || 0) + c.total[id]; days[id] = (days[id] || 0) + 1; }
    if (c.winner && c.winner !== 'tie') wins[c.winner] = (wins[c.winner] || 0) + 1;
  }
  q.setCfg.run(key, '1');
  const order = Object.keys(pts).sort((a, b) => pts[b] - pts[a]);
  if (!order.length) return;
  const medals = ['🥇', '🥈', '🥉'];
  let msg = `Récap de la semaine (${start.split('-').reverse().slice(0, 2).join('/')} → ${end.split('-').reverse().slice(0, 2).join('/')})\n`;
  msg += order.map((id, i) => `${medals[i] || `${i + 1}.`} ${nameOf(id)} — ${pts[id]} pts, ${wins[id] || 0} journée${(wins[id] || 0) > 1 ? 's' : ''} gagnée${(wins[id] || 0) > 1 ? 's' : ''}, ${days[id]} j joués`).join('\n');
  msg += `\n🏆 Champion de la semaine : ${nameOf(order[0])} !`;
  if (PUBLIC_URL) msg += `\n${PUBLIC_URL}`;
  await postNotify(msg, 'Récap de la semaine');
}
setInterval(() => weeklyRecap().catch(e => console.error('récap :', e.message)), 10 * 60 * 1000);
setTimeout(() => weeklyRecap().catch(e => console.error('récap :', e.message)), 5000);

// ---------- Économie : pièces, objets, coffres, cartes et saisons ----------
const eq = {
  grant: db.prepare('INSERT OR IGNORE INTO ledger (player, delta, reason, ref, info, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  coins: db.prepare('SELECT player, COALESCE(SUM(delta), 0) AS n FROM ledger GROUP BY player'),
  coinsOf: db.prepare('SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE player = ?'),
  awards: db.prepare("SELECT player, delta, reason, ref, info FROM ledger WHERE reason IN ('week', 'month') ORDER BY id"),
  inv: db.prepare('SELECT player, item, qty FROM inventory'),
  invOf: db.prepare('SELECT item, qty FROM inventory WHERE player = ?'),
  qtyOf: db.prepare('SELECT qty FROM inventory WHERE player = ? AND item = ?'),
  addInv: db.prepare('INSERT INTO inventory (player, item, qty) VALUES (?, ?, ?) ON CONFLICT(player, item) DO UPDATE SET qty = qty + excluded.qty'),
  cleanInv: db.prepare('DELETE FROM inventory WHERE qty <= 0'),
  addChest: db.prepare('INSERT INTO chests (player, tier, source, created_at) VALUES (?, ?, ?, ?)'),
  chest: db.prepare('SELECT * FROM chests WHERE id = ?'),
  openChest: db.prepare('UPDATE chests SET opened_at = ?, result = ? WHERE id = ? AND opened_at IS NULL'),
  closedChests: db.prepare('SELECT id, player, tier, source FROM chests WHERE opened_at IS NULL ORDER BY id'),
  playsOn: db.prepare('SELECT player, card, game, target FROM card_plays WHERE date = ?'),
  playsUpTo: db.prepare('SELECT date, player, card, game, target FROM card_plays WHERE date <= ? ORDER BY date'),
  play: db.prepare('SELECT * FROM card_plays WHERE date = ? AND player = ?'),
  addPlay: db.prepare('INSERT INTO card_plays (date, player, card, game, target, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  delPlay: db.prepare('DELETE FROM card_plays WHERE date = ? AND player = ?'),
};
const nowIso = () => new Date().toISOString();
function tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
const addItem = (p, item, n = 1) => { eq.addInv.run(p, item, n); if (n < 0) eq.cleanInv.run(); };
/** Verse une récompense une seule fois (ref unique). Renvoie true si elle vient d'être versée. À appeler dans une transaction. */
function grant(ref, player, { coins = 0, chest, card, item } = {}, reason = 'bonus', info = null) {
  const r = eq.grant.run(player, coins, reason, ref, info ? JSON.stringify(info) : null, nowIso());
  if (!r.changes) return false;
  if (chest) eq.addChest.run(player, chest, reason, nowIso());
  if (card) addItem(player, card);
  if (item) addItem(player, item);
  return true;
}
const ecoErr = (msg, status = 400) => Object.assign(new Error(msg), { status });
const tomorrowLocal = () => addDays(todayLocal(), 1);

function settleEconomy() {
  const today = todayLocal();
  let start = q.getCfg.get('eco_start')?.value;
  if (!start) { start = today; q.setCfg.run('eco_start', start); }
  const games = resolvedGames(), players = listPlayers(), nameOf = id => players.find(p => p.id === id)?.name || id;
  const byDate = {};
  for (const r of q.allScores.all()) if (r.date >= start && r.date < today) (byDate[r.date] ||= {})[r.player] = JSON.parse(r.data);
  const dayOf = d => { const docs = byDate[d]; if (!docs) return null; const ids = Object.keys(docs); return { ...dayResult(games, ids, docs), ids }; };
  const playsOf = d => eq.playsOn.all(d);
  const news = [], dayNews = [];
  tx(() => {
    for (const p of players) if (!p.archived) grant(`welcome:${p.id}`, p.id, WELCOME, 'welcome');
    for (const d of Object.keys(byDate)) {
      const r = dayOf(d), c = applyCards(r, playsOf(d));
      for (const p of r.ids) grant(`day:${d}:${p}`, p, { coins: DAILY.played + (r.compared && c.winner === p ? DAILY.winner : 0) }, 'day', { won: c.winner === p });
      if (r.compared && r.ids.length >= 2 && c.winner) dayNews.push({ d, winner: c.winner, total: c.total });
    }
    const settle = (kind, key) => {
      const [a, b] = periodRange(kind, key), dates = Object.keys(byDate).filter(d => d >= a && d <= b).sort();
      for (const s of seasonStandings(dates, dayOf, playsOf)) {
        const rw = rewardFor(kind, s); if (!rw) continue;
        const item = rw.title ? `ti_champ_${key}` : null;
        if (grant(`${kind}:${key}:${s.p}`, s.p, { ...rw, item }, kind, { place: s.place, pts: s.pts, chest: rw.chest || null, title: item }) && s.place <= 3) news.push({ kind, key, s, rw, item });
      }
    };
    for (let wk = weekKey(start); weekEnd(wk) < today; wk = addDays(wk, 7)) settle('week', wk);
    for (let mk = monthKey(start); monthEnd(mk) < today; mk = monthKey(addDays(monthEnd(mk), 1))) settle('month', mk);
  });
  broadcast();
  // messages auto dans la discussion (ref unique : jamais en double, même après redémarrage)
  const frDay = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); };
  const chatFrom = q.getCfg.get('chat_start')?.value || today;
  if (!q.getCfg.get('chat_start')) q.setCfg.run('chat_start', today);
  for (const { d, winner, total } of dayNews) {
    if (d < addDays(chatFrom, -1)) continue; // pas d'historique rétroactif à la première mise en route
    const txt = winner === 'tie'
      ? `🤝 Égalité en tête le ${frDay(d)} (${Object.entries(total).filter(([, n]) => n === Math.max(...Object.values(total))).map(([p]) => nameOf(p)).join(', ')})`
      : `🏆 ${nameOf(winner)} gagne la journée du ${frDay(d)} (${total[winner]} pts)`;
    botSay(`win:${d}`, txt);
  }
  const byPeriod = {};
  for (const n of news) (byPeriod[`${n.kind}:${n.key}`] ||= []).push(n);
  for (const [ref, list] of Object.entries(byPeriod)) {
    const { kind, key } = list[0], medals = ['🥇', '🥈', '🥉'];
    const label = kind === 'week' ? `Semaine du ${frDay(key).replace(/^\S+ /, '')}` : cap1(monthName(key));
    botSay(`season:${ref}`, `🎉 ${label} terminée : ${list.sort((a, b) => a.s.place - b.s.place).map(n => `${medals[n.s.place - 1]} ${nameOf(n.s.p)} (${n.s.pts} pts)`).join(' · ')}`);
  }
  if (news.length && NOTIFY_URL) {
    const medals = ['🥇', '🥈', '🥉'];
    const lines = news.map(({ kind, key, s, rw, item }) => `${medals[s.place - 1]} ${nameOf(s.p)} (${kind === 'week' ? `semaine du ${key.split('-').reverse().slice(0, 2).join('/')}` : monthName(key)}, ${s.pts} pts) : +${rw.coins} 🪙${rw.chest ? ` + ${CHESTS[rw.chest].name.toLowerCase()}` : ''}${item ? ` + titre « ${itemById(item).name} »` : ''}`);
    postNotify(`🎁 Récompenses de saison\n${lines.join('\n')}${PUBLIC_URL ? `\n${PUBLIC_URL}/#boutique` : ''}`, 'Récompenses de saison').catch(e => console.error('notification :', e.message));
  }
}
setInterval(() => { try { settleEconomy(); } catch (e) { console.error('économie :', e.message); } }, 10 * 60 * 1000);
setTimeout(() => { try { settleEconomy(); } catch (e) { console.error('économie :', e.message); } }, 2000);

/** Partie « économie » de /api/state. viewer = joueur qui demande (voit sa propre carte posée pour demain). */
function ecoState(viewer) {
  const today = todayLocal(), tomorrow = addDays(today, 1);
  const coins = Object.fromEntries(eq.coins.all().map(r => [r.player, r.n]));
  const inventory = {}; for (const r of eq.inv.all()) (inventory[r.player] ||= {})[r.item] = r.qty;
  const chests = {}; for (const c of eq.closedChests.all()) (chests[c.player] ||= []).push({ id: c.id, tier: c.tier, source: c.source });
  const plays = eq.playsUpTo.all(today);
  const pending = {}; for (const pl of eq.playsOn.all(tomorrow)) pending[pl.player] = pl.player === viewer ? pl : { hidden: true };
  const awards = eq.awards.all().map(r => ({ player: r.player, coins: r.delta, kind: r.reason, key: r.ref.split(':')[1], ...JSON.parse(r.info || '{}') }));
  return { coins, inventory, chests, plays, pending, awards, start: q.getCfg.get('eco_start')?.value || today, shop: shopOfWeek(weekKey(today)), tomorrow };
}
function ecoPlayer(id) { const p = getPlayer(id); if (!p || p.archived) throw ecoErr('Joueur inconnu'); return p; }
const owns = (p, item) => itemById(item)?.free || (eq.qtyOf.get(p, item)?.qty || 0) > 0;

function ecoBuy(pid, item) {
  const today = todayLocal();
  let price, give;
  if (CARDS[item]) { price = CARDS[item].price; give = () => addItem(pid, item); }
  else if (item === 'chest_common') { price = CHESTS.common.price; give = () => eq.addChest.run(pid, 'common', 'shop', nowIso()); }
  else {
    if (!shopOfWeek(weekKey(today)).includes(item)) throw ecoErr('Objet pas en vente cette semaine');
    if (owns(pid, item)) throw ecoErr('Tu l\'as déjà');
    price = itemPrice(item); give = () => addItem(pid, item);
  }
  return tx(() => {
    if (eq.coinsOf.get(pid).n < price) throw ecoErr('Pas assez de pièces');
    eq.grant.run(pid, -price, 'buy', `buy:${crypto.randomUUID()}`, JSON.stringify({ item }), nowIso());
    give(); return { ok: true, price };
  });
}
function ecoOpen(pid, id) {
  const c = eq.chest.get(+id);
  if (!c || c.player !== pid) throw ecoErr('Coffre introuvable', 404);
  if (c.opened_at) throw ecoErr('Coffre déjà ouvert');
  const owned = new Set(eq.invOf.all(pid).map(r => r.item));
  const result = rollChest(c.tier, owned, n => crypto.randomInt(n));
  return tx(() => {
    if (!eq.openChest.run(nowIso(), JSON.stringify(result), c.id).changes) throw ecoErr('Coffre déjà ouvert');
    result.forEach((x, i) => {
      if (x.type === 'coins') eq.grant.run(pid, x.coins, 'chest', `chest:${c.id}:${i}`, JSON.stringify(x), nowIso());
      else addItem(pid, x.id);
    });
    return { ok: true, tier: c.tier, result };
  });
}
function ecoAvatar(pid, avatar) {
  if (!avatar || typeof avatar !== 'object') throw ecoErr('Avatar invalide');
  const clean = {};
  for (const [slot] of SLOTS) {
    const v = avatar[slot]; if (v == null || v === '') continue;
    const it = itemById(v); if (!it || it.slot !== slot) throw ecoErr('Objet inconnu');
    if (!owns(pid, v)) throw ecoErr(`Tu n'as pas « ${it.name} »`);
    clean[slot] = v;
  }
  q.setAvatar.run(JSON.stringify(clean), pid); return { ok: true, avatar: clean };
}
function ecoPlayCard(pid, { card, game, target }) {
  const def = CARDS[card]; if (!def) throw ecoErr('Carte inconnue');
  const date = tomorrowLocal();
  if (def.game && !resolvedGames().some(g => g.active && g.id === game)) throw ecoErr('Choisis un jeu');
  if (def.target) { const t = getPlayer(target); if (!t || t.archived || t.id === pid) throw ecoErr('Choisis un adversaire'); }
  return tx(() => {
    if (eq.play.get(date, pid)) throw ecoErr('Une seule carte par jour : reprends d\'abord celle que tu as posée');
    if ((eq.qtyOf.get(pid, card)?.qty || 0) < 1) throw ecoErr('Tu n\'as pas cette carte');
    addItem(pid, card, -1);
    eq.addPlay.run(date, pid, card, def.game ? game : null, def.target ? target : null, nowIso());
    return { ok: true, date };
  });
}
function ecoTakeBack(pid) {
  const date = tomorrowLocal();
  return tx(() => {
    const pl = eq.play.get(date, pid); if (!pl) throw ecoErr('Aucune carte posée pour demain');
    eq.delPlay.run(date, pid); addItem(pid, pl.card, 1); return { ok: true };
  });
}

// ---------- Discussion ----------
const cq = {
  add: db.prepare('INSERT OR IGNORE INTO chat (player, text, kind, ref, created_at) VALUES (?, ?, ?, ?, ?)'),
  latest: db.prepare('SELECT * FROM chat ORDER BY id DESC LIMIT ?'),
  before: db.prepare('SELECT * FROM chat WHERE id < ? ORDER BY id DESC LIMIT ?'),
  one: db.prepare('SELECT * FROM chat WHERE id = ?'),
  del: db.prepare('DELETE FROM chat WHERE id = ?'),
  delReacts: db.prepare('DELETE FROM chat_react WHERE msg = ?'),
  reactsFor: db.prepare('SELECT msg, player, emoji FROM chat_react WHERE msg >= ? AND msg <= ?'),
  hasReact: db.prepare('SELECT 1 FROM chat_react WHERE msg = ? AND player = ? AND emoji = ?'),
  addReact: db.prepare('INSERT OR IGNORE INTO chat_react (msg, player, emoji) VALUES (?, ?, ?)'),
  rmReact: db.prepare('DELETE FROM chat_react WHERE msg = ? AND player = ? AND emoji = ?'),
};
const REACTIONS = ['😂', '🔥', '👏', '😭', '💀', '👀'];
const CHAT_MAX = 500, CHAT_PAGE = 60, BOT_SCORES_DELAY = Number(process.env.BOT_SCORES_DELAY_MS || 60000);
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);
function botSay(ref, text) { if (cq.add.run(null, text, 'bot', ref, nowIso()).changes) broadcastChat(); }
const lastSent = new Map();
function chatPage(before) {
  const rows = before ? cq.before.all(before, CHAT_PAGE) : cq.latest.all(CHAT_PAGE);
  rows.reverse();
  const reacts = {};
  if (rows.length) for (const r of cq.reactsFor.all(rows[0].id, rows.at(-1).id)) ((reacts[r.msg] ||= {})[r.emoji] ||= []).push(r.player);
  return { messages: rows.map(r => ({ id: r.id, player: r.player, text: r.text, kind: r.kind, at: r.created_at, reactions: reacts[r.id] || {} })), more: rows.length === CHAT_PAGE };
}
function chatPost(pid, text) {
  text = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw ecoErr('Message vide');
  if ([...text].length > CHAT_MAX) throw ecoErr(`Message trop long (${CHAT_MAX} caractères max)`);
  const now = Date.now();
  if (now - (lastSent.get(pid) || 0) < 2000) throw ecoErr('Doucement… un message toutes les 2 secondes', 429);
  lastSent.set(pid, now);
  const id = Number(cq.add.run(pid, text, 'msg', null, nowIso()).lastInsertRowid);
  broadcastChat(); return { ok: true, id };
}
function chatReact(pid, id, emoji) {
  if (!REACTIONS.includes(emoji)) throw ecoErr('Réaction inconnue');
  if (!cq.one.get(Number(id))) throw ecoErr('Message introuvable', 404);
  if (cq.hasReact.get(Number(id), pid, emoji)) cq.rmReact.run(Number(id), pid, emoji); else cq.addReact.run(Number(id), pid, emoji);
  broadcastChat(); return { ok: true };
}
function chatDelete(pid, id) {
  const m = cq.one.get(Number(id));
  if (!m) throw ecoErr('Message introuvable', 404);
  if (m.player !== pid) throw ecoErr('Tu ne peux supprimer que tes messages', 403);
  tx(() => { cq.delReacts.run(m.id); cq.del.run(m.id); });
  broadcastChat(); return { ok: true };
}
// « X a posé ses scores » : une fois par joueur et par jour, un peu après la dernière saisie
const scoreBotTimers = new Map();
function scheduleScoresBot(date, player) {
  if (date !== todayLocal()) return;
  const key = `${date}|${player}`;
  clearTimeout(scoreBotTimers.get(key));
  scoreBotTimers.set(key, setTimeout(() => {
    scoreBotTimers.delete(key);
    try {
      const row = q.getScore.get(date, player), p = getPlayer(player);
      if (!row || !p) return;
      const n = Object.keys(JSON.parse(row.data)).length;
      botSay(`scores:${date}:${player}`, `📝 ${p.name} a posé ses scores (${n} jeu${n > 1 ? 'x' : ''})`);
    } catch (e) { console.error('discussion :', e.message); }
  }, BOT_SCORES_DELAY));
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' };
function send(res, status, body, headers = {}) {
  const isObj = body && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { ...SEC_HEADERS, 'Content-Type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
async function readBody(req, limit = 5e6) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('Corps trop gros'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
async function readJson(req, limit) { const t = await readBody(req, limit); try { return t ? JSON.parse(t) : {}; } catch { throw Object.assign(new Error('JSON invalide'), { status: 400 }); } }
// Fichiers versionnés : index.html et app.js pointent vers ?v=<hash> pour qu'un navigateur
// ne puisse jamais mélanger une ancienne et une nouvelle version après une mise à jour.
const VERSION = crypto.createHash('sha1').update(fs.readdirSync(PUBLIC).sort().map(f => fs.readFileSync(path.join(PUBLIC, f))).reduce((a, b) => Buffer.concat([a, b]), Buffer.alloc(0))).digest('hex').slice(0, 10);
const REWRITE = {
  '/index.html': s => s.replace(/(href|src)="\/(style\.css|app\.js)"/g, `$1="/$2?v=${VERSION}"`),
  ...Object.fromEntries(['/app.js', '/economy.js', '/avatar.js', '/xmas.js'].map(f => [f, s => s.replace(/from '\.\/(\w+)\.js'/g, `from './$1.js?v=${VERSION}'`)])),
  '/sw.js': s => s.replace(/__VERSION__/g, VERSION),
};
const memo = new Map();
function loadFile(rel) {
  if (memo.has(rel)) return memo.get(rel);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  let data = fs.readFileSync(file);
  if (REWRITE[rel]) data = Buffer.from(REWRITE[rel](data.toString('utf8')));
  const entry = { data, etag: `"${crypto.createHash('sha1').update(data).digest('base64url').slice(0, 16)}"`, ext: path.extname(file) };
  memo.set(rel, entry); return entry;
}
function serveStatic(req, res, urlPath, query) {
  let rel = decodeURIComponent(urlPath); if (rel === '/' || rel === '') rel = '/index.html';
  const f = loadFile(rel) || loadFile('/index.html');
  if (!f) return send(res, 404, 'Introuvable');
  const isHtml = f.ext === '.html';
  const cache = isHtml || rel === '/sw.js' || rel === '/manifest.webmanifest' ? 'no-cache'
    : query.has('v') ? 'public, max-age=31536000, immutable' : (f.ext === '.png' || f.ext === '.svg' ? 'public, max-age=86400' : 'no-cache');
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, { ETag: f.etag, 'Cache-Control': cache }); return res.end(); }
  send(res, 200, f.data, { 'Content-Type': MIME[f.ext] || 'application/octet-stream', 'Cache-Control': cache, ETag: f.etag });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (!p.startsWith('/api/')) return serveStatic(req, res, p, url.searchParams);
    if (p === '/api/health') return send(res, 200, { ok: true });

    if (p === '/api/unlock' && req.method === 'POST') {
      if (!ACCESS_CODE) return send(res, 200, { ok: true });
      const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
      if (tooMany(ip)) return send(res, 429, { error: "Trop d'essais, réessaie dans 10 minutes." });
      const { code } = await readJson(req, 1e4);
      if (!safeEq(String(code || '').trim().toLowerCase(), ACCESS_CODE.toLowerCase())) { attempts.get(ip).push(Date.now()); return send(res, 401, { error: 'Code incorrect' }); }
      return send(res, 200, { ok: true }, { 'Set-Cookie': accessCookie(req) });
    }
    if (p === '/api/lock' && req.method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': 'acc=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });

    if (!hasAccess(req)) return send(res, 401, { error: 'Code d\'accès requis', locked: true });
    // Protection CSRF : les requêtes qui modifient doivent venir de la même origine (ou d'un jeton Bearer)
    if (req.method !== 'GET' && !req.headers.authorization) {
      const origin = req.headers.origin; const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && new URL(origin).host !== host) return send(res, 403, { error: 'Origine refusée' });
    }

    if (p === '/api/state' && req.method === 'GET') {
      const scores = q.allScores.all().map(r => ({ date: r.date, player: r.player, ...JSON.parse(r.data) }));
      return send(res, 200, { players: listPlayers(), games: getGamesConfig(), scores, today: todayLocal(), notify: !!NOTIFY_URL, accessCode: !!ACCESS_CODE,
        eco: ecoState(String(req.headers['x-player'] || '')) });
    }
    // ----- Discussion -----
    if (p === '/api/chat' && req.method === 'GET') {
      const before = Number(url.searchParams.get('before')) || 0;
      return send(res, 200, chatPage(before));
    }
    if (p.startsWith('/api/chat')) {
      const body = await readJson(req, 2e4), pl = ecoPlayer(body.player);
      let out, m;
      if (p === '/api/chat' && req.method === 'POST') out = chatPost(pl.id, body.text);
      else if (p === '/api/chat/react' && req.method === 'POST') out = chatReact(pl.id, body.id, String(body.emoji || ''));
      else if ((m = p.match(/^\/api\/chat\/(\d+)$/)) && req.method === 'DELETE') out = chatDelete(pl.id, m[1]);
      else return send(res, 404, { error: 'Route inconnue' });
      return send(res, 200, out);
    }
    // ----- Économie -----
    if (p.startsWith('/api/eco/')) {
      const body = await readJson(req, 2e4), pl = ecoPlayer(body.player);
      let out;
      if (p === '/api/eco/buy' && req.method === 'POST') out = ecoBuy(pl.id, String(body.item || ''));
      else if (p === '/api/eco/open' && req.method === 'POST') out = ecoOpen(pl.id, body.chest);
      else if (p === '/api/eco/avatar' && req.method === 'PUT') out = ecoAvatar(pl.id, body.avatar);
      else if (p === '/api/eco/card' && req.method === 'POST') out = ecoPlayCard(pl.id, body);
      else if (p === '/api/eco/card' && req.method === 'DELETE') out = ecoTakeBack(pl.id);
      else return send(res, 404, { error: 'Route inconnue' });
      broadcast(); return send(res, 200, out);
    }
    if (p === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 5000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }

    // ----- Joueurs -----
    if (p === '/api/players' && req.method === 'POST') {
      const { name } = await readJson(req, 1e4);
      const pl = createPlayer(name); try { settleEconomy(); } catch (e) { console.error('économie :', e.message); } broadcast();
      return send(res, 201, { ok: true, player: { ...pl, archived: !!pl.archived } });
    }
    let m;
    if ((m = p.match(/^\/api\/players\/([\w-]+)$/))) {
      const pl = getPlayer(m[1]); if (!pl) return send(res, 404, { error: 'Joueur inconnu' });
      if (req.method === 'PATCH') {
        const { name, archived, emoji, color } = await readJson(req, 1e4);
        if (emoji !== undefined) q.setEmoji.run([...String(emoji || '').trim()].slice(0, 4).join('') || null, pl.id);
        if (color !== undefined) q.setColor.run(Number.isInteger(color) && color >= 0 && color < 8 ? color : null, pl.id);
        if (name !== undefined) {
          const n = cleanName(name); if (!n) return send(res, 400, { error: 'Nom vide' });
          const other = q.playerByName.get(n); if (other && other.id !== pl.id) return send(res, 409, { error: `« ${n} » existe déjà` });
          q.renamePlayer.run(n, pl.id);
        }
        if (archived !== undefined) q.archivePlayer.run(archived ? 1 : 0, pl.id);
        broadcast(); return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        if (q.countScores.get(pl.id).n > 0) return send(res, 409, { error: 'Ce joueur a des scores : archive-le plutôt.' });
        q.delPlayer.run(pl.id); for (const t of ['ledger', 'inventory', 'chests', 'card_plays', 'chat_react']) db.prepare(`DELETE FROM ${t} WHERE player = ?`).run(pl.id);
        db.prepare('DELETE FROM chat_react WHERE msg IN (SELECT id FROM chat WHERE player = ?)').run(pl.id); db.prepare('DELETE FROM chat WHERE player = ?').run(pl.id); broadcastChat();
        broadcast(); return send(res, 200, { ok: true });
      }
    }
    if ((m = p.match(/^\/api\/token\/([\w-]+)$/)) && req.method === 'GET') {
      if (!getPlayer(m[1])) return send(res, 404, { error: 'Joueur inconnu' });
      return send(res, 200, { token: apiToken(m[1]) });
    }

    // ----- Scores -----
    if ((m = p.match(/^\/api\/scores\/(\d{4}-\d{2}-\d{2})\/([\w-]+)$/)) && req.method === 'PUT') {
      if (!getPlayer(m[2])) return send(res, 404, { error: 'Joueur inconnu' });
      const { values } = await readJson(req, 1e5);
      return send(res, 200, { ok: true, values: writeScore(m[1], m[2], values) });
    }
    if (p === '/api/config' && req.method === 'PUT') {
      const { games } = await readJson(req, 2e5);
      const clean = sanitizeConfig(games); if (!clean) return send(res, 400, { error: 'Configuration invalide' });
      q.setCfg.run('games', JSON.stringify(clean)); broadcast();
      return send(res, 200, { ok: true, games: clean });
    }
    // Texte de partage : PWA (partage Android, joueur indiqué) ou raccourci iOS (jeton Bearer = joueur)
    if (p === '/api/text' && req.method === 'POST') {
      const ct = req.headers['content-type'] || '';
      const body = ct.includes('json') ? await readJson(req, 2e4) : { text: await readBody(req, 2e4) };
      const pl = bearerPlayer(req) || getPlayer(body.player);
      if (!pl) return send(res, 400, { error: 'Joueur inconnu : choisis qui tu es dans l\'app.' });
      const text = [body.title, body.text, body.url].filter(Boolean).join('\n');
      const date = DATE_RE.test(body.date || '') ? body.date : todayLocal();
      const games = resolvedGames().filter(g => g.active);
      const found = parseShare(text, games);
      if (!Object.keys(found).length) return send(res, 422, { error: 'Aucun score reconnu dans le texte.', found: {} });
      const prev = q.getScore.get(date, pl.id);
      writeScore(date, pl.id, { ...(prev ? JSON.parse(prev.data) : {}), ...found });
      const names = Object.keys(found).map(id => `${games.find(g => g.id === id).name} ${found[id]}`);
      return send(res, 200, { ok: true, date, player: pl.id, found, message: `Enregistré pour ${pl.name} : ${names.join(', ')}` });
    }
    if (p === '/api/recap' && req.method === 'POST') {
      if (!NOTIFY_URL) return send(res, 400, { error: 'NOTIFY_URL non configuré' });
      await weeklyRecap(true); return send(res, 200, { ok: true });
    }
    if (p === '/api/export' && req.method === 'GET') {
      const scores = q.allScores.all().map(r => ({ date: r.date, uid: r.player, ...JSON.parse(r.data), updatedAt: r.updated_at }));
      const eco = Object.fromEntries(['ledger', 'inventory', 'chests', 'card_plays', 'chat', 'chat_react'].map(t => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
      return send(res, 200, { exportedAt: new Date().toISOString(), players: listPlayers(), games: getGamesConfig() || DEFAULT_GAMES, scores, eco, ecoStart: q.getCfg.get('eco_start')?.value || null },
        { 'Content-Disposition': `attachment; filename="duel-dles-${todayLocal()}.json"` });
    }
    // Import d'une sauvegarde (démo Claude ou ici). Les joueurs inconnus sont créés ; les scores importés remplacent ceux du même jour/joueur.
    if (p === '/api/import' && req.method === 'POST') {
      const data = await readJson(req, 2e7);
      const list = Array.isArray(data.scores) ? data.scores : [];
      const names = Object.fromEntries((Array.isArray(data.players) ? data.players : []).map(x => [x.id, x.name]));
      const KNOWN = { val: 'Val', pips: 'Pips' };
      let n = 0, created = [];
      db.exec('BEGIN');
      try {
        for (const s of list) {
          const pid = s?.uid ?? s?.player;
          if (!s || !DATE_RE.test(s.date || '') || typeof pid !== 'string' || !/^[\w-]{1,40}$/.test(pid)) continue;
          if (!getPlayer(pid)) { const nm = names[pid] || KNOWN[pid] || pid; try { createPlayer(q.playerByName.get(cleanName(nm)) ? `${nm} (${pid})` : nm, pid); created.push(nm); } catch { continue; } }
          const { date, uid, player: _p, updatedAt, ...values } = s;
          const clean = cleanValues(values);
          if (!Object.keys(clean).length) continue;
          q.upsert.run(date, pid, JSON.stringify(clean), updatedAt || new Date().toISOString(), null); n++;
        }
        const cfg = sanitizeConfig(data.games);
        if (cfg && cfg.length && data.replaceGames !== false) q.setCfg.run('games', JSON.stringify(cfg));
        // économie et avatars (sauvegarde faite ici) : remplacent l'état actuel
        if (data.eco && typeof data.eco === 'object') {
          const COLS = { ledger: ['player', 'delta', 'reason', 'ref', 'info', 'created_at'], inventory: ['player', 'item', 'qty'],
            chests: ['id', 'player', 'tier', 'source', 'created_at', 'opened_at', 'result'], card_plays: ['date', 'player', 'card', 'game', 'target', 'created_at'],
            chat: ['id', 'player', 'text', 'kind', 'ref', 'created_at'], chat_react: ['msg', 'player', 'emoji'] };
          for (const [t, cols] of Object.entries(COLS)) {
            if (!Array.isArray(data.eco[t])) continue;
            db.exec(`DELETE FROM ${t}`);
            const ins = db.prepare(`INSERT OR IGNORE INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
            for (const row of data.eco[t]) if (row && typeof row === 'object') ins.run(...cols.map(c => row[c] ?? null));
          }
          if (DATE_RE.test(data.ecoStart || '')) q.setCfg.run('eco_start', data.ecoStart);
        }
        for (const pl of Array.isArray(data.players) ? data.players : []) if (pl?.avatar && getPlayer(pl.id)) q.setAvatar.run(JSON.stringify(pl.avatar), pl.id);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      broadcast();
      return send(res, 200, { ok: true, imported: n, createdPlayers: created });
    }
    return send(res, 404, { error: 'Route inconnue' });
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Erreur serveur' });
    if (!e.status) console.error(e);
  }
});

server.listen(PORT, () => console.log(`Duel des dles → http://localhost:${PORT}  (${listPlayers().length} joueur(s)${ACCESS_CODE ? ', code d\'accès actif' : ', accès libre'}${NOTIFY_URL ? ', notifications actives' : ''})`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
