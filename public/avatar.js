// Avatars SVG dessinés : une tête ronde à la couleur du joueur + des couches d'objets (voir ITEMS dans economy.js).
// viewBox 100×100 : tête centrée en (50, 56), rayon 30 ; yeux vers y = 52 ; bouche vers y = 68.
import { DEFAULT_AVATAR, itemById } from './economy.js';

const INK = '#1b1f27';
const eyePair = f => f(39) + f(61);

// ---------- Fonds (dessinés dans le disque, avant la tête) ----------
const BG = {
  bg_plain: () => `<circle cx="50" cy="50" r="48" fill="#232833"/>`,
  bg_dots: () => `<circle cx="50" cy="50" r="48" fill="#232833"/>${[[22, 24], [78, 22], [15, 55], [84, 60], [30, 86], [72, 88], [50, 12]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#3a4150"/>`).join('')}`,
  bg_snow: () => `<circle cx="50" cy="50" r="48" fill="#1d3150"/>${[[20, 22], [80, 26], [14, 50], [86, 52], [28, 80], [70, 84], [48, 10], [62, 16], [36, 14]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${1.6 + (i % 3)}" fill="#fff" opacity=".85"/>`).join('')}`,
  bg_ocean: () => `<circle cx="50" cy="50" r="48" fill="#123a52"/><path d="M2 66 q12 -8 24 0 t24 0 t24 0 t24 0 V100 H2z" fill="#1c5c7d"/><path d="M2 78 q12 -8 24 0 t24 0 t24 0 t24 0 V100 H2z" fill="#2a7ea6"/>`,
  bg_stars: () => `<circle cx="50" cy="50" r="48" fill="#141634"/>${[[20, 22, 4], [80, 24, 3], [14, 56, 2.5], [86, 58, 3.5], [30, 84, 2.5], [74, 86, 3], [50, 10, 3]].map(([x, y, s]) => star(x, y, s, '#ffd75e')).join('')}`,
  bg_sunset: () => `<defs><linearGradient id="AVsun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2a6b"/><stop offset=".55" stop-color="#e0605e"/><stop offset="1" stop-color="#f6b44a"/></linearGradient></defs><circle cx="50" cy="50" r="48" fill="url(#AVsun)"/>`,
  bg_flames: () => `<circle cx="50" cy="50" r="48" fill="#2a1410"/><path d="M6 100 C8 78 18 80 16 62 C26 72 28 58 26 46 C38 58 40 70 40 74 C44 60 50 54 50 40 C60 54 58 66 62 72 C64 62 70 56 74 46 C76 60 84 66 84 62 C88 76 94 80 94 100Z" fill="#e8562d"/><path d="M14 100 C16 86 24 84 24 74 C32 82 34 76 36 70 C42 80 46 82 50 64 C56 78 60 80 64 72 C66 80 72 82 76 74 C78 84 86 88 86 100Z" fill="#f5b041"/>`,
  bg_rainbow: () => `<circle cx="50" cy="50" r="48" fill="#1b2433"/>${['#e5483f', '#f39c34', '#f5d13d', '#4cbf5a', '#3f8be5', '#8a5ce6'].map((c, i) => `<path d="M${4 + i * 5} 92 A${46 - i * 5} ${46 - i * 5} 0 0 1 ${96 - i * 5} 92" fill="none" stroke="${c}" stroke-width="5"/>`).join('')}`,
  bg_galaxy: () => `<defs><radialGradient id="AVgal" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="#c86bff"/><stop offset=".35" stop-color="#4a2a9b"/><stop offset="1" stop-color="#090a1f"/></radialGradient></defs><circle cx="50" cy="50" r="48" fill="url(#AVgal)"/><ellipse cx="50" cy="50" rx="44" ry="12" transform="rotate(-25 50 50)" fill="none" stroke="#f0d0ff" stroke-opacity=".35" stroke-width="3"/>${[[18, 30], [82, 20], [76, 78], [24, 76], [58, 14], [88, 46]].map(([x, y]) => star(x, y, 2.6, '#fff')).join('')}`,
};
function star(x, y, s, fill) {
  let d = '';
  for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.42 : s, a = i * Math.PI / 5 - Math.PI / 2; d += `${i ? 'L' : 'M'}${(x + Math.cos(a) * r).toFixed(1)} ${(y + Math.sin(a) * r).toFixed(1)}`; }
  return `<path d="${d}Z" fill="${fill}"/>`;
}

// ---------- Yeux ----------
const EYES = {
  eyes_dot: () => eyePair(x => `<circle cx="${x}" cy="52" r="3.2" fill="${INK}"/>`),
  eyes_round: () => eyePair(x => `<circle cx="${x}" cy="52" r="6" fill="#fff"/><circle cx="${x + 1}" cy="53" r="3" fill="${INK}"/>`),
  eyes_happy: () => eyePair(x => `<path d="M${x - 5} 54 q5 -7 10 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`),
  eyes_sleepy: () => eyePair(x => `<path d="M${x - 5} 52 q5 5 10 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`),
  eyes_wink: () => `<circle cx="39" cy="52" r="6" fill="#fff"/><circle cx="40" cy="53" r="3" fill="${INK}"/><path d="M56 53 q5 -6 10 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`,
  eyes_angry: () => eyePair(x => `<circle cx="${x}" cy="53" r="5" fill="#fff"/><circle cx="${x}" cy="54" r="2.6" fill="${INK}"/>`) + `<path d="M32 45 L45 49 M68 45 L55 49" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`,
  eyes_star: () => eyePair(x => star(x, 52, 6.5, '#ffd75e')),
  eyes_laser: () => eyePair(x => `<circle cx="${x}" cy="52" r="6" fill="#ff3b3b"/><circle cx="${x}" cy="52" r="2.5" fill="#fff"/>`) + `<path d="M61 52 L100 46 M61 52 L100 58" stroke="#ff3b3b" stroke-opacity=".55" stroke-width="2"/>`,
};

// ---------- Bouches ----------
const MOUTH = {
  mouth_smile: () => `<path d="M42 67 q8 7 16 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`,
  mouth_grin: () => `<path d="M39 65 h22 q-2 11 -11 11 q-9 0 -11 -11z" fill="${INK}"/><path d="M42 66 h16 v3 h-16z" fill="#fff"/>`,
  mouth_o: () => `<ellipse cx="50" cy="69" rx="4.5" ry="5.5" fill="${INK}"/>`,
  mouth_flat: () => `<path d="M43 69 h14" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`,
  mouth_tongue: () => `<path d="M41 66 q9 7 18 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M49 70 q0 8 5 8 q5 0 4 -8z" fill="#ef6b8a"/>`,
  mouth_vampire: () => `<path d="M40 66 q10 6 20 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M43 67.5 l2 6 l2 -5z M53 69 l2 5 l2 -6.5z" fill="#fff"/>`,
};

// ---------- Visage ----------
const FACE = {
  fc_blush: () => `<ellipse cx="33" cy="62" rx="5" ry="3" fill="#ff7a8a" opacity=".6"/><ellipse cx="67" cy="62" rx="5" ry="3" fill="#ff7a8a" opacity=".6"/>`,
  fc_freckles: () => [[33, 60], [36, 63], [30, 63], [64, 60], [67, 63], [70, 60]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.1" fill="#7a4a2a" opacity=".7"/>`).join(''),
  fc_mustache: () => `<path d="M50 63 c-4 -3 -10 -4 -14 0 c3 1 6 3 9 2 c2 0 4 -1 5 -2 c1 1 3 2 5 2 c3 1 6 -1 9 -2 c-4 -4 -10 -3 -14 0z" fill="#4a3020"/>`,
  fc_beard: () => `<path d="M24 58 C26 84 40 90 50 90 C60 90 74 84 76 58 C70 70 62 74 50 74 C38 74 30 70 24 58Z" fill="#5a3a22"/>`,
  fc_mask: () => `<path d="M24 48 C30 42 44 44 50 47 C56 44 70 42 76 48 C76 56 70 59 62 58 C56 57 53 54 50 54 C47 54 44 57 38 58 C30 59 24 56 24 48Z" fill="#c0392b"/>`,
  fc_clown: () => `<circle cx="50" cy="60" r="5.5" fill="#e5302a"/><circle cx="48" cy="58" r="1.6" fill="#fff" opacity=".7"/>`,
};

// ---------- Lunettes ----------
const GLASSES = {
  gl_round: () => `<circle cx="39" cy="52" r="8" fill="none" stroke="${INK}" stroke-width="2.5"/><circle cx="61" cy="52" r="8" fill="none" stroke="${INK}" stroke-width="2.5"/><path d="M47 52 h6 M31 51 l-8 -2 M69 51 l8 -2" stroke="${INK}" stroke-width="2.5"/>`,
  gl_sun: () => `<path d="M28 47 h19 v4 q0 9 -9.5 9 q-9.5 0 -9.5 -9z M53 47 h19 v4 q0 9 -9.5 9 q-9.5 0 -9.5 -9z" fill="${INK}"/><path d="M47 49 h6 M28 48 l-6 -1 M72 48 l6 -1" stroke="${INK}" stroke-width="2.5"/><path d="M32 50 l4 -2" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/>`,
  gl_monocle: () => `<circle cx="61" cy="52" r="8.5" fill="#bfe3ff" fill-opacity=".25" stroke="#d9b44a" stroke-width="2.5"/><path d="M68 58 q6 10 2 22" fill="none" stroke="#d9b44a" stroke-width="1.5"/>`,
  gl_heart: () => eyePair(x => `<path d="M${x} 59 l-8 -8 a4.5 4.5 0 0 1 8 -5 a4.5 4.5 0 0 1 8 5z" fill="#ff4d7a" stroke="#c2185b" stroke-width="1.5"/>`) + `<path d="M47 50 h6" stroke="#c2185b" stroke-width="2"/>`,
  gl_3d: () => `<rect x="28" y="45" width="19" height="13" rx="2" fill="#e53935" fill-opacity=".75" stroke="#f5f5f5" stroke-width="2"/><rect x="53" y="45" width="19" height="13" rx="2" fill="#1e88e5" fill-opacity=".75" stroke="#f5f5f5" stroke-width="2"/><path d="M47 50 h6" stroke="#f5f5f5" stroke-width="2"/>`,
  gl_pixel: () => `<path d="M26 46 h48 v4 h-4 v4 h-4 v4 h-8 v-4 h-4 v-4 h-8 v4 h-4 v4 h-8 v-4 h-4 v-4 h-4z" fill="${INK}"/><path d="M34 50 h4 v4 h-4z M58 50 h4 v4 h-4z" fill="#fff"/>`,
  gl_cyber: () => `<defs><linearGradient id="AVcy" x1="0" x2="1"><stop offset="0" stop-color="#00e5ff"/><stop offset="1" stop-color="#d500f9"/></linearGradient></defs><path d="M22 46 q28 -6 56 0 l-2 10 q-26 6 -52 0z" fill="url(#AVcy)" opacity=".9"/><path d="M26 50 h48" stroke="#fff" stroke-opacity=".6" stroke-width="1.5"/>`,
};

// ---------- Chapeaux ----------
const HAT = {
  hat_cap: c => `<path d="M22 38 a28 20 0 0 1 56 0z" fill="#3f8be5"/><path d="M50 38 h34 q2 4 -2 6 h-32z" fill="#2c6cc0"/><circle cx="50" cy="18" r="3" fill="#2c6cc0"/>`,
  hat_beanie: () => `<path d="M21 40 a29 26 0 0 1 58 0z" fill="#d55181"/><rect x="19" y="36" width="62" height="9" rx="4" fill="#b13c66"/><circle cx="50" cy="13" r="6" fill="#f1f1f1"/>`,
  hat_party: () => `<path d="M50 4 L64 36 H36Z" fill="#f5d13d"/><path d="M45 15 l9 3 M41 25 l15 4" stroke="#e5483f" stroke-width="3"/><circle cx="50" cy="5" r="4" fill="#e5483f"/>`,
  hat_chef: () => `<rect x="32" y="26" width="36" height="12" fill="#f4f4f4" stroke="#d6d6d6"/><path d="M30 28 c-10 -2 -10 -18 2 -18 c2 -10 16 -10 18 -4 c4 -8 18 -6 18 4 c12 0 12 16 2 18z" fill="#fff" stroke="#d6d6d6"/>`,
  hat_santa: () => `<path d="M24 38 C26 18 46 8 62 12 C74 15 80 26 84 40 L78 42 C74 30 70 26 64 26 C66 30 70 34 76 38Z" fill="#e5302a"/><path d="M22 34 h56 a4 4 0 0 1 0 9 h-56 a4 4 0 0 1 0 -9z" fill="#f4f4f4"/><circle cx="80" cy="42" r="6" fill="#f4f4f4"/>`,
  hat_tophat: () => `<rect x="20" y="33" width="60" height="7" rx="3" fill="#1b1f27"/><rect x="32" y="4" width="36" height="31" rx="2" fill="#262b36"/><rect x="32" y="26" width="36" height="6" fill="#c0392b"/>`,
  hat_cowboy: () => `<path d="M8 38 q42 14 84 0 q-6 8 -42 10 q-36 -2 -42 -10z" fill="#9c6b3d"/><path d="M28 38 C28 18 36 14 42 18 C46 14 54 14 58 18 C64 14 72 18 72 38Z" fill="#b07d4a"/><path d="M28 32 h44 v5 h-44z" fill="#6d4524"/>`,
  hat_horns: () => `<path d="M30 34 C20 28 16 16 22 6 C24 18 30 24 38 27Z" fill="#c62828"/><path d="M70 34 C80 28 84 16 78 6 C76 18 70 24 62 27Z" fill="#c62828"/>`,
  hat_viking: () => `<path d="M24 40 a26 24 0 0 1 52 0z" fill="#9aa3b5"/><path d="M24 40 h52 v5 h-52z" fill="#7a8396"/><path d="M48 16 h4 v24 h-4z" fill="#7a8396"/><path d="M25 34 C14 30 8 18 12 6 C16 18 22 22 30 26Z" fill="#f2e6c9"/><path d="M75 34 C86 30 92 18 88 6 C84 18 78 22 70 26Z" fill="#f2e6c9"/>${[32, 44, 56, 68].map(x => `<circle cx="${x}" cy="42.5" r="1.4" fill="#5d6577"/>`).join('')}`,
  hat_crown: () => `<path d="M26 38 L24 14 L37 26 L50 8 L63 26 L76 14 L74 38Z" fill="#f5c542" stroke="#c99a1d" stroke-width="2" stroke-linejoin="round"/><circle cx="50" cy="30" r="3.5" fill="#e5302a"/><circle cx="36" cy="32" r="2.5" fill="#3f8be5"/><circle cx="64" cy="32" r="2.5" fill="#3f8be5"/>`,
  hat_halo: () => `<ellipse cx="50" cy="16" rx="22" ry="6" fill="none" stroke="#ffe27a" stroke-width="4"/><ellipse cx="50" cy="16" rx="22" ry="6" fill="none" stroke="#fff6c9" stroke-width="1.5"/>`,
  hat_wizard: () => `<path d="M50 0 L72 36 H28Z" fill="#4a2a9b"/><path d="M16 38 q34 -8 68 0 q-34 8 -68 0z" fill="#3a1f7d"/>${star(46, 20, 4, '#ffd75e')}${star(58, 28, 2.6, '#ffd75e')}`,
  hat_unicorn: () => `<defs><linearGradient id="AVuni" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd1f0"/><stop offset=".5" stop-color="#c9b3ff"/><stop offset="1" stop-color="#9ee7ff"/></linearGradient></defs><path d="M43 32 L50 0 L57 32Z" fill="url(#AVuni)" stroke="#fff" stroke-width="1.5"/><path d="M45 24 l10 -3 M46 16 l8 -3 M47 9 l6 -2" stroke="#fff" stroke-width="1.5"/>${star(32, 22, 3, '#ffd1f0')}${star(70, 18, 3, '#9ee7ff')}`,
};

// ---------- Cadres (par-dessus tout) ----------
const FRAME = {
  fr_basic: c => `<circle cx="50" cy="50" r="47" fill="none" stroke="${c}" stroke-width="3"/>`,
  fr_dashed: c => `<circle cx="50" cy="50" r="47" fill="none" stroke="${c}" stroke-width="3" stroke-dasharray="6 5"/>`,
  fr_silver: () => `<circle cx="50" cy="50" r="46.5" fill="none" stroke="#cfd6e2" stroke-width="5"/><circle cx="50" cy="50" r="46.5" fill="none" stroke="#8d96a8" stroke-width="1"/>`,
  fr_gold: () => `<defs><linearGradient id="AVgold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1a8"/><stop offset=".5" stop-color="#e5b53b"/><stop offset="1" stop-color="#a8761a"/></linearGradient></defs><circle cx="50" cy="50" r="46" fill="none" stroke="url(#AVgold)" stroke-width="6"/>`,
  fr_neon: () => `<circle cx="50" cy="50" r="46" fill="none" stroke="#00e5ff" stroke-width="6" opacity=".35"/><circle cx="50" cy="50" r="46" fill="none" stroke="#7ff6ff" stroke-width="2.5"/>`,
  fr_laurel: () => {
    let s = '';
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
      const a = (200 + i * 20) * Math.PI / 180, x = 50 + side * Math.cos(a) * -44, y = 50 - Math.sin(a) * 44;
      s += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="6" ry="2.8" fill="${i % 2 ? '#e5b53b' : '#c99a1d'}" transform="rotate(${(side * (i * 20 + 70)).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
    }
    return `<circle cx="50" cy="50" r="47" fill="none" stroke="#e5b53b" stroke-width="1.5"/>${s}`;
  },
};

const LAYERS = { bg: BG, eyes: EYES, mouth: MOUTH, face: FACE, glasses: GLASSES, hat: HAT, frame: FRAME };
let uid = 0;
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = v => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };

/** Spécification complète (valeurs par défaut pour les emplacements vides obligatoires). */
export const fullSpec = spec => ({ ...DEFAULT_AVATAR, ...(spec || {}) });
/** Chaîne SVG de l'avatar. color = couleur du joueur (#rrggbb). */
export function avatarSVG(spec, color = '#6b7280', size = 64) {
  const s = fullSpec(spec), draw = slot => { const f = LAYERS[slot]?.[s[slot]]; return f ? f(color) : ''; };
  return (`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" class="avatar">` +
    `<defs><clipPath id="AVclip"><circle cx="50" cy="50" r="48"/></clipPath></defs>` +
    `<g clip-path="url(#AVclip)">${draw('bg')}</g>` +
    `<circle cx="50" cy="58" r="30" fill="${shade(color, 0.72)}"/><circle cx="50" cy="56" r="30" fill="${color}"/>` +
    `<ellipse cx="41" cy="42" rx="9" ry="5" fill="#fff" opacity=".18"/>` +
    draw('face') + draw('eyes') + draw('mouth') + draw('glasses') + draw('hat') + draw('frame') + `</svg>`
    ).replace(/\bAV([a-z]+)\b/g, `AV$1${++uid}`); // identifiants uniques : plusieurs avatars sur la page
}
/** Élément DOM (span contenant le SVG). */
export function avatarEl(spec, color, size = 40, extraClass = '') {
  const s = document.createElement('span'); s.className = 'av ' + extraClass; s.innerHTML = avatarSVG(spec, color, size); return s;
}
/** Image chargée (pour dessiner sur un canvas). */
export function avatarImage(spec, color, size = 128) {
  return new Promise(res => {
    const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(avatarSVG(spec, color, size));
  });
}
/** Aperçu d'un objet seul (sur une tête neutre). */
export function itemPreview(id, color = '#6b7280', size = 56) {
  const it = itemById(id); if (!it) return '';
  if (it.slot === 'title') return '';
  return avatarSVG({ [it.slot]: id }, color, size);
}
