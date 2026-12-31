<?php
// ratings.php — мини-сервер рейтинга для теста.
// GET  -> отдаёт содержимое ratings.json
// POST -> принимает результат {name, correct, total, pct} и сохраняет ЛУЧШИЙ результат участника
// Файл ratings.json должен быть доступен скрипту на запись (права 664/666, папка с правом записи).

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST');
header('Access-Control-Allow-Headers: Content-Type');

$file = __DIR__ . '/ratings.json';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $raw = file_exists($file) ? (string)file_get_contents($file) : '{}';
    $data = json_decode($raw, true);
    if (!is_array($data)) $data = [];
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

if ($method === 'POST') {
    $input = json_decode((string)file_get_contents('php://input'), true);
    if (!is_array($input) || !isset($input['name'], $input['correct'], $input['total'])) {
        http_response_code(400);
        echo json_encode(['error' => 'bad request'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $entry = [
        'name'    => mb_substr(trim((string)$input['name']), 0, 60),
        'correct' => (int)$input['correct'],
        'total'   => max(1, min(200, (int)$input['total'])),
        'pct'     => (int)$input['pct'],
        'date'    => date('c'),
    ];
    $key = mb_strtolower($entry['name']);

    $fp = fopen($file, 'c+');
    if (!$fp) { http_response_code(500); echo json_encode(['error' => 'storage unavailable']); exit; }
    flock($fp, LOCK_EX);
    $data = json_decode((string)stream_get_contents($fp), true);
    if (!is_array($data)) $data = [];

    $old = $data[$key] ?? null;
    $isBest = !$old || $entry['pct'] > $old['pct']
        || ($entry['pct'] === $old['pct'] && $entry['correct'] > $old['correct']);
    if ($isBest) $data[$key] = $entry;

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

http_response_code(405);
echo json_encode(['error' => 'method not allowed'], JSON_UNESCAPED_UNICODE);
