#!/usr/bin/env node
// ============================================================
// server.js — мини-сервер для теста без внешних зависимостей (Node.js 16+)
// ------------------------------------------------------------
// ЗА ЧТО ОТВЕЧАЕТ ЭТОТ ФАЙЛ:
//   1. Отдаёт статические файлы приложения: index.html, questions.csv и т. д.
//   2. Хранит рейтинг в файле ratings.json рядом с сервером:
//        GET  /api/ratings — отдаёт весь рейтинг;
//        POST /api/ratings — принимает {name, correct, total, pct}
//                            и сохраняет ЛУЧШИЙ результат участника.
// ЗАПУСК:  node server.js          (порт по умолчанию 8080)
//          PORT=3000 node server.js  (другой порт — через переменную окружения)
// В index.html при этом варианте константа API_URL должна быть '/api/ratings'.
// ============================================================

const http = require('http'); // встроенный модуль: HTTP-сервер
const fs = require('fs');     // встроенный модуль: чтение/запись файлов
const path = require('path'); // встроенный модуль: работа с путями

// --- НАСТРОЙКИ СЕРВЕРА ---
const PORT = process.env.PORT || 8080;           // порт: из окружения или 8080
const ROOT = __dirname;                          // корень: папка, где лежит server.js
const DATA_FILE = path.join(ROOT, 'ratings.json'); // файл-хранилище рейтинга

// --- ТАБЛИЦА MIME-ТИПОВ ---
// По расширению файла сервер сообщает браузеру, что за файл он отдаёт.
// Без правильного Content-Type браузер не отобразит страницу и CSV.
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
};

// ============================================================
// ЧТЕНИЕ И ЗАПИСЬ РЕЙТИНГА
// ============================================================
// readRatings(cb) — асинхронно читает ratings.json и передаёт результат в callback.
// Любая проблема (нет файла, битый JSON, не объект) = пустой рейтинг {}.
function readRatings(cb) {
  fs.readFile(DATA_FILE, 'utf8', (err, raw) => {
    if (err) return cb({});
    let data;
    try { data = JSON.parse(raw); } catch (e) { data = {}; }
    cb(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
  });
}

// writeRatings(data, cb) — сохраняет рейтинг в файл с отступами (для читаемости).
function writeRatings(data, cb) {
  fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), cb);
}

// ============================================================
// СОЗДАНИЕ HTTP-СЕРВЕРА
// ============================================================
const server = http.createServer((req, res) => {
  // Разбираем адрес запроса: путь и параметры.
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

  // ------------------------------------------------------------
  // ЧАСТЬ 1: API РЕЙТИНГА (/api/ratings или /ratings.php)
  // Второй адрес оставлен для совместимости: если API_URL не поменяли
  // в index.html, сервер всё равно ответит корректно.
  // ------------------------------------------------------------
  if (url.pathname === '/api/ratings' || url.pathname === '/ratings.php') {
    // Заголовки ответа: JSON и CORS (запросы с любых доменов).
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    // OPTIONS — предварительный запрос браузера перед POST; отвечаем «можно» без тела.
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

    // GET: отдаём весь рейтинг из файла.
    if (req.method === 'GET') {
      return readRatings(data => res.end(JSON.stringify(data)));
    }

    // POST: принимаем результат попытки и сохраняем лучший.
    if (req.method === 'POST') {
      let body = '';
      // Читаем тело запроса по частям; если пришло больше 10 КБ — обрываем
      // соединение: это защита от мусорных/вредоносных запросов.
      req.on('data', c => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        // Разбираем JSON из тела. Битый JSON — ошибка 400.
        let input;
        try { input = JSON.parse(body); } catch (e) { res.statusCode = 400; return res.end('{"error":"bad json"}'); }
        // Валидация полей: имя — строка, correct и total — конечные числа.
        if (!input || typeof input.name !== 'string' || !Number.isFinite(+input.correct) || !Number.isFinite(+input.total)) {
          res.statusCode = 400; return res.end('{"error":"bad request"}');
        }
        // Нормализация: имя до 60 символов, числа — целые, total в границах 1..200.
        const entry = {
          name: String(input.name).trim().slice(0, 60),
          correct: Math.round(+input.correct),
          total: Math.min(200, Math.max(1, Math.round(+input.total))),
          pct: Math.round(+input.pct),
          date: new Date().toISOString()
        };
        // Читаем текущий рейтинг и решаем, лучше ли новая попытка прежней.
        readRatings(data => {
          const key = entry.name.toLowerCase(); // «Иван» и «иван» — один участник
          const old = data[key];
          const isBest = !old || entry.pct > old.pct || (entry.pct === old.pct && entry.correct > old.correct);
          if (isBest) data[key] = entry;
          // Записываем обновлённый рейтинг; в ответ отдаём уже обновлённые данные.
          writeRatings(data, err => {
            if (err) { res.statusCode = 500; return res.end('{"error":"write failed"}'); }
            res.end(JSON.stringify(data));
          });
        });
      });
      return;
    }
    // Другие методы для API не поддерживаются.
    res.statusCode = 405;
    return res.end('{"error":"method not allowed"}');
  }

  // ------------------------------------------------------------
  // ЧАСТЬ 2: РАЗДАЧА СТАТИЧЕСКИХ ФАЙЛОВ (index.html, questions.csv, ...)
  // ------------------------------------------------------------
  let rel = decodeURIComponent(url.pathname); // декодируем %20 и т. п.
  if (rel === '/') rel = '/index.html';       // корень сайта = главная страница
  // Собираем полный путь и вычищаем попытки выйти за пределы папки (../..).
  const file = path.join(ROOT, path.normalize(rel).replace(/^(\.\.[\/\\])+/, ''));
  // Защита: если итоговый путь всё же вне корня — отказ (403).
  if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end('Forbidden'); }
  // Читаем файл с диска и отдаём его с нужным Content-Type.
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    res.end(buf);
  });
});

// --- СТАРТ СЕРВЕРА ---
server.listen(PORT, () => console.log('Тест-сервер запущен: http://localhost:' + PORT));
