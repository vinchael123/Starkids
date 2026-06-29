<?php
require_once __DIR__ . '/HistoryController.php';

class PengadaanController {
    private PDO $db;

    public function __construct(PDO $db) {
        $this->db = $db;
        $this->autoMigrate();
    }

    private function autoMigrate(): void {
        $fixes = [
            "ALTER TABLE pengadaan ADD COLUMN catatan TEXT NULL",
        ];
        foreach ($fixes as $sql) {
            try { $this->db->exec($sql); } catch (Exception $e) {}
        }

        // Pastikan kolom history_edit ada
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
            'PUT'    => $this->update(),
            'DELETE' => $this->del(),
            default  => $this->err405(),
        };
    }

    private function list(): void {
        $status = $_GET['status'] ?? '';
        $from   = $_GET['from']   ?? '';
        $to     = $_GET['to']     ?? '';

        $sql = "SELECT pg.id, pg.kode_transaksi, pg.tgl_transaksi, pg.status,
                       COALESCE(pg.catatan,'') AS catatan,
                       s.name AS nama_supplier,
                       u.name AS nama_user
                FROM pengadaan pg
                LEFT JOIN suppliers s ON pg.id_supplier = s.id
                LEFT JOIN users u     ON pg.id_user     = u.id
                WHERE 1=1";
        $par = [];
        if ($status) { $sql .= " AND pg.status=?";           $par[] = $status; }
        if ($from)   { $sql .= " AND pg.tgl_transaksi >= ?"; $par[] = $from . ' 00:00:00'; }
        if ($to)     { $sql .= " AND pg.tgl_transaksi <= ?"; $par[] = $to   . ' 23:59:59'; }
        $sql .= " ORDER BY pg.tgl_transaksi DESC";

        $s = $this->db->prepare($sql);
        $s->execute($par);
        $rows = $s->fetchAll();

        if (!empty($rows)) {
            $ids = implode(',', array_column($rows, 'id'));
            $det = $this->db->query(
                "SELECT dp.id_pengadaan, dp.qty, dp.harga_modal, dp.harga_jual,
                        pr.name AS nama_produk, pr.sku
                 FROM detail_pengadaan dp
                 LEFT JOIN produk pr ON pr.id = dp.id_produk
                 WHERE dp.id_pengadaan IN ($ids)"
            )->fetchAll();
            $byId = [];
            foreach ($det as $dd) $byId[$dd['id_pengadaan']][] = $dd;
            foreach ($rows as &$r) $r['detail'] = $byId[$r['id']] ?? [];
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
        if (empty($d['id_supplier'])) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'Supplier wajib dipilih']);
            return;
        }

        $this->db->beginTransaction();
        try {
            $kode = 'PGD-' . strtoupper(base_convert(time(), 10, 36)) . rand(10,99);
            $s = $this->db->prepare(
                "INSERT INTO pengadaan (id_supplier,id_user,kode_transaksi,tgl_transaksi,status,catatan)
                 VALUES (?,?,?,NOW(),'pending',?)"
            );
            $s->execute([(int)$d['id_supplier'], (int)($d['id_user']??1), $kode, $d['catatan']??'']);
            $pgdId = (int)$this->db->lastInsertId();

            foreach ($d['items'] as $item) {
                if (empty($item['id_produk'])) continue;
                $this->db->prepare(
                    "INSERT INTO detail_pengadaan (id_pengadaan,id_produk,qty,harga_modal,harga_jual)
                     VALUES (?,?,?,?,?)"
                )->execute([
                    $pgdId, (int)$item['id_produk'], (int)$item['qty'],
                    (float)$item['harga_modal'], (float)($item['harga_jual']??0)
                ]);
            }

            $this->db->commit();
            echo json_encode([
                'success' => true,
                'message' => 'Pengadaan dikirim, menunggu ACC',
                'kode_transaksi' => $kode,
                'id' => $pgdId,
            ]);
        } catch (Exception $e) {
            $this->db->rollBack();
            http_response_code(500);
            echo json_encode(['success'=>false,'message'=>$e->getMessage()]);
        }
    }

    private function update(): void {
        $d      = json_decode(file_get_contents('php://input'), true) ?? [];
        $id     = (int)($_GET['id'] ?? $d['id'] ?? 0);
        $action = $_GET['action'] ?? $d['action'] ?? '';
        if (!$id) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'ID diperlukan']);
            return;
        }
        if ($action === 'approve')    $this->approve($id, $d);
        elseif ($action === 'reject') $this->reject($id);
        else {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'Action tidak dikenal']);
        }
    }

    private function approve(int $id, array $input): void {
        $q = $this->db->prepare("SELECT status FROM pengadaan WHERE id=?");
        $q->execute([$id]);
        $row = $q->fetch();
        if (!$row)                        { http_response_code(404); echo json_encode(['success'=>false,'message'=>'Tidak ditemukan']); return; }
        if ($row['status'] !== 'pending') { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Sudah diproses']); return; }

        $this->db->beginTransaction();
        try {
            $this->db->prepare("UPDATE pengadaan SET status='approved' WHERE id=?")->execute([$id]);

            $kodeQ = $this->db->prepare("SELECT kode_transaksi FROM pengadaan WHERE id=?");
            $kodeQ->execute([$id]);
            $kodeStr = (string)$kodeQ->fetchColumn();

            $userId = (int)($input['id_user'] ?? 1);

            $det = $this->db->prepare("SELECT * FROM detail_pengadaan WHERE id_pengadaan=?");
            $det->execute([$id]);

            foreach ($det->fetchAll() as $item) {
                $pid      = (int)$item['id_produk'];
                $qty      = (int)$item['qty'];
                $modal    = (float)$item['harga_modal'];
                $jual     = (float)$item['harga_jual'];

                $stokQ = $this->db->prepare("SELECT stok FROM produk WHERE id=?");
                $stokQ->execute([$pid]);
                $stokLama = (int)($stokQ->fetchColumn() ?? 0);
                $stokBaru = $stokLama + $qty;

                $this->db->prepare(
                    "UPDATE produk SET stok=stok+?, harga_modal=?, harga_jual=? WHERE id=?"
                )->execute([$qty, $modal, $jual, $pid]);

                // Catat di history — pakai static helper
                HistoryController::record(
                    $this->db, $pid, $userId,
                    'masuk', $qty,
                    $stokLama, $stokBaru,
                    $modal,
                    'Pengadaan ACC', $kodeStr
                );
            }

            $this->db->commit();
            echo json_encode(['success'=>true,'message'=>'Pengadaan di-ACC! Stok berhasil ditambahkan.']);
        } catch (Exception $e) {
            $this->db->rollBack();
            http_response_code(500);
            echo json_encode(['success'=>false,'message'=>$e->getMessage()]);
        }
    }

    private function reject(int $id): void {
        $this->db->prepare("UPDATE pengadaan SET status='rejected' WHERE id=?")->execute([$id]);
        echo json_encode(['success'=>true,'message'=>'Pengadaan ditolak']);
    }

    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'ID diperlukan']);
            return;
        }
        $this->db->prepare("DELETE FROM pengadaan WHERE id=?")->execute([$id]);
        echo json_encode(['success'=>true,'message'=>'Pengadaan dihapus']);
    }

    private function err405(): void {
        http_response_code(405);
        echo json_encode(['success'=>false,'message'=>'Method tidak diizinkan']);
    }
}
