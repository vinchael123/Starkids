<?php
require_once __DIR__ . '/HistoryController.php';

class ProdukController {
    private PDO $db;
    private bool $hasStatus     = false;
    private bool $hasImage      = false;

    public function __construct(PDO $db) {
        $this->db = $db;
        $this->detectColumns();
        $this->ensureHistoryColumns();
    }

    // Pastikan kolom history_edit ada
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

    // Deteksi kolom yang ada agar tidak crash di database lama
    private function detectColumns(): void {
        try {
            $cols = $this->db->query("SHOW COLUMNS FROM produk")->fetchAll(PDO::FETCH_COLUMN);
            $this->hasStatus = in_array('status', $cols);
            $this->hasImage  = in_array('image_path', $cols);
        } catch (Exception $e) {}

        // Auto-migrasi: tambah kolom yang kurang
        if (!$this->hasStatus) {
            try {
                $this->db->exec("ALTER TABLE produk ADD COLUMN status ENUM('enable','disable') NOT NULL DEFAULT 'enable'");
                $this->hasStatus = true;
            } catch (Exception $e) {}
        }
        if (!$this->hasImage) {
            try {
                $this->db->exec("ALTER TABLE produk ADD COLUMN image_path VARCHAR(255) NULL");
                $this->hasImage = true;
            } catch (Exception $e) {}
        }
    }

    public function handle(string $m): void {
        if ($m === 'POST' && isset($_GET['action']) && $_GET['action'] === 'upload_image') {
            $this->uploadImage(); return;
        }
        match($m) {
            'GET'    => $this->list(),
            'POST'   => $this->add(),
            'PUT'    => $this->edit(),
            'DELETE' => $this->del(),
            default  => $this->err405(),
        };
    }

    private function list(): void {
        $q      = $_GET['search']      ?? '';
        $katId  = $_GET['id_kategori'] ?? '';
        $status = $_GET['status']      ?? '';
        $sku    = $_GET['sku']         ?? '';
        $id     = (int)($_GET['id']    ?? 0);

        $sel = "SELECT p.id, p.id_kategori, p.name, p.sku, p.harga_modal, p.harga_jual, p.stok, p.unit, k.name AS nama_kategori";
        if ($this->hasStatus) $sel .= ", p.status";
        if ($this->hasImage)  $sel .= ", p.image_path";
        $sql  = "$sel FROM produk p LEFT JOIN kategori k ON p.id_kategori=k.id WHERE 1=1";
        $par  = [];

        if ($id)     { $sql .= " AND p.id=?"; $par[] = $id; }
        if ($q)      { $sql .= " AND (p.name LIKE ? OR p.sku LIKE ?)"; $par[] = "%$q%"; $par[] = "%$q%"; }
        if ($katId)  { $sql .= " AND p.id_kategori=?"; $par[] = $katId; }
        if ($status && $this->hasStatus) { $sql .= " AND p.status=?"; $par[] = $status; }
        if ($sku)    { $sql .= " AND p.sku=?"; $par[] = $sku; }
        $sql .= " ORDER BY p.name";

        $s = $this->db->prepare($sql);
        $s->execute($par);
        $rows = $s->fetchAll();

        // Pastikan kolom status ada di output meski DB lama
        foreach ($rows as &$row) {
            if (!isset($row['status'])) $row['status'] = 'enable';
            if (!isset($row['image_path'])) $row['image_path'] = null;
        }

        echo json_encode(['success' => true, 'data' => $rows]);
    }

    private function add(): void {
        $d = json_decode(file_get_contents('php://input'), true) ?? [];
        foreach (['name','sku','harga_modal','harga_jual'] as $f) {
            if (!isset($d[$f]) || $d[$f] === '') {
                http_response_code(400);
                echo json_encode(['success'=>false,'message'=>"Field '$f' wajib diisi"]);
                return;
            }
        }
        if (empty($d['id_kategori'])) {
            http_response_code(400);
            echo json_encode(['success'=>false,'message'=>'Kategori wajib dipilih']);
            return;
        }

        $c = $this->db->prepare("SELECT id FROM produk WHERE sku=?");
        $c->execute([$d['sku']]);
        if ($c->fetch()) {
            http_response_code(409);
            echo json_encode(['success'=>false,'message'=>'SKU sudah digunakan']);
            return;
        }

        $stok = (int)($d['stok'] ?? 0);

        if ($this->hasStatus) {
            $s = $this->db->prepare("INSERT INTO produk (id_kategori,name,sku,harga_modal,harga_jual,stok,unit,status) VALUES (?,?,?,?,?,?,?,?)");
            $s->execute([$d['id_kategori'], $d['name'], $d['sku'], $d['harga_modal'], $d['harga_jual'], $stok, $d['unit']??'pcs', $d['status']??'enable']);
        } else {
            $s = $this->db->prepare("INSERT INTO produk (id_kategori,name,sku,harga_modal,harga_jual,stok,unit) VALUES (?,?,?,?,?,?,?)");
            $s->execute([$d['id_kategori'], $d['name'], $d['sku'], $d['harga_modal'], $d['harga_jual'], $stok, $d['unit']??'pcs']);
        }
        $id = (int)$this->db->lastInsertId();

        if ($stok > 0) {
            HistoryController::record(
                $this->db, $id, (int)($d['id_user'] ?? 1),
                'masuk', $stok,
                0, $stok,
                (float)($d['harga_modal'] ?? 0),
                'Stok awal', 'INIT'
            );
        }
        echo json_encode(['success'=>true,'message'=>'Produk berhasil ditambahkan','id'=>$id]);
    }

    private function edit(): void {
        $d  = json_decode(file_get_contents('php://input'), true) ?? [];
        $id = (int)($_GET['id'] ?? $d['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }

        // Toggle status only
        if (isset($d['status']) && count($d) <= 2) {
            if ($this->hasStatus) {
                $this->db->prepare("UPDATE produk SET status=? WHERE id=?")->execute([$d['status'], $id]);
            }
            echo json_encode(['success'=>true,'message'=>'Status produk diperbarui']); return;
        }

        if (!empty($d['sku'])) {
            $c = $this->db->prepare("SELECT id FROM produk WHERE sku=? AND id!=?");
            $c->execute([$d['sku'], $id]);
            if ($c->fetch()) { http_response_code(409); echo json_encode(['success'=>false,'message'=>'SKU digunakan produk lain']); return; }
        }

        $old = $this->db->prepare("SELECT * FROM produk WHERE id=?");
        $old->execute([$id]);
        $oldData = $old->fetch();
        if (!$oldData) { http_response_code(404); echo json_encode(['success'=>false,'message'=>'Produk tidak ditemukan']); return; }

        // Merge: pakai nilai lama jika field tidak dikirim (partial update)
        $id_kategori = array_key_exists('id_kategori', $d) ? $d['id_kategori'] : $oldData['id_kategori'];
        $name        = array_key_exists('name',        $d) ? $d['name']        : $oldData['name'];
        $sku         = array_key_exists('sku',         $d) ? $d['sku']         : $oldData['sku'];
        $harga_modal = array_key_exists('harga_modal', $d) ? $d['harga_modal'] : $oldData['harga_modal'];
        $harga_jual  = array_key_exists('harga_jual',  $d) ? $d['harga_jual']  : $oldData['harga_jual'];
        $stok        = array_key_exists('stok',        $d) ? $d['stok']        : $oldData['stok'];
        $unit        = array_key_exists('unit',        $d) ? $d['unit']        : ($oldData['unit'] ?? 'pcs');
        $status      = array_key_exists('status',      $d) ? $d['status']      : ($oldData['status'] ?? 'enable');

        if ($this->hasStatus) {
            $s = $this->db->prepare("UPDATE produk SET id_kategori=?,name=?,sku=?,harga_modal=?,harga_jual=?,stok=?,unit=?,status=? WHERE id=?");
            $s->execute([$id_kategori, $name, $sku, $harga_modal, $harga_jual, $stok, $unit, $status, $id]);
        } else {
            $s = $this->db->prepare("UPDATE produk SET id_kategori=?,name=?,sku=?,harga_modal=?,harga_jual=?,stok=?,unit=? WHERE id=?");
            $s->execute([$id_kategori, $name, $sku, $harga_modal, $harga_jual, $stok, $unit, $id]);
        }

        try {
            $ns = (int)$stok; $os = (int)($oldData['stok'] ?? 0);
            if ($ns !== $os) {
                $catatan = !empty($d['catatan']) ? $d['catatan'] : ($ns > $os ? "Tambah stok +".($ns-$os) : "Kurang stok ".($os-$ns));
                $tipe    = ($ns > $os) ? 'masuk' : 'keluar';
                HistoryController::record(
                    $this->db, $id, (int)($d['id_user'] ?? 1),
                    $tipe, $ns - $os,
                    $os, $ns,
                    $harga_modal,
                    $catatan, 'ADJUST'
                );
            }
        } catch (Exception $e) {}

        echo json_encode(['success'=>true,'message'=>'Produk berhasil diperbarui']);
    }

    private function uploadImage(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id || empty($_FILES['image'])) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Data tidak valid']); return; }
        $file    = $_FILES['image'];
        $allowed = ['image/jpeg','image/png','image/webp'];
        if (!in_array($file['type'], $allowed)) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Format harus JPG/PNG/WebP']); return; }
        // Tentukan ekstensi berdasarkan mime type
        $extMap = ['image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp'];
        $ext  = $extMap[$file['type']] ?? pathinfo($file['name'], PATHINFO_EXTENSION);
        $dest = __DIR__ . '/../../uploads/products/' . $id . '.' . $ext;
        if (!is_dir(dirname($dest))) mkdir(dirname($dest), 0755, true);
        if (move_uploaded_file($file['tmp_name'], $dest)) {
            $path = 'uploads/products/' . $id . '.' . $ext;
            if ($this->hasImage) $this->db->prepare("UPDATE produk SET image_path=? WHERE id=?")->execute([$path, $id]);
            echo json_encode(['success'=>true,'path'=>$path]);
        } else {
            http_response_code(500); echo json_encode(['success'=>false,'message'=>'Gagal menyimpan gambar']);
        }
    }

    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }
        if ($this->hasStatus) {
            $this->db->prepare("UPDATE produk SET status='disable' WHERE id=?")->execute([$id]);
        }
        echo json_encode(['success'=>true,'message'=>'Produk dinonaktifkan']);
    }

    private function err405(): void { http_response_code(405); echo json_encode(['success'=>false,'message'=>'Method tidak diizinkan']); }
}
