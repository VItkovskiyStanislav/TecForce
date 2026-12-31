#!/usr/bin/env node
// server.js — мини-сервер рейтинга без внешних зависимостей (Node.js 16+).
// Запуск:  node server.js  (по умолчанию порт 8080, можно PORT=3000 node server.js)
// Отдаёт index.html, questions.csv и другие файлы из своей папки,
// а рейтинг читает/пишет в ratings.json:
//   GET  /api/ratings  -> весь рейтинг
//   POST /api/ratings  -> {name, correct, total, pct}; сохраняется ЛУЧШИЙ результат

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'ratings.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
};

function readRatings(cb) {
  fs.readFile(DATA_FILE, 'utf8', (err, raw) => {
    if (err) return cb({});
    let data;
    try { data = JSON.parse(raw); } catch (e) { data = {}; }
    cb(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
  });
}

function writeRatings(data, cb) {
  fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), cb);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

  if (url.pathname === '/api/ratings' || url.pathname === '/ratings.php') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

    if (req.method === 'GET') {
      return readRatings(data => res.end(JSON.stringify(data)));
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        let input;
        try { input = JSON.parse(body); } catch (e) { res.statusCode = 400; return res.end('{"error":"bad json"}'); }
        if (!input || typeof input.name !== 'string' || !Number.isFinite(+input.correct) || !Number.isFinite(+input.total)) {
          res.statusCode = 400; return res.end('{"error":"bad request"}');
        }
        const entry = {
          name: String(input.name).trim().slice(0, 60),
          correct: Math.round(+input.correct),
          total: Math.min(200, Math.max(1, Math.round(+input.total))),
          pct: Math.round(+input.pct),
          date: new Date().toISOString()
        };
        readRatings(data => {
          const key = entry.name.toLowerCase();
          const old = data[key];
          const isBest = !old || entry.pct > old.pct || (entry.pct === old.pct && entry.correct > old.correct);
          if (isBest) data[key] = entry;
          writeRatings(data, err => {
            if (err) { res.statusCode = 500; return res.end('{"error":"write failed"}'); }
            res.end(JSON.stringify(data));
          });
        });
      });
      return;
    }
    res.statusCode = 405;
    return res.end('{"error":"method not allowed"}');
  }

  // статические файлы
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(ROOT, path.normalize(rel).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    res.end(buf);
  });
});

server.listen(PORT, () => console.log('Тест-сервер запущен: http://localhost:' + PORT));
