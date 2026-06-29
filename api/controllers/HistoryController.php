<?php
class HistoryController {
    private PDO $db;

    public function __construct(PDO $db) {
        $this->db = $db;
        $this->ensureHistoryColumns();
    }

    // Pastikan kolom tipe & referensi ada (auto-migrate aman diulang)
    private function ensureHistoryColumns(): void {
        try {
            $cols = $this->db->query("SHOW COLUMNS FROM history_edit")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('tipe', $cols)) {
                $this->db->exec("ALTER TABLE history_edit ADD COLUMN tipe ENUM('masuk','keluar','adjust','init') NOT NULL DEFAULT 'adjust'");
            }
            if (!in_array('referensi', $cols)) {
                $this->db->exec("ALTER TABLE history_edit ADD COLUMN referensi VARCHAR(80) NULL");
            }
        } catch (Exception $e) { /* tabel belum ada / sudah OK */ }
    }

    public function handle(string $m): void {
        if ($m !== 'GET') {
            http_response_code(405);
            echo json_encode(['success'=>false,'message'=>'Method tidak diizinkan']);
            return;
        }

        $idProduk = (int)($_GET['id_produk'] ?? 0);
        if (!$idProduk) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'id_produk diperlukan']);
            return;
        }

        try {
            $s = $this->db->prepare(
                "SELECT h.id, h.id_produk, h.id_user,
                        h.tipe, h.qty, h.stok_sebelum, h.stok_sesudah,
                        h.harga_modal, h.catatan, h.referensi, h.tanggal,
                        u.name AS nama_user, u.role
                 FROM history_edit h
                 LEFT JOIN users u ON h.id_user = u.id
                 WHERE h.id_produk = ?
                 ORDER BY h.tanggal DESC
                 LIMIT 200"
            );
            $s->execute([$idProduk]);
            $rows = $s->fetchAll();
        } catch (Exception $e) {
            echo json_encode(['success'=>false,'message'=>'Gagal membaca history: ' . $e->getMessage()]);
            return;
        }

        // Normalisasi data agar frontend tidak crash
        foreach ($rows as &$row) {
            $row['tipe']      = $row['tipe']      ?? ($row['qty'] > 0 ? 'masuk' : 'keluar');
            $row['referensi'] = $row['referensi'] ?? '-';
        }
        unset($row);

        echo json_encode(['success'=>true,'data'=>$rows,'total'=>count($rows)]);
    }

    // -------------------------------------------------------
    // Static helper — dipakai controller lain via DB langsung
    // -------------------------------------------------------
    public static function record(PDO $db, int $prodId, int $userId,
                                  string $tipe, int $qty,
                                  int $stokSebelum, int $stokSesudah,
                                  float $hargaModal, string $catatan,
                                  string $referensi = ''): void {
        try {
            $db->prepare(
                "INSERT INTO history_edit
                 (id_produk, id_user, tipe, qty, stok_sebelum, stok_sesudah,
                  harga_modal, catatan, referensi, tanggal)
                 VALUES (?,?,?,?,?,?,?,?,?,NOW())"
            )->execute([$prodId, $userId, $tipe, $qty, $stokSebelum, $stokSesudah,
                        $hargaModal, $catatan, $referensi]);
        } catch (Exception $e) {
            error_log("[History] Gagal catat: " . $e->getMessage() .
                      " | produk=$prodId tipe=$tipe qty=$qty");
        }
    }
}
