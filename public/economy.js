// Saisons, pièces, objets d'avatar, coffres et cartes bonus.
// Module partagé : utilisé par le navigateur (app.js) ET par le serveur (server.js). Aucune dépendance au DOM.
import { pointsForRank } from './games.js';

// ================= Raretés =================
export const RARITIES = {
  common: { name: 'Commune', color: '#9aa3b5', price: 50, dup: 15 },
  rare: { name: 'Rare', color: '#3f8be5', price: 150, dup: 40 },
  epic: { name: 'Épique', color: '#a66bf0', price: 400, dup: 100 },
  legendary: { name: 'Légendaire', color: '#e5b53b', price: null, dup: 250 },
};

// ================= Objets d'avatar =================
// slot : bg (fond), eyes, mouth, face, glasses, hat, frame, title. free = possédé d'office.
export const SLOTS = [
  ['hat', 'Chapeau'], ['glasses', 'Lunettes'], ['face', 'Visage'], ['eyes', 'Yeux'], ['mouth', 'Bouche'], ['bg', 'Fond'], ['frame', 'Cadre'], ['title', 'Titre'],
];
const I = (id, slot, name, rarity, extra = {}) => [id, { id, slot, name, rarity, ...extra }];
export const ITEMS = Object.fromEntries([
  // gratuits
  I('eyes_dot', 'eyes', 'Points', 'common', { free: true }), I('eyes_round', 'eyes', 'Ronds', 'common', { free: true }),
  I('eyes_happy', 'eyes', 'Rieurs', 'common', { free: true }), I('eyes_sleepy', 'eyes', 'Endormis', 'common', { free: true }),
  I('mouth_smile', 'mouth', 'Sourire', 'common', { free: true }), I('mouth_grin', 'mouth', 'Grand sourire', 'common', { free: true }),
  I('mouth_o', 'mouth', 'Étonné', 'common', { free: true }), I('mouth_flat', 'mouth', 'Blasé', 'common', { free: true }),
  I('bg_plain', 'bg', 'Uni', 'common', { free: true }), I('bg_dots', 'bg', 'Pois', 'common', { free: true }),
  // chapeaux
  I('hat_cap', 'hat', 'Casquette', 'common'), I('hat_beanie', 'hat', 'Bonnet', 'common'), I('hat_party', 'hat', 'Chapeau de fête', 'common'),
  I('hat_chef', 'hat', 'Toque', 'common'), I('hat_santa', 'hat', 'Bonnet de Noël', 'rare'), I('hat_tophat', 'hat', 'Haut-de-forme', 'rare'),
  I('hat_cowboy', 'hat', 'Chapeau de cowboy', 'rare'), I('hat_horns', 'hat', 'Cornes', 'rare'), I('hat_viking', 'hat', 'Casque viking', 'epic'),
  I('hat_crown', 'hat', 'Couronne', 'epic'), I('hat_halo', 'hat', 'Auréole', 'epic'), I('hat_wizard', 'hat', 'Chapeau de sorcier', 'epic'),
  I('hat_unicorn', 'hat', 'Corne de licorne', 'legendary'),
  // lunettes
  I('gl_round', 'glasses', 'Lunettes rondes', 'common'), I('gl_sun', 'glasses', 'Lunettes de soleil', 'common'), I('gl_monocle', 'glasses', 'Monocle', 'rare'),
  I('gl_heart', 'glasses', 'Lunettes cœur', 'rare'), I('gl_3d', 'glasses', 'Lunettes 3D', 'rare'), I('gl_pixel', 'glasses', 'Lunettes pixel', 'epic'),
  I('gl_cyber', 'glasses', 'Visière cyber', 'legendary'),
  // visage
  I('fc_blush', 'face', 'Joues roses', 'common'), I('fc_freckles', 'face', 'Taches de rousseur', 'common'), I('fc_mustache', 'face', 'Moustache', 'common'),
  I('fc_beard', 'face', 'Barbe', 'rare'), I('fc_mask', 'face', 'Masque de héros', 'rare'), I('fc_clown', 'face', 'Nez de clown', 'rare'),
  // yeux et bouches à gagner
  I('eyes_wink', 'eyes', 'Clin d\'œil', 'common'), I('eyes_angry', 'eyes', 'Déterminés', 'common'), I('eyes_star', 'eyes', 'Étoiles', 'rare'),
  I('eyes_laser', 'eyes', 'Laser', 'epic'), I('mouth_tongue', 'mouth', 'Langue', 'common'), I('mouth_vampire', 'mouth', 'Crocs', 'rare'),
  // fonds
  I('bg_snow', 'bg', 'Neige', 'common'), I('bg_ocean', 'bg', 'Vagues', 'common'), I('bg_stars', 'bg', 'Étoiles', 'rare'),
  I('bg_sunset', 'bg', 'Coucher de soleil', 'rare'), I('bg_flames', 'bg', 'Flammes', 'epic'), I('bg_rainbow', 'bg', 'Arc-en-ciel', 'epic'),
  I('bg_galaxy', 'bg', 'Galaxie', 'legendary'),
  // cadres
  I('fr_basic', 'frame', 'Liseré', 'common'), I('fr_dashed', 'frame', 'Pointillés', 'common'), I('fr_silver', 'frame', 'Argent', 'rare'),
  I('fr_gold', 'frame', 'Or', 'epic'), I('fr_neon', 'frame', 'Néon', 'epic'), I('fr_laurel', 'frame', 'Lauriers', 'legendary'),
  // titres
  I('ti_rookie', 'title', 'Petit nouveau', 'common'), I('ti_brain', 'title', 'Cerveau', 'common'), I('ti_lucky', 'title', 'Chanceux', 'common'),
  I('ti_chill', 'title', 'Zen', 'common'), I('ti_sniper', 'title', 'Le Sniper', 'rare'), I('ti_boss', 'title', 'Le Boss', 'rare'),
  I('ti_legend', 'title', 'Légende', 'epic'), I('ti_goat', 'title', 'GOAT', 'legendary'),
]);
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** Objet par id, y compris les titres de champion du mois (« ti_champ_2026-12 »). */
export function itemById(id) {
  if (ITEMS[id]) return ITEMS[id];
  const m = /^ti_champ_(\d{4})-(\d{2})$/.exec(id || '');
  if (m) return { id, slot: 'title', name: `Champion de ${MONTHS[+m[2] - 1]} ${m[1]}`, rarity: 'legendary', unique: true };
  return null;
}
export const DEFAULT_AVATAR = { eyes: 'eyes_round', mouth: 'mouth_smile', bg: 'bg_plain' };

// ================= Cartes =================
// target : la carte vise un autre joueur ; game : la carte vise un jeu.
export const CARDS = {
  c_double: { id: 'c_double', ic: '🃏', name: 'Double', game: true, price: 80, desc: 'Un jeu choisi : tes points de place comptent double.' },
  c_allin: { id: 'c_allin', ic: '⚡', name: 'Tout ou rien', game: true, price: 100, desc: 'Un jeu choisi : 1re place = points ×3, sinon 0 point sur ce jeu.' },
  c_duel: { id: 'c_duel', ic: '🎯', name: 'Duel', game: true, target: true, price: 90, desc: 'Un joueur et un jeu : si tu le bats, tu lui prends 5 pts ; sinon il te les prend.' },
  c_freeze: { id: 'c_freeze', ic: '❄️', name: 'Gel', target: true, price: 120, desc: 'Un joueur : ses points sur son meilleur jeu du jour sont divisés par 2.' },
  c_shield: { id: 'c_shield', ic: '🛡️', name: 'Bouclier', price: 60, desc: 'Le Gel et le Duel posés contre toi ce jour-là n\'ont aucun effet.' },
  c_joker: { id: 'c_joker', ic: '🎲', name: 'Joker', game: true, price: 70, desc: 'Un jeu choisi : tu comptes une place plus haut.' },
};

/** Effet des cartes posées pour une journée.
 *  day = résultat de dayResult ; plays = [{ player, card, game, target }].
 *  Renvoie { bonus: {p: n}, total: {p: n}, winner, details: [{ ...play, deltas: {p: n}, note }] }. */
export function applyCards(day, plays = []) {
  const ids = day.ids || Object.keys(day.points || {});
  const bonus = Object.fromEntries(ids.map(p => [p, 0]));
  const details = [];
  const shielded = new Set(plays.filter(x => x.card === 'c_shield' && ids.includes(x.player)).map(x => x.player));
  const blocked = new Set();
  const rankOf = (g, p) => day.ranks?.[g]?.[p] || null;
  for (const play of plays) {
    const { player: p, card, game: g, target: t } = play;
    const deltas = {}; let note = '';
    const add = (who, n) => { if (!n) return; deltas[who] = (deltas[who] || 0) + n; };
    if (!ids.includes(p) || !day.compared) note = 'sans effet (pas de duel ce jour-là)';
    else if (card === 'c_double' || card === 'c_allin' || card === 'c_joker') {
      const r = rankOf(g, p);
      if (!r) note = 'sans effet (jeu non comparé)';
      else if (card === 'c_double') add(p, pointsForRank(r));
      else if (card === 'c_allin') add(p, r === 1 ? 2 * pointsForRank(1) : -pointsForRank(r));
      else if (r > 1) add(p, pointsForRank(r - 1) - pointsForRank(r));
      else note = 'déjà 1er';
    } else if (card === 'c_duel') {
      const rp = rankOf(g, p), rt = rankOf(g, t);
      if (!rp || !rt) note = 'sans effet (jeu non joué par les deux)';
      else if (shielded.has(t)) { note = 'bloqué par un bouclier'; blocked.add(t); }
      else if (rp < rt) { add(p, 5); add(t, -5); }
      else if (rt < rp) { add(p, -5); add(t, 5); }
      else note = 'égalité';
    } else if (card === 'c_freeze') {
      const best = Math.max(0, ...Object.keys(day.ranks || {}).map(gid => rankOf(gid, t) ? pointsForRank(rankOf(gid, t)) : 0));
      if (!ids.includes(t) || !best) note = 'sans effet (cible absente)';
      else if (shielded.has(t)) { note = 'bloqué par un bouclier'; blocked.add(t); }
      else add(t, -Math.floor(best / 2));
    } else if (card === 'c_shield') note = '';
    for (const [who, n] of Object.entries(deltas)) if (who in bonus) bonus[who] += n;
    details.push({ ...play, deltas, note });
  }
  for (const d of details) if (d.card === 'c_shield' && !d.note) d.note = blocked.has(d.player) ? 'a bloqué une attaque' : 'aucune attaque à bloquer';
  const total = Object.fromEntries(ids.map(p => [p, Math.max(0, (day.points?.[p] || 0) + bonus[p])]));
  let winner = null;
  if (day.compared && ids.length) {
    const max = Math.max(...ids.map(p => total[p])); const lead = ids.filter(p => total[p] === max);
    winner = lead.length === 1 ? lead[0] : 'tie';
  }
  return { bonus, total, winner, details };
}

// ================= Saisons =================
const D = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = dt => dt.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const weekKey = s => addDays(s, -((D(s).getUTCDay() + 6) % 7));       // lundi de la semaine
export const monthKey = s => s.slice(0, 7);
export const weekEnd = wk => addDays(wk, 6);
export const monthEnd = mk => { const [y, m] = mk.split('-').map(Number); return iso(new Date(Date.UTC(y, m, 0))); };
export const periodRange = (kind, key) => kind === 'week' ? [key, weekEnd(key)] : [key + '-01', monthEnd(key)];
export const periodKey = (kind, date) => kind === 'week' ? weekKey(date) : monthKey(date);
export const monthName = mk => `${MONTHS[+mk.slice(5) - 1]} ${mk.slice(0, 4)}`;

/** Classement d'une saison. dayFn(date) → dayResult (avec ids) ; playsFn(date) → cartes du jour.
 *  Renvoie [{ p, pts, raw, bonus, days, wins, place }], trié. */
export function seasonStandings(dates, dayFn, playsFn = () => []) {
  const st = {};
  for (const d of dates) {
    const r = dayFn(d); if (!r || !r.compared) continue;
    const c = applyCards(r, playsFn(d));
    for (const p of r.ids) {
      const s = st[p] ||= { p, pts: 0, raw: 0, bonus: 0, days: 0, wins: 0 };
      s.pts += c.total[p]; s.raw += r.points[p]; s.bonus += c.total[p] - r.points[p]; s.days++;
      if (c.winner === p) s.wins++;
    }
  }
  const list = Object.values(st).sort((a, b) => b.pts - a.pts || b.wins - a.wins || b.days - a.days);
  list.forEach((s, i) => { const prev = list[i - 1]; s.place = prev && prev.pts === s.pts && prev.wins === s.wins && prev.days === s.days ? prev.place : i + 1; });
  return list;
}

// ================= Récompenses =================
export const DAILY = { played: 10, winner: 15 };
export const REWARDS = {
  week: { podium: [{ coins: 100, chest: 'rare' }, { coins: 60, chest: 'common' }, { coins: 40, chest: 'common' }], rest: { coins: 20, minDays: 3 } },
  month: { podium: [{ coins: 300, chest: 'epic', title: true }, { coins: 150, chest: 'rare' }, { coins: 100, chest: 'rare' }], rest: { coins: 50, minDays: 7 } },
};
export const WELCOME = { coins: 100, chest: 'common', card: 'c_double' };
/** Récompense d'un joueur classé (null si rien). */
export function rewardFor(kind, s) {
  const R = REWARDS[kind];
  if (s.place <= 3) return R.podium[s.place - 1];
  return s.days >= R.rest.minDays ? { coins: R.rest.coins } : null;
}

// ================= Coffres =================
export const CHESTS = {
  common: { name: 'Coffre commun', ic: '🎁', odds: { common: 70, rare: 25, epic: 5, legendary: 0 }, price: 80 },
  rare: { name: 'Coffre rare', ic: '💎', odds: { common: 30, rare: 50, epic: 17, legendary: 3 } },
  epic: { name: 'Coffre épique', ic: '👑', odds: { common: 0, rare: 40, epic: 45, legendary: 15 } },
};
export const CHEST_DRAWS = 3;
const COINS_BY_RARITY = { common: 20, rare: 50, epic: 120, legendary: 300 };
/** Tire le contenu d'un coffre. rnd(n) → entier aléatoire dans [0, n). owned = Set des objets déjà possédés.
 *  Renvoie [{ type: 'item'|'card'|'coins', id?, rarity, coins?, dup? }]. */
export function rollChest(tier, owned, rnd) {
  const odds = CHESTS[tier].odds, out = [], have = new Set(owned);
  for (let i = 0; i < CHEST_DRAWS; i++) {
    let x = rnd(100), rarity = 'common';
    for (const [r, w] of Object.entries(odds)) { if (x < w) { rarity = r; break; } x -= w; }
    const kind = rnd(100);
    if (kind < 65) {
      const pool = Object.values(ITEMS).filter(it => !it.free && it.rarity === rarity && !have.has(it.id));
      if (pool.length) { const it = pool[rnd(pool.length)]; have.add(it.id); out.push({ type: 'item', id: it.id, rarity }); }
      else { const all = Object.values(ITEMS).filter(it => !it.free && it.rarity === rarity); const it = all[rnd(all.length)];
        out.push({ type: 'coins', rarity, coins: RARITIES[rarity].dup, dup: it?.id }); }
    } else if (kind < 90) {
      const ids = Object.keys(CARDS); out.push({ type: 'card', id: ids[rnd(ids.length)], rarity });
    } else out.push({ type: 'coins', rarity, coins: COINS_BY_RARITY[rarity] });
  }
  return out;
}

// ================= Boutique de la semaine =================
function seeded(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return n => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) % n; }; }
/** 6 objets en vente cette semaine : 3 communs, 2 rares, 1 épique (même liste pour tout le monde). */
export function shopOfWeek(wk) {
  const rnd = seeded('shop' + wk), out = [];
  for (const [rarity, n] of [['common', 3], ['rare', 2], ['epic', 1]]) {
    const pool = Object.values(ITEMS).filter(it => !it.free && it.rarity === rarity);
    for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(rnd(pool.length), 1)[0].id);
  }
  return out;
}
export const itemPrice = id => RARITIES[itemById(id)?.rarity]?.price ?? null;
