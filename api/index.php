<?php
ini_set('display_errors', 0);
error_reporting(0);
ob_start();

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    ob_end_clean();
    http_response_code(204);
    exit;
}

set_error_handler(function($no, $str, $file, $line) {
    ob_end_clean();
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => "Server error: $str (line $line)"]);
    exit;
});

set_exception_handler(function($e) {
    ob_end_clean();
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    exit;
});

require_once __DIR__ . '/config/database.php';

$resource = trim($_GET['resource'] ?? '');
$method   = $_SERVER['REQUEST_METHOD'];

ob_end_clean();

$map = [
    'produk'           => 'ProdukController',
    'users'            => 'UserController',
    'login'            => 'UserController',
    'user_check_email' => 'UserController',
    'user_google'      => 'UserController',
    'penjualan'        => 'PenjualanController',
    'pengadaan'        => 'PengadaanController',
    'kategori'         => 'KategoriController',
    'suppliers'        => 'SupplierController',
    'laporan'          => 'LaporanController',
    'history'          => 'HistoryController',
    'otp'              => 'OTPController',
    'satuan'           => 'SatuanController',
];

if (!isset($map[$resource])) {
    http_response_code(404);
    echo json_encode(['success' => false, 'message' => "Resource '$resource' tidak ditemukan"]);
    exit;
}

$class = $map[$resource];
require_once __DIR__ . "/controllers/{$class}.php";
$ctrl = new $class($pdo);

if ($resource === 'login') {
    $ctrl->login();
} elseif ($resource === 'user_check_email') {
    $ctrl->checkEmail();
} elseif ($resource === 'user_google') {
    $ctrl->googleRegister();
} else {
    $ctrl->handle($method);
}
