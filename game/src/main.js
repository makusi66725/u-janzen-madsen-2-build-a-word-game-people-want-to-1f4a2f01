// ROOTFORGE — boot, rendering and input. The rules live in engine.js;
// this file only paints the game state and wires up clicks and keys.
//
// ?seed=N fixes the deal. ?shot=start|play|end (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import {
  BEST_KEY,
  GAME_SECONDS,
  createGame,
  startGame,
  toggleTile,
  clearSelection,
  forge,
  useHint,
  tick,
  formatTime,
  heatName,
} from './engine.js';
import { stageShot } from './shots.js';
import { ROOT_MAP } from './roots.js';

const MEANINGS = Object.fromEntries(Object.values(ROOT_MAP).map((r) => [r.id, r.meaning]));

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const $ = (id) => document.getElementById(id);
const els = {
  title: $('screen-title'),
  play: $('screen-play'),
  over: $('screen-over'),
  bestTitle: $('best-title'),
  bestOver: $('best-over'),
  finalScore: $('final-score'),
  finalWords: $('final-words'),
  score: $('stat-score'),
  streak: $('stat-streak'),
  heat: $('stat-heat'),
  sparks: $('stat-sparks'),
  timer: $('stat-timer'),
  tiles: $('tiles'),
  message: $('message'),
  hintClue: $('hint-clue'),
  log: $('forged-log'),
  forgeBtn: $('btn-forge'),
  clearBtn: $('btn-clear'),
  hintBtn: $('btn-hint'),
  startBtn: $('btn-start'),
  againBtn: $('btn-again'),
  howtoBtn: $('btn-howto'),
  resumeBtn: $('btn-resume'),
  status: $('status'),
};

let game;
let paused = false;
let audioCtx = null;

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best then lasts this visit only.
  }
}

/** Tiny WebAudio beeps only — no audio files, and silence never breaks play. */
function beep(freq, ms = 90, type = 'sine', gain = 0.05) {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.value = gain;
    osc.connect(amp);
    amp.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + ms / 1000);
  } catch {
    // No audio available: the game plays on silently.
  }
}

function announce(message) {
  els.status.textContent = message;
}

function render() {
  // Screens. The title panel doubles as the how-to overlay while paused.
  els.title.classList.toggle('hidden', !(game.screen === 'title' || paused));
  els.play.classList.toggle('hidden', game.screen !== 'play' || paused);
  els.over.classList.toggle('hidden', game.screen !== 'over');
  els.resumeBtn.classList.toggle('hidden', !paused);

  // Title + game-over numbers.
  els.bestTitle.textContent = game.best;
  els.finalScore.textContent = game.score;
  els.finalWords.textContent = game.forged.length;
  els.bestOver.textContent = game.best;

  // Dashboard.
  els.score.textContent = game.score;
  els.streak.textContent = game.streak;
  els.heat.textContent = `${heatName(game.heat)} · Lv ${game.heat}`;
  els.heat.classList.toggle('hot', game.heat >= 2);
  els.heat.classList.toggle('blazing', game.heat >= 3);
  els.sparks.textContent = '✦'.repeat(game.sparks);
  els.timer.textContent = formatTime(game.timeLeft);
  els.timer.classList.toggle('low', game.timeLeft <= 10 && game.screen === 'play');

  // Tiles.
  els.tiles.innerHTML = '';
  game.tiles.forEach((tile, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tile';
    btn.dataset.index = String(i);
    if (game.selected.includes(i)) btn.classList.add('selected');
    if (tile.golden) btn.classList.add('golden');
    const order = game.selected.indexOf(i);
    btn.innerHTML = `<span class="tile-root">${tile.id}</span>`
      + `<span class="tile-meaning">${tile.golden ? '✦ golden · ' : ''}${rootMeaning(tile.id)}</span>`
      + (order !== -1 ? `<span class="tile-order">${order + 1}</span>` : '');
    btn.setAttribute('aria-label', `Root ${tile.id}, meaning ${rootMeaning(tile.id)}${tile.golden ? ', golden root' : ''}`);
    btn.addEventListener('click', () => onTile(i));
    els.tiles.appendChild(btn);
  });

  // Buttons.
  els.forgeBtn.disabled = game.selected.length < 2 || game.screen !== 'play';
  els.forgeBtn.textContent = game.selected.length === 3 ? 'Forge ⚒ Epic' : 'Forge ⚒';
  els.clearBtn.disabled = game.selected.length === 0;
  els.hintBtn.disabled = game.hints <= 0 || game.screen !== 'play';
  els.hintBtn.textContent = `Hint (${game.hints})`;

  // Message + hint clue.
  els.message.textContent = game.message;
  els.message.className = `message ${game.messageKind}`;
  els.hintClue.textContent = game.hintClue ? `Clue: ${game.hintClue}` : '';

  // Forged-words log.
  els.log.innerHTML = '';
  if (game.forged.length === 0) {
    const li = document.createElement('li');
    li.className = 'log-empty';
    li.textContent = 'No words forged yet — pick two roots and press Forge.';
    els.log.appendChild(li);
  } else {
    for (const entry of game.forged) {
      const li = document.createElement('li');
      li.innerHTML = `<strong>${entry.word}</strong> <span class="log-points">+${entry.points}</span>`
        + (entry.epic ? ' <span class="tag">EPIC</span>' : '')
        + (entry.golden ? ' <span class="tag gold">GOLDEN ×2</span>' : '')
        + `<span class="log-def">${entry.def}</span>`;
      els.log.appendChild(li);
    }
  }
}

function rootMeaning(id) {
  return MEANINGS[id] ?? '';
}

function onTile(index) {
  if (game.screen !== 'play' || game.over || paused) return;
  toggleTile(game, index);
  render();
}

function onForge() {
  if (game.screen !== 'play' || game.over || paused) return;
  const result = forge(game);
  if (result.ok) {
    beep(result.epic ? 1046 : 880, 120);
    if (result.golden) setTimeout(() => beep(1318, 120), 90);
    announce(`${result.entry.word} forged for ${result.points} points.`);
  } else if (result.reason === 'fizzle') {
    beep(160, 200, 'sawtooth', 0.04);
    els.tiles.classList.add('shake');
    setTimeout(() => els.tiles.classList.remove('shake'), 450);
    announce('No such word. The forge fizzles.');
  }
  if (game.over) onGameOver();
  render();
}

function onHint() {
  if (game.screen !== 'play' || game.over || paused) return;
  const clue = useHint(game);
  if (clue) {
    beep(660, 80);
    announce(`Hint: ${clue}.`);
  }
  render();
}

function onGameOver() {
  // Compare against the stored best, not game.best: engine endGame() already
  // copies the score into game.best in memory, so comparing against it here
  // would never save. The stored value is the source of truth.
  if (game.score > readBest()) {
    game.best = game.score;
    saveBest(game.best);
  }
  beep(392, 200);
  setTimeout(() => beep(262, 300), 180);
  announce(`Game over. Score ${game.score}. Best ${game.best}.`);
}

function onStart() {
  paused = false;
  startGame(game);
  announce('Playing. Forge words from the roots before the clock runs out.');
  render();
}

function onHowto() {
  if (game.screen !== 'play' || game.over) return;
  paused = true;
  render();
}

function onResume() {
  paused = false;
  render();
}

els.startBtn.addEventListener('click', onStart);
els.againBtn.addEventListener('click', onStart);
els.forgeBtn.addEventListener('click', onForge);
els.clearBtn.addEventListener('click', () => { clearSelection(game); render(); });
els.hintBtn.addEventListener('click', onHint);
els.howtoBtn.addEventListener('click', onHowto);
els.resumeBtn.addEventListener('click', onResume);

document.addEventListener('keydown', (event) => {
  if (shot) return; // staged scenes take no input
  if (event.key >= '1' && event.key <= '6') {
    const index = Number(event.key) - 1;
    if (index < game.tiles.length) onTile(index);
  } else if (event.key === 'Enter') {
    if (game.screen === 'title') onStart();
    else if (game.screen === 'over') onStart();
    else onForge();
  } else if (event.key === 'Backspace') {
    clearSelection(game);
    render();
  } else if (event.key === 'h' || event.key === 'H') {
    onHint();
  } else if (event.key === 'r' || event.key === 'R') {
    if (game.screen === 'play' || game.screen === 'over') onStart();
  }
});

// Clock: one tick a second while playing and not paused.
setInterval(() => {
  if (shot || paused || game.screen !== 'play' || game.over) return;
  const ended = tick(game);
  if (ended) onGameOver();
  render();
}, 1000);

if (shot) {
  // Deterministic scene: stage it, paint it twice, flag readiness.
  game = stageShot(shot, seed);
  game.best = readBest();
  let painted = 0;
  const paint = () => {
    render();
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  };
  requestAnimationFrame(paint);
} else {
  game = createGame(seed);
  game.best = readBest();
  game.message = 'Press Start — the forge is hot and the roots are waiting.';
  render();
}
