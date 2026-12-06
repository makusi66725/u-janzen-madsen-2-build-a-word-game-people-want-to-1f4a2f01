// ROOTFORGE — hand-in for "Build a Word Game People Want to Play".
// This entrypoint gathers the game and its screenshots into the output
// directory and asks the kit's dossier builder to describe them.
// It runs under Node 22 with no build step: `node main.ts`.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

// Where the finished hand-in goes. The kit's default is /output.
const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The dossier caps the kit hands out for this bounty: how much text, how
// many screenshots and how big the game folder may be.
const dossierCaps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(source: string, target: string): void {
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
}

function stageGameAndShots(): void {
  const gameFrom = join(here, 'game');
  if (!existsSync(gameFrom)) {
    throw new Error('ROOTFORGE: game/ is missing, nothing to hand in');
  }
  copyTree(gameFrom, join(outDir, 'game'));

  const shotsFrom = join(here, 'screenshots');
  if (existsSync(shotsFrom)) {
    copyTree(shotsFrom, join(outDir, 'screenshots'));
  }
}

console.log('ROOTFORGE: handing in game/ and screenshots/ for u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01');

mkdirSync(outDir, { recursive: true });
stageGameAndShots();

try {
  const dossier = buildDossier(outDir, dossierCaps);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  console.log(`ROOTFORGE: dossier written to ${join(outDir, 'dossier.json')}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`ROOTFORGE dossier build failed: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
