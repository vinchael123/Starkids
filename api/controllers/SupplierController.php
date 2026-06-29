<?php
class SupplierController {
    private PDO $db;
    public function __construct(PDO $db) { $this->db = $db; }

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
        $q = $_GET['search'] ?? '';
        $sql = "SELECT * FROM suppliers WHERE 1=1";
        $par = [];
        if ($q) { $sql .= " AND (name LIKE ? OR phone LIKE ?)"; $par[] = "%$q%"; $par[] = "%$q%"; }
        $sql .= " ORDER BY name";
        $s = $this->db->prepare($sql);
        $s->execute($par);
        echo json_encode(['success'=>true,'data'=>$s->fetchAll()]);
    }

    private function add(): void {
        $d = json_decode(file_get_contents('php://input'), true) ?? [];
        if (empty($d['name']))    { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Nama supplier wajib diisi']); return; }
        if (empty($d['phone']))   { http_response_code(400); echo json_encode(['success'=>false,'message'=>'No HP supplier wajib diisi']); return; }
        if (empty($d['address'])) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Alamat supplier wajib diisi']); return; }
        $s = $this->db->prepare("INSERT INTO suppliers (name,phone,address) VALUES (?,?,?)");
        $s->execute([$d['name'], $d['phone'], $d['address']]);
        echo json_encode(['success'=>true,'id'=>$this->db->lastInsertId(),'message'=>'Supplier berhasil disimpan']);
    }

    private function edit(): void {
        $d  = json_decode(file_get_contents('php://input'), true) ?? [];
        $id = (int)($_GET['id'] ?? $d['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }
        if (empty($d['name']))    { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Nama wajib diisi']); return; }
        if (empty($d['phone']))   { http_response_code(400); echo json_encode(['success'=>false,'message'=>'No HP wajib diisi']); return; }
        if (empty($d['address'])) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Alamat wajib diisi']); return; }
        $s = $this->db->prepare("UPDATE suppliers SET name=?,phone=?,address=? WHERE id=?");
        $s->execute([$d['name'], $d['phone'], $d['address'], $id]);
        echo json_encode(['success'=>true,'message'=>'Supplier berhasil diperbarui']);
    }

    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }
        // Cek dipakai pengadaan
        $ck = $this->db->prepare("SELECT id FROM pengadaan WHERE id_supplier=? LIMIT 1");
        $ck->execute([$id]);
        if ($ck->fetch()) { http_response_code(409); echo json_encode(['success'=>false,'message'=>'Supplier memiliki riwayat pengadaan, tidak bisa dihapus']); return; }
        $this->db->prepare("DELETE FROM suppliers WHERE id=?")->execute([$id]);
        echo json_encode(['success'=>true,'message'=>'Supplier dihapus']);
    }
}
