<?php
class UserController {
    private PDO $db;
    private bool $hasEmail = false;
    private bool $hasFirebase = false;

    public function __construct(PDO $db) {
        $this->db = $db;
        $this->detectColumns();
    }

    private bool $hasPhone = false;

    private function detectColumns(): void {
        try {
            $cols = $this->db->query("SHOW COLUMNS FROM users")->fetchAll(PDO::FETCH_COLUMN);
            $this->hasEmail    = in_array('email', $cols);
            $this->hasFirebase = in_array('firebase_uid', $cols);
            $this->hasPhone    = in_array('phone', $cols);
        } catch (Exception $e) {}

        if (!$this->hasEmail) {
            try {
                $this->db->exec("ALTER TABLE users ADD COLUMN email VARCHAR(150) NULL");
                $this->hasEmail = true;
            } catch (Exception $e) {}
        }
        if (!$this->hasFirebase) {
            try {
                $this->db->exec("ALTER TABLE users ADD COLUMN firebase_uid VARCHAR(255) NULL");
                $this->hasFirebase = true;
            } catch (Exception $e) {}
        }
        if (!$this->hasPhone) {
            try {
                $this->db->exec("ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL");
                $this->hasPhone = true;
            } catch (Exception $e) {}
        }
    }

    public function handle(string $m): void {
        match($m) {
            'GET'    => $this->list(),
            'POST'   => $this->add(),
            'PUT'    => $this->edit(),
            'DELETE' => $this->del(),
            default  => $this->err405(),
        };
    }

    public function login(): void {
        $d = $this->input();
        $u = trim($d['username'] ?? '');
        $p = trim($d['password'] ?? '');
        if (!$u || !$p) { $this->fail('Username dan password wajib diisi', 400); return; }

        $s = $this->db->prepare("SELECT * FROM users WHERE username=? LIMIT 1");
        $s->execute([$u]);
        $user = $s->fetch();
        if (!$user) { $this->fail('Username tidak ditemukan', 401); return; }

        $ok = false;
        if (password_verify($p, $user['password'])) {
            $ok = true;
        } elseif ($p === $user['password']) {
            // Upgrade plaintext ke bcrypt
            $this->db->prepare("UPDATE users SET password=? WHERE id=?")->execute([password_hash($p, PASSWORD_DEFAULT), $user['id']]);
            $ok = true;
        }
        if (!$ok) { $this->fail('Password salah. Klik "Lupa Password?" untuk reset via email.', 401); return; }

        unset($user['password']);
        if (!isset($user['email']))       $user['email'] = null;
        if (!isset($user['firebase_uid'])) $user['firebase_uid'] = null;
        $this->ok(['data' => $user]);
    }

    public function checkEmail(): void {
        $d = $this->input();
        $email = trim($d['email'] ?? '');
        if (!$email) { $this->fail('Email wajib diisi', 400); return; }
        if (!$this->hasEmail) { $this->fail('Kolom email belum ada. Jalankan migrate_v3.sql', 400); return; }
        $s = $this->db->prepare("SELECT id, name, username, email FROM users WHERE email=? LIMIT 1");
        $s->execute([$email]);
        $user = $s->fetch();
        if (!$user) { $this->fail('Email tidak terdaftar di sistem', 404); return; }
        $this->ok(['data' => $user]);
    }

    public function googleRegister(): void {
        $d = $this->input();
        $email   = trim($d['email']        ?? '');
        $name    = trim($d['name']         ?? '');
        $fireUid = trim($d['firebase_uid'] ?? '');
        if (!$email || !$name || !$fireUid) { $this->fail('Data tidak lengkap', 400); return; }
        if (!$this->hasEmail) { $this->fail('Fitur Google login memerlukan migrasi database', 400); return; }

        $cek = $this->db->prepare("SELECT id, username, role FROM users WHERE email=? LIMIT 1");
        $cek->execute([$email]);
        $existing = $cek->fetch();
        if ($existing) {
            if ($this->hasFirebase) $this->db->prepare("UPDATE users SET firebase_uid=? WHERE id=?")->execute([$fireUid, $existing['id']]);
            $res = $this->db->prepare("SELECT id,name,username,email,role FROM users WHERE id=?");
            $res->execute([$existing['id']]);
            $this->ok(['data' => $res->fetch()]);
            return;
        }

        $uname = strtolower(explode('@', $email)[0]);
        $base = $uname; $ctr = 1;
        while (true) {
            $ck = $this->db->prepare("SELECT id FROM users WHERE username=?"); $ck->execute([$uname]);
            if (!$ck->fetch()) break;
            $uname = $base . $ctr++;
        }
        $randPass = password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT);
        $ins = $this->db->prepare("INSERT INTO users (name,username,email,password,role,firebase_uid) VALUES (?,?,?,?,'kasir',?)");
        $ins->execute([$name, $uname, $email, $randPass, $fireUid]);
        $res = $this->db->prepare("SELECT id,name,username,email,role FROM users WHERE id=?");
        $res->execute([$this->db->lastInsertId()]);
        $this->ok(['data' => $res->fetch()]);
    }

    private function list(): void {
        $sel = "SELECT id,name,username," . ($this->hasEmail ? "email," : "NULL AS email,") . ($this->hasPhone ? "phone," : "NULL AS phone,") . "role,created_at FROM users ORDER BY name";
        $s = $this->db->query($sel);
        $this->ok(['data' => $s->fetchAll()]);
    }

    private function add(): void {
        $d = $this->input();
        foreach (['name','username','password','role'] as $f) {
            if (empty($d[$f])) { $this->fail("Field '$f' wajib diisi", 400); return; }
        }
        $c = $this->db->prepare("SELECT id FROM users WHERE username=?");
        $c->execute([$d['username']]);
        if ($c->fetch()) { $this->fail('Username sudah digunakan', 409); return; }

        if (!empty($d['email']) && $this->hasEmail) {
            $ce = $this->db->prepare("SELECT id FROM users WHERE email=?");
            $ce->execute([$d['email']]);
            if ($ce->fetch()) { $this->fail('Email sudah digunakan', 409); return; }
        }

        $hash = password_hash($d['password'], PASSWORD_DEFAULT);
        $phone = $d['phone'] ?? null;
        if ($this->hasPhone && $this->hasEmail) {
            $s = $this->db->prepare("INSERT INTO users (name,username,email,phone,password,role) VALUES (?,?,?,?,?,?)");
            $s->execute([$d['name'], $d['username'], $d['email']??null, $phone, $hash, $d['role']]);
        } elseif ($this->hasPhone) {
            $s = $this->db->prepare("INSERT INTO users (name,username,phone,password,role) VALUES (?,?,?,?,?)");
            $s->execute([$d['name'], $d['username'], $phone, $hash, $d['role']]);
        } elseif ($this->hasEmail) {
            $s = $this->db->prepare("INSERT INTO users (name,username,email,password,role) VALUES (?,?,?,?,?)");
            $s->execute([$d['name'], $d['username'], $d['email']??null, $hash, $d['role']]);
        } else {
            $s = $this->db->prepare("INSERT INTO users (name,username,password,role) VALUES (?,?,?,?)");
            $s->execute([$d['name'], $d['username'], $hash, $d['role']]);
        }
        $this->ok(['message'=>'User berhasil ditambahkan','id'=>$this->db->lastInsertId()]);
    }

    private function edit(): void {
        $d = $this->input();
        $id = (int)($_GET['id'] ?? $d['id'] ?? 0);
        if (!$id) { $this->fail('ID diperlukan', 400); return; }
        if (!empty($d['email']) && $this->hasEmail) {
            $ce = $this->db->prepare("SELECT id FROM users WHERE email=? AND id!=?");
            $ce->execute([$d['email'], $id]);
            if ($ce->fetch()) { $this->fail('Email sudah dipakai user lain', 409); return; }
            $this->db->prepare("UPDATE users SET email=? WHERE id=?")->execute([$d['email'], $id]);
        }
        if (isset($d['phone']) && $this->hasPhone) {
            $this->db->prepare("UPDATE users SET phone=? WHERE id=?")->execute([$d['phone']??null, $id]);
        }
        if (!empty($d['password'])) {
            $this->db->prepare("UPDATE users SET password=? WHERE id=?")->execute([password_hash($d['password'], PASSWORD_DEFAULT), $id]);
        }
        if (!empty($d['role'])) {
            $this->db->prepare("UPDATE users SET role=? WHERE id=?")->execute([$d['role'], $id]);
        }
        $this->ok(['message'=>'User berhasil diperbarui']);
    }

    private function del(): void {
        $id = (int)($_GET['id'] ?? 0);
        if (!$id) { $this->fail('ID diperlukan', 400); return; }
        if ($id === 1) { $this->fail('Admin utama tidak bisa dihapus', 403); return; }
        $this->db->prepare("DELETE FROM users WHERE id=?")->execute([$id]);
        $this->ok(['message'=>'User dihapus']);
    }

    private function input(): array { return json_decode(file_get_contents('php://input'), true) ?? []; }
    private function ok(array $d): void { echo json_encode(array_merge(['success'=>true], $d)); }
    private function fail(string $m, int $c = 400): void { http_response_code($c); echo json_encode(['success'=>false,'message'=>$m]); }
    private function err405(): void { http_response_code(405); echo json_encode(['success'=>false,'message'=>'Method tidak diizinkan']); }
}
