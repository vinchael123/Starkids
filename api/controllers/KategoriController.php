<?php
class KategoriController {
    private PDO $db;

    public function __construct(PDO $db) {
        $this->db = $db;
        $this->autoMigrate();
    }

    private function autoMigrate(): void {
        $fixes = [
            "ALTER TABLE kategori ADD COLUMN status ENUM('enable','disable') NOT NULL DEFAULT 'enable'",
            "ALTER TABLE kategori DROP COLUMN catatan",
            "ALTER TABLE kategori DROP COLUMN created_at",
        ];
        foreach ($fixes as $sql) {
            try { $this->db->exec($sql); } catch (Exception $e) {}
        }
        // Pastikan semua enable
        try { $this->db->exec("UPDATE kategori SET status='enable' WHERE status IS NULL OR status=''"); } catch (Exception $e) {}
    }

    public function handle(string $m): void {
        match($m) {
            'GET'    => $this->list(),
            'POST'   => $this->add(),
            'PUT'    => $this->edit(),
            'DELETE' => $this->del(),
            default  => http_response_code(405) && print json_encode(['success'=>false,'message'=>'Method tidak diizinkan']),
        };
    }

    private function list(): void {
        $filterStatus = $_GET['status'] ?? '';
        $sql = "SELECT id, name, status FROM kategori WHERE 1=1";
        $par = [];
        if ($filterStatus) { $sql .= " AND status=?"; $par[] = $filterStatus; }
        $sql .= " ORDER BY name";
        $s = $this->db->prepare($sql);
        $s->execute($par);
        echo json_encode(['success' => true, 'data' => $s->fetchAll()]);
    }

    private function add(): void {
        $d = json_decode(file_get_contents('php://input'), true) ?? [];
        if (empty($d['name'])) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Nama kategori wajib diisi']); return; }
        $ck = $this->db->prepare("SELECT id FROM kategori WHERE name=?");
        $ck->execute([$d['name']]);
        if ($ck->fetch()) { http_response_code(409); echo json_encode(['success'=>false,'message'=>'Nama kategori sudah ada']); return; }
        $s = $this->db->prepare("INSERT INTO kategori (name,status) VALUES (?,?)");
        $s->execute([$d['name'], $d['status']??'enable']);
        echo json_encode(['success'=>true,'id'=>$this->db->lastInsertId(),'message'=>'Kategori berhasil ditambahkan']);
    }

    private function edit(): void {
        $d  = json_decode(file_get_contents('php://input'), true) ?? [];
        $id = (int)($_GET['id'] ?? $d['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }
        if (isset($d['status'])) {
            $this->db->prepare("UPDATE kategori SET status=? WHERE id=?")->execute([$d['status'], $id]);
            echo json_encode(['success'=>true,'message'=>'Status diperbarui']); return;
        }
        if (!empty($d['name'])) {
            $ck = $this->db->prepare("SELECT id FROM kategori WHERE name=? AND id!=?");
            $ck->execute([$d['name'], $id]);
            if ($ck->fetch()) { http_response_code(409); echo json_encode(['success'=>false,'message'=>'Nama sudah ada']); return; }
            $this->db->prepare("UPDATE kategori SET name=? WHERE id=?")->execute([$d['name'], $id]);
        }
        echo json_encode(['success'=>true,'message'=>'Kategori diperbarui']);
    }

    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }
        $ck = $this->db->prepare("SELECT id FROM produk WHERE id_kategori=? LIMIT 1");
        $ck->execute([$id]);
        if ($ck->fetch()) { http_response_code(409); echo json_encode(['success'=>false,'message'=>'Kategori dipakai produk, tidak bisa dihapus']); return; }
        $this->db->prepare("DELETE FROM kategori WHERE id=?")->execute([$id]);
        echo json_encode(['success'=>true,'message'=>'Kategori dihapus']);
    }
}
