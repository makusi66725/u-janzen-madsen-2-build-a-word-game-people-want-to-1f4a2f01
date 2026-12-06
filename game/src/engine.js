// ROOTFORGE core rules — pure logic, no DOM. main.js renders this state;
// shots.js stages deterministic scenes by driving these same functions.
import { ROOTS, ROOT_MAP, DICTIONARY } from './roots.js';

export const HAND_SIZE = 6;
export const GAME_SECONDS = 90;
export const FIZZLE_PENALTY_SECONDS = 5;
export const HINTS_PER_GAME = 3;
export const SPARKS = 3;
export const HEAT_WORDS_PER_LEVEL = 5;
export const MAX_HEAT = 3;
export const BEST_KEY = 'rootforge.best.v1';

/** Small deterministic RNG (mulberry32) so a seed replays the same game. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(rng, items) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}

/** Dictionary indexed by the exact root sequence, so any selection order matches. */
const DICT_BY_PARTS = new Map();
for (const entry of DICTIONARY) DICT_BY_PARTS.set(entry.roots.join('|'), entry);

/** All orderings of a small array (2 or 3 tiles). */
function permutations(items) {
  if (items.length <= 1) return [items.slice()];
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const rest = items.slice(0, i).concat(items.slice(i + 1));
    for (const tail of permutations(rest)) out.push([items[i], ...tail]);
  }
  return out;
}

/**
 * The dictionary word formed by `rootIds` in any order, or null.
 * A word only counts when its roots concatenate to it exactly.
 */
export function wordForRoots(rootIds) {
  if (rootIds.length < 2 || rootIds.length > 3) return null;
  for (const order of permutations(rootIds)) {
    const found = DICT_BY_PARTS.get(order.join('|'));
    if (found) return found;
  }
  return null;
}

/** Every dictionary entry whose roots are all present in `handIds` (a multiset check). */
export function forgeableFrom(handIds) {
  const counts = new Map();
  for (const id of handIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  return DICTIONARY.filter((entry) => {
    const need = new Map();
    for (const id of entry.roots) need.set(id, (need.get(id) ?? 0) + 1);
    for (const [id, n] of need) if ((counts.get(id) ?? 0) < n) return false;
    return true;
  });
}

export function createGame(seed) {
  const rng = mulberry32(seed);
  // One Golden Root per game: a tier-1 root, so it can actually be dealt.
  const goldenRoot = pick(rng, ROOTS.filter((r) => r.tier === 1)).id;
  return {
    rng,
    seed,
    screen: 'title', // title | play | over
    score: 0,
    streak: 0,
    forged: [], // { word, def, points, epic, golden }
    heat: 1,
    hints: HINTS_PER_GAME,
    sparks: SPARKS,
    timeLeft: GAME_SECONDS,
    tiles: [], // { id, golden } — ids are root ids
    selected: [], // tile indexes into tiles
    message: '',
    messageKind: '', // '' | 'good' | 'bad' | 'info'
    goldenRoot,
    over: false,
    hintClue: '',
    best: 0,
  };
}

/** Roots a heat level may draw as filler: higher heat lets rarer roots in. */
function fillerPool(heat) {
  return ROOTS.filter((r) => r.tier <= heat + 1);
}

/** Deal `count` fresh roots not already in the hand (and not in `exclude`). */
function drawRoots(game, count, exclude = new Set()) {
  const inHand = new Set(game.tiles.map((t) => t.id));
  const pool = shuffle(game.rng, fillerPool(game.heat)).filter(
    (r) => !inHand.has(r.id) && !exclude.has(r.id),
  );
  const drawn = [];
  for (const root of pool) {
    if (drawn.length >= count) break;
    drawn.push({ id: root.id, golden: root.id === game.goldenRoot });
    inHand.add(root.id);
  }
  return drawn;
}

/**
 * Guarantee the hand always holds at least one forgeable word: pick a
 * 2-root entry that shares a root with a tile already in hand, and swap
 * one other tile for its missing half.
 */
function ensureForgeable(game) {
  if (forgeableFrom(game.tiles.map((t) => t.id)).length > 0) return;
  const handIds = game.tiles.map((t) => t.id);
  const candidates = DICTIONARY.filter(
    (e) => e.roots.length === 2 && handIds.includes(e.roots[0]) && !handIds.includes(e.roots[1]),
  );
  if (candidates.length === 0) return;
  const entry = pick(game.rng, candidates);
  const swapIndex = game.tiles.findIndex((t) => t.id !== entry.roots[0]);
  if (swapIndex === -1) return;
  game.tiles[swapIndex] = { id: entry.roots[1], golden: entry.roots[1] === game.goldenRoot };
}

/** Deal a fresh hand of 6 tiles built around one real word. */
export function dealHand(game) {
  // Seed word: prefer entries whose roots fit the current heat.
  const seedPool = DICTIONARY.filter((e) => e.roots.every((id) => (ROOT_MAP[id]?.tier ?? 1) <= game.heat + 1));
  const seedWord = pick(game.rng, seedPool.length > 0 ? seedPool : DICTIONARY);
  game.tiles = seedWord.roots.map((id) => ({ id, golden: id === game.goldenRoot }));
  game.tiles.push(...drawRoots(game, HAND_SIZE - game.tiles.length));
  ensureForgeable(game);
  game.selected = [];
}

/** Start (or restart) a game: fresh score, clock, hints and hand. */
export function startGame(game) {
  game.score = 0;
  game.streak = 0;
  game.forged = [];
  game.heat = 1;
  game.hints = HINTS_PER_GAME;
  game.sparks = SPARKS;
  game.timeLeft = GAME_SECONDS;
  game.selected = [];
  game.message = 'Forge a word from the roots below.';
  game.messageKind = 'info';
  game.hintClue = '';
  game.over = false;
  game.screen = 'play';
  dealHand(game);
}

export function toggleTile(game, index) {
  if (game.screen !== 'play' || game.over) return;
  const at = game.selected.indexOf(index);
  if (at !== -1) game.selected.splice(at, 1);
  else if (game.selected.length < 3) game.selected.push(index);
}

export function clearSelection(game) {
  game.selected = [];
}

export function scoreFor(word, epic, streakAfter, golden) {
  const multiplier = Math.min(2, 1 + 0.1 * streakAfter);
  const base = 10 * word.length + (epic ? 25 : 0);
  return Math.round(base * multiplier * (golden ? 2 : 1));
}

/**
 * Forge the selected tiles. Returns { ok, entry?, points?, reason? }.
 * Success: points, streak +1, word logged, used tiles replaced.
 * Fizzle: streak resets, −5 seconds, tiles stay.
 */
export function forge(game) {
  if (game.screen !== 'play' || game.over) return { ok: false, reason: 'not-playing' };
  if (game.selected.length < 2) return { ok: false, reason: 'need-two' };
  const rootIds = game.selected.map((i) => game.tiles[i].id);
  const entry = wordForRoots(rootIds);
  if (!entry) {
    game.streak = 0;
    game.timeLeft = Math.max(0, game.timeLeft - FIZZLE_PENALTY_SECONDS);
    game.message = `No such word — the forge fizzles! −${FIZZLE_PENALTY_SECONDS}s.`;
    game.messageKind = 'bad';
    game.selected = [];
    if (game.timeLeft === 0) endGame(game);
    return { ok: false, reason: 'fizzle' };
  }
  const epic = game.selected.length === 3;
  const golden = game.selected.some((i) => game.tiles[i].golden);
  game.streak += 1;
  const points = scoreFor(entry.word, epic, game.streak, golden);
  game.score += points;
  const forgedCount = game.forged.length + 1;
  game.forged.unshift({ word: entry.word, def: entry.def, points, epic, golden });
  game.heat = Math.min(MAX_HEAT, 1 + Math.floor(forgedCount / HEAT_WORDS_PER_LEVEL));
  // Replace the used tiles with fresh roots.
  const used = new Set(game.selected);
  const kept = game.tiles.filter((_, i) => !used.has(i));
  game.tiles = kept;
  game.tiles.push(...drawRoots(game, HAND_SIZE - kept.length));
  game.selected = [];
  ensureForgeable(game);
  game.message = epic
    ? `EPIC FORGE! ${entry.word} — +${points} points.`
    : `${entry.word} forged! +${points} points.`;
  game.messageKind = 'good';
  return { ok: true, entry, points, epic, golden };
}

/** Reveal a meaning-combination clue for one forgeable word in the hand. */
export function useHint(game) {
  if (game.screen !== 'play' || game.over) return null;
  if (game.hints <= 0) return null;
  const options = forgeableFrom(game.tiles.map((t) => t.id));
  if (options.length === 0) return null;
  const entry = pick(game.rng, options);
  game.hints -= 1;
  game.hintClue = entry.roots.map((id) => ROOT_MAP[id].meaning).join(' + ');
  game.message = `Hint: try ${game.hintClue}.`;
  game.messageKind = 'info';
  return game.hintClue;
}

/** One second of clock. Returns true when the game just ended. */
export function tick(game) {
  if (game.screen !== 'play' || game.over) return false;
  game.timeLeft -= 1;
  if (game.timeLeft <= 0) {
    game.timeLeft = 0;
    endGame(game);
    return true;
  }
  return false;
}

export function endGame(game) {
  game.over = true;
  game.screen = 'over';
  game.selected = [];
  if (game.score > game.best) game.best = game.score;
  game.message = '';
  game.messageKind = '';
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function heatName(heat) {
  return ['Cold Forge', 'Warm Forge', 'Blazing Forge'][heat - 1] ?? 'Forge';
}
