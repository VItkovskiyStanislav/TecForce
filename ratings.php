<?php
// ============================================================
// ratings.php — мини-сервер рейтинга для теста (вариант для PHP-хостинга)
// ------------------------------------------------------------
// ЗА ЧТО ОТВЕЧАЕТ ЭТОТ ФАЙЛ:
//   GET  — отдаёт весь рейтинг из файла ratings.json.
//          Формат ответа: { "имя в нижнем регистре": {name, correct, total, pct, date}, ... }
//   POST — принимает JSON {name, correct, total, pct} и сохраняет для участника ЛУЧШИЙ
//          результат: по проценту, а при равном проценте — по числу правильных ответов.
//          Худшая попытка участника в таблицу не попадает.
// ТРЕБОВАНИЯ:
//   - на хостинге должен работать PHP;
//   - файл ratings.json должен быть доступен скрипту на запись
//     (права файла 664/666 либо право записи на папку).
// Клиент (index.html) обращается сюда через константу API_URL = 'ratings.php'.
// ============================================================

// --- ЗАГОЛОВКИ ОТВЕТА ---
// Отдаём JSON в UTF-8 и разрешаем запросы с любых доменов (CORS),
// чтобы страница теста могла обращаться к этому файлу, даже когда она
// открыта с другого адреса (например, с GitHub Pages).
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST');
header('Access-Control-Allow-Headers: Content-Type');

// --- ПУТЬ К ХРАНИЛИЩУ ---
// ratings.json лежит рядом с этим скриптом. Внутри — объект, где ключом
// служит имя участника в нижнем регистре, а значением — его лучший результат.
$file = __DIR__ . '/ratings.json';

// --- ОПРЕДЕЛЯЕМ МЕТОД ЗАПРОСА (GET или POST) ---
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// ============================================================
// GET: ВЫДАЧА РЕЙТИНГА
// ============================================================
if ($method === 'GET') {
    // Читаем файл целиком; если его ещё нет — считаем рейтинг пустым объектом.
    $raw = file_exists($file) ? (string)file_get_contents($file) : '{}';
    // Разбираем JSON. Если файл повреждён или пуст — подставляем пустой массив,
    // чтобы клиент всегда получал валидный JSON, а не ошибку.
    $data = json_decode($raw, true);
    if (!is_array($data)) $data = [];
    // JSON_UNESCAPED_UNICODE — имена участников выводятся кириллицей, а не \uXXXX.
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

// ============================================================
// POST: СОХРАНЕНИЕ РЕЗУЛЬТАТА
// ============================================================
if ($method === 'POST') {
    // Читаем тело запроса (страница отправляет туда JSON) и разбираем его.
    $input = json_decode((string)file_get_contents('php://input'), true);
    // Валидация: без имени, числа верных ответов или числа вопросов — ошибка 400.
    if (!is_array($input) || !isset($input['name'], $input['correct'], $input['total'])) {
        http_response_code(400);
        echo json_encode(['error' => 'bad request'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // --- НОРМАЛИЗАЦИЯ ДАННЫХ (защита от мусора и слишком длинных значений) ---
    $entry = [
        'name'    => mb_substr(trim((string)$input['name']), 0, 60), // имя: обрезаем пробелы и 60 символов
        'correct' => (int)$input['correct'],                         // верных ответов — целое число
        'total'   => max(1, min(200, (int)$input['total'])),         // вопросов: от 1 до 200
        'pct'     => (int)$input['pct'],                             // процент (считает клиент)
        'date'    => date('c'),                                      // дата сохранения (ISO 8601)
    ];
    // Ключ записи — имя в нижнем регистре: «Иван» и «иван» — один участник.
    $key = mb_strtolower($entry['name']);

    // --- ЗАПИСЬ С ФАЙЛОВОЙ БЛОКИРОВКОЙ ---
    // Открываем файл в режиме c+ (создать, если нет; читать и писать).
    // flock(LOCK_EX) — эксклюзивная блокировка: если два участника закончат тест
    // одновременно, их записи не перезапишут данные друг друга.
    $fp = fopen($file, 'c+');
    if (!$fp) { http_response_code(500); echo json_encode(['error' => 'storage unavailable']); exit; }
    flock($fp, LOCK_EX);
    // Читаем текущий рейтинг из файла (блокировка уже стоит).
    $data = json_decode((string)stream_get_contents($fp), true);
    if (!is_array($data)) $data = [];

    // --- ПРАВИЛО «ЛУЧШЕГО РЕЗУЛЬТАТА» ---
    // Пишем новую попытку, только если она лучше прежней:
    // выше процент, либо процент тот же, но правильных ответов больше.
    $old = $data[$key] ?? null;
    $isBest = !$old || $entry['pct'] > $old['pct']
        || ($entry['pct'] === $old['pct'] && $entry['correct'] > $old['correct']);
    if ($isBest) $data[$key] = $entry;

    // Перезаписываем файл: очищаем, перематываем, пишем обновлённый JSON,
    // снимаем блокировку и закрываем файл.
    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    // В ответ отдаём уже обновлённый рейтинг — клиент может сразу показать его.
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

// Любой другой метод (PUT, DELETE и т. п.) — не поддерживаем.
http_response_code(405);
echo json_encode(['error' => 'method not allowed'], JSON_UNESCAPED_UNICODE);
