// Deterministic screenshot scenes behind ?shot=start|play|end&seed=N.
// Each scene plays the real rules forward from a fresh seeded game (the
// autopilot forges real dictionary words from the dealt tiles), so the
// frame is what a short game really looks like and the same seed always
// gives the same frame.
import { createGame, startGame, forgeableFrom, forge, endGame } from './engine.js';

/** Forge one real word from the current hand, using the real rules. */
function autoForgeOnce(game) {
  const options = forgeableFrom(game.tiles.map((t) => t.id));
  if (options.length === 0) return false;
  const entry = options[0];
  // Select the tiles that make up the word (first match wins: deterministic).
  const used = new Set();
  const indexes = [];
  for (const id of entry.roots) {
    const idx = game.tiles.findIndex((t, i) => t.id === id && !used.has(i));
    if (idx === -1) return false;
    used.add(idx);
    indexes.push(idx);
  }
  game.selected = indexes;
  const result = forge(game);
  return result.ok;
}

/**
 * Stage the named scene and return the game in that state.
 * start: the title screen. play: mid-game with >= 2 words forged and a
 * score. end: the game-over screen with a final score.
 */
export function stageShot(name, seed) {
  const game = createGame(seed);
  game.best = 0;
  if (name !== 'play' && name !== 'end') {
    game.screen = 'title';
    return game;
  }
  startGame(game);
  const target = name === 'end' ? 6 : 2;
  let guard = 0;
  while (game.forged.length < target && guard < 60) {
    guard += 1;
    if (!autoForgeOnce(game)) break;
  }
  if (name === 'end') {
    // A hurried player who forged six words, then ran the clock out.
    game.timeLeft = 0;
    endGame(game);
  }
  return game;
}
