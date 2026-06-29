<?php
require_once __DIR__ . '/HistoryController.php';

class PenjualanController {
    private PDO $db;

    public function __construct(PDO $db) {
        $this->db = $db;
        $this->ensureHistoryColumns();
    }

    // Sama dengan HistoryController — pastikan kolom ada sebelum INSERT
    private function ensureHistoryColumns(): void {
        try {
            $cols = $this->db->query("SHOW COLUMNS FROM history_edit")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('tipe', $cols)) {
                $this->db->exec("ALTER TABLE history_edit ADD COLUMN tipe ENUM('masuk','keluar','adjust','init') NOT NULL DEFAULT 'adjust'");
            }
            if (!in_array('referensi', $cols)) {
                $this->db->exec("ALTER TABLE history_edit ADD COLUMN referensi VARCHAR(80) NULL");
            }
        } catch (Exception $e) {}
    }

    public function handle(string $m): void {
        match($m) {
            'GET'    => $this->list(),
            'POST'   => $this->add(),
            'DELETE' => $this->del(),
            default  => $this->err405(),
        };
    }

    private function list(): void {
        $from  = $_GET['from']  ?? null;
        $to    = $_GET['to']    ?? null;
        $limit = (int)($_GET['limit'] ?? 100);

        $sql = "SELECT p.*, u.name AS nama_kasir
                FROM penjualan p
                LEFT JOIN users u ON p.id_user = u.id
                WHERE 1=1";
        $par = [];
        if ($from) { $sql .= " AND p.tgl_transaksi >= ?"; $par[] = $from; }
        if ($to)   { $sql .= " AND p.tgl_transaksi <= ?"; $par[] = $to; }
        $sql .= " ORDER BY p.tgl_transaksi DESC LIMIT $limit";

        $s = $this->db->prepare($sql);
        $s->execute($par);
        $rows = $s->fetchAll();

        foreach ($rows as &$row) {
            $d = $this->db->prepare(
                "SELECT dp.*, pr.name AS nama_produk, pr.sku
                 FROM detail_penjualan dp
                 LEFT JOIN produk pr ON dp.id_produk = pr.id
                 WHERE dp.id_penjualan = ?"
            );
            $d->execute([$row['id']]);
            $row['detail'] = $d->fetchAll();
        }
        echo json_encode(['success'=>true,'data'=>$rows]);
    }

    private function add(): void {
        $d = json_decode(file_get_contents('php://input'), true) ?? [];
        if (empty($d['items']) || !is_array($d['items'])) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'Items tidak boleh kosong']);
            return;
        }

        $this->db->beginTransaction();
        try {
            $kode   = 'TRX-' . strtoupper(base_convert(time(), 10, 36)) . rand(10,99);
            $total  = (float)($d['total_penjualan'] ?? 0);
            $diskon = (float)($d['diskon'] ?? 0);
            $idUser = (int)($d['id_user'] ?? 1);

            $s = $this->db->prepare(
                "INSERT INTO penjualan (id_user,kode_transaksi,tgl_transaksi,total_penjualan,diskon)
                 VALUES (?,?,NOW(),?,?)"
            );
            $s->execute([$idUser, $kode, $total, $diskon]);
            $jualId = (int)$this->db->lastInsertId();

            foreach ($d['items'] as $item) {
                $pid    = (int)$item['id_produk'];
                $qty    = (int)$item['qty'];
                $harga  = (float)$item['harga'];
                $ndisk  = (float)($item['nilai_diskon'] ?? 0);
                $itotal = $qty * $harga - $ndisk;

                $this->db->prepare(
                    "INSERT INTO detail_penjualan (id_penjualan,id_produk,qty,harga,nilai_diskon,total)
                     VALUES (?,?,?,?,?,?)"
                )->execute([$jualId, $pid, $qty, $harga, $ndisk, $itotal]);

                // Ambil stok & harga_modal produk
                $stokQ = $this->db->prepare("SELECT stok, harga_modal FROM produk WHERE id=?");
                $stokQ->execute([$pid]);
                $pr = $stokQ->fetch();

                $stokLama = (int)($pr['stok'] ?? 0);
                $stokBaru = $stokLama - $qty;

                if ($stokBaru < 0) {
                    throw new Exception("Stok produk ID $pid tidak cukup (stok: $stokLama, diminta: $qty)");
                }

                $this->db->prepare("UPDATE produk SET stok = stok - ? WHERE id = ?")->execute([$qty, $pid]);

                // Catat di history — pakai static helper
                HistoryController::record(
                    $this->db, $pid, $idUser,
                    'keluar', -$qty,
                    $stokLama, $stokBaru,
                    (float)($pr['harga_modal'] ?? 0),
                    'Penjualan', $kode
                );
            }

            $this->db->commit();
            echo json_encode([
                'success' => true,
                'message' => 'Transaksi berhasil',
                'kode_transaksi' => $kode,
                'id' => $jualId,
            ]);
        } catch (Exception $e) {
            $this->db->rollBack();
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>$e->getMessage()]);
        }
    }

    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'ID diperlukan']);
            return;
        }
        $this->db->prepare("DELETE FROM penjualan WHERE id=?")->execute([$id]);
        echo json_encode(['success'=>true,'message'=>'Transaksi dihapus']);
    }

    private function err405(): void {
        http_response_code(405);
        echo json_encode(['success'=>false,'message'=>'Method tidak diizinkan']);
    }
}
