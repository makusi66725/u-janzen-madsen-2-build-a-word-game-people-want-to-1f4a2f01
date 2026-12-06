import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 8080);
const GAME_DIR = fileURLToPath(new URL('./game', import.meta.url));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const server = createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const relPath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
  const safePath = normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = join(GAME_DIR, safePath);

  if (!fullPath.startsWith(GAME_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const info = await stat(fullPath);
    const target = info.isDirectory() ? join(fullPath, 'index.html') : fullPath;
    const data = await readFile(target);
    const mime = MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`ROOTFORGE running at http://127.0.0.1:${PORT}`);
});
