<?php
class SatuanController {
    private PDO $db;
    public function __construct(PDO $db) {
        $this->db = $db;
        $this->ensureTable();
    }
    private function ensureTable(): void {
        try {
            $this->db->exec("CREATE TABLE IF NOT EXISTS satuan (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(30) NOT NULL UNIQUE)");
            // Isi default jika kosong
            $c = $this->db->query("SELECT COUNT(*) FROM satuan")->fetchColumn();
            if (!$c) {
                $this->db->exec("INSERT IGNORE INTO satuan (name) VALUES ('pcs'),('box'),('unit'),('set'),('lusin'),('kg'),('liter'),('pack'),('rim'),('pasang')");
            }
        } catch (Exception $e) {}
    }
    public function handle(string $m): void {
        match($m) {
            'GET'    => $this->list(),
            'POST'   => $this->add(),
            'DELETE' => $this->del(),
            default  => http_response_code(405) && print json_encode(['success'=>false,'message'=>'Method tidak diizinkan']),
        };
    }
    private function list(): void {
        $rows = $this->db->query("SELECT * FROM satuan ORDER BY name")->fetchAll();
        echo json_encode(['success'=>true,'data'=>$rows]);
    }
    private function add(): void {
        $d    = json_decode(file_get_contents('php://input'), true) ?? [];
        $name = trim($d['name'] ?? '');
        if (!$name) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'Nama satuan wajib diisi']); return; }
        // Cek duplikat
        $ck = $this->db->prepare("SELECT id FROM satuan WHERE name=?");
        $ck->execute([$name]);
        if ($ck->fetch()) { http_response_code(409); echo json_encode(['success'=>false,'message'=>'Satuan sudah ada']); return; }
        $this->db->prepare("INSERT INTO satuan (name) VALUES (?)")->execute([$name]);
        echo json_encode(['success'=>true,'id'=>$this->db->lastInsertId(),'message'=>'Satuan ditambahkan']);
    }
    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) { http_response_code(400); echo json_encode(['success'=>false,'message'=>'ID diperlukan']); return; }
        $this->db->prepare("DELETE FROM satuan WHERE id=?")->execute([$id]);
        echo json_encode(['success'=>true,'message'=>'Satuan dihapus']);
    }
}
