<?php
$host   = 'localhost';
$dbname = 'starkids_db';
$user   = 'root';
$pass   = '';

// Set timezone PHP ke WIB
date_default_timezone_set('Asia/Jakarta');

try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $user, $pass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
    // Sinkronkan timezone MySQL dengan PHP (WIB = UTC+7)
    $pdo->exec("SET time_zone = '+07:00'");
} catch (PDOException $e) {
    http_response_code(503);
    echo json_encode(['success' => false, 'message' => 'Database tidak bisa diakses: ' . $e->getMessage()]);
    exit;
}
