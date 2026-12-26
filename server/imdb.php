<?php
// Ricerca su IMDb per la versione web di myCimmena (PIANO.md, §20). L'endpoint dei suggerimenti di IMDb risponde con
// CORS solo a localhost (l'APK e `npm run serve`) e ai domini di IMDb: dalla versione web su GitHub Pages il browser
// bloccherebbe la risposta. Qui la stessa richiesta parte dal server e la risposta torna così com'è.
//
// Sta su IONOS in https://www.clubdelcimmena.it/mycimmena/imdb.php, accanto a feedback.php. La copia originale è
// nella repo myCimmena (server/); quella nella repo del sito si aggiorna con `node tools/copy-server.js`.
//
// GET imdb.php?q=interstellar → il JSON di https://v2.sg.media-imdb.com/suggestion/i/interstellar.json
// Non conserva le ricerche. Per non fare da ponte verso IMDb a chiunque: solo dalle origini dell'app, e al massimo
// DAILY_LIMIT ricerche al giorno per indirizzo IP (sul disco c'è solo l'impronta dell'IP, con un sale).

declare(strict_types=1);

const ALLOWED_ORIGINS = ['https://dariotronic.github.io', 'http://localhost:8080'];
const IMDB_SUGGESTION_URL = 'https://v2.sg.media-imdb.com/suggestion';
const MAX_QUERY = 200;
// Un'importazione grande (watchlist e diario di anni) con le ricerche di locandine e attori dopo: qualche migliaio.
const DAILY_LIMIT = 10000;

function fail(int $status, string $message): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (!in_array($origin, ALLOWED_ORIGINS, true)) {
    fail(403, 'Solo per l’app myCimmena.');
}
header('Access-Control-Allow-Origin: ' . $origin);
header('Vary: Origin');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    header('Access-Control-Allow-Methods: GET, OPTIONS');
    header('Access-Control-Allow-Headers: Accept');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET, OPTIONS');
    fail(405, 'Solo GET.');
}

// Come imdbSearchUrl in www/assets/js/imdb.js: minuscole, spazi singoli, la prima lettera nel percorso.
$query = mb_strtolower(trim(preg_replace('/\s+/u', ' ', (string) ($_GET['q'] ?? '')) ?? ''), 'UTF-8');
if ($query === '' || mb_strlen($query, 'UTF-8') > MAX_QUERY) {
    fail(400, 'Ricerca vuota o troppo lunga.');
}

// Limite giornaliero per indirizzo IP: un file per impronta, con il giorno e il conto. I file dei giorni passati si
// cancellano ogni tanto.
$configFile = __DIR__ . '/config.php';
$config = is_file($configFile) ? require $configFile : [];
$config = is_array($config) ? $config : [];
// Solo per le prove (tests/server.test.js): un IMDb finto e un limite piccolo.
$suggestionUrl = (string) ($config['imdb_suggestion_url'] ?? IMDB_SUGGESTION_URL);
$dailyLimit = (int) ($config['imdb_daily_limit'] ?? DAILY_LIMIT);
$dataDir = __DIR__ . '/data';
if (!is_dir($dataDir) && !@mkdir($dataDir, 0750, true) && !is_dir($dataDir)) {
    fail(500, 'La ricerca non è disponibile in questo momento.');
}
$salt = (string) ($config['salt'] ?? (isset($config['to']) ? hash('sha256', 'mycimmena|' . $config['to']) : ''));
if ($salt === '') {
    $saltFile = $dataDir . '/imdb-salt.txt';
    if (!is_file($saltFile)) {
        @file_put_contents($saltFile, bin2hex(random_bytes(32)), LOCK_EX);
    }
    $salt = (string) @file_get_contents($saltFile);
}
$ip = (string) ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? '');
$today = gmdate('Y-m-d');
$handle = fopen($dataDir . '/imdb-' . hash('sha256', $salt . '|' . $ip) . '.json', 'c+');
if (!$handle || !flock($handle, LOCK_EX)) {
    fail(500, 'La ricerca non è disponibile in questo momento.');
}
$count = json_decode((string) stream_get_contents($handle), true);
$used = is_array($count) && ($count['day'] ?? '') === $today ? (int) ($count['count'] ?? 0) : 0;
if ($used >= $dailyLimit) {
    flock($handle, LOCK_UN);
    fclose($handle);
    fail(429, 'Troppe ricerche oggi: riprova domani.');
}
ftruncate($handle, 0);
rewind($handle);
fwrite($handle, json_encode(['day' => $today, 'count' => $used + 1]));
flock($handle, LOCK_UN);
fclose($handle);
if (random_int(1, 200) === 1) {
    foreach (glob($dataDir . '/imdb-*.json') ?: [] as $file) {
        if (filemtime($file) < time() - 2 * 86400) {
            @unlink($file);
        }
    }
}

$first = preg_match('/^[a-z0-9]/', $query) ? $query[0] : 'x';
$url = sprintf('%s/%s/%s.json', $suggestionUrl, $first, rawurlencode($query));
$curl = curl_init($url);
curl_setopt_array($curl, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_HTTPHEADER => ['Accept: application/json'],
    CURLOPT_USERAGENT => 'myCimmena (+https://github.com/dariotronic/mycimmena)',
]);
$body = curl_exec($curl);
$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);
if ($body === false || $status === 0) {
    fail(502, 'IMDb non risponde.');
}
http_response_code($status);
header('Content-Type: application/json; charset=utf-8');
// Le stesse ricerche (un'importazione ripresa, la stessa lista) non ripartono per un'ora.
header('Cache-Control: ' . ($status === 200 ? 'public, max-age=3600' : 'no-store'));
echo $body;
