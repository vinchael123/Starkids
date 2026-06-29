<?php
class OTPController {
    private PDO $db;
    private string $token = 'e4Vg6PL2TZQk9kobrXJS';

    public function __construct(PDO $db) {
        $this->db = $db;
        // Fix timezone WIB agar OTP tidak langsung expired
        date_default_timezone_set('Asia/Jakarta');
        $this->ensureTable();
        $this->ensureColumns();
    }

    private function ensureTable(): void {
        try {
            $this->db->exec("CREATE TABLE IF NOT EXISTS otp_reset (
                id         INT AUTO_INCREMENT PRIMARY KEY,
                phone      VARCHAR(20) NOT NULL,
                id_user    INT NOT NULL DEFAULT 0,
                kode       VARCHAR(6) NOT NULL,
                expired_at DATETIME NOT NULL,
                used       TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )");
        } catch (Exception $e) {}
    }

    private function ensureColumns(): void {
        try {
            $cols = $this->db->query("SHOW COLUMNS FROM users")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('phone', $cols)) {
                $this->db->exec("ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL");
            }
        } catch (Exception $e) {}
    }

    public function handle(string $m): void {
        $action = $_GET['action'] ?? '';
        if ($action === 'kirim')       { $this->kirimOTP(); return; }
        if ($action === 'verifikasi')  { $this->verifikasiOTP(); return; }
        $this->fail('Action tidak valid');
    }

    private function kirimOTP(): void {
        $d   = json_decode(file_get_contents('php://input'), true) ?? [];
        $raw = trim($d['phone'] ?? '');
        if (!$raw) { $this->fail('Nomor HP wajib diisi'); return; }

        // Normalisasi nomor untuk Fonnte (harus format 62xxx)
        $phoneForWA = $this->toFonnte($raw);
        if (!$phoneForWA) { $this->fail('Format nomor tidak valid. Contoh: 089520115346'); return; }

        // Cari user — coba beberapa format
        $user = $this->findUserByPhone($raw, $phoneForWA);
        if (!$user) {
            $user = ['id' => 0, 'name' => 'User'];
        }

        // Generate OTP 6 digit
        $kode    = str_pad(random_int(100000, 999999), 6, '0', STR_PAD_LEFT);
        $expired = date('Y-m-d H:i:s', strtotime('+15 minutes'));

        // Simpan (hapus yang lama dulu)
        $this->db->prepare("DELETE FROM otp_reset WHERE phone=?")->execute([$phoneForWA]);
        $this->db->prepare("INSERT INTO otp_reset (phone,id_user,kode,expired_at) VALUES (?,?,?,?)")
                 ->execute([$phoneForWA, $user['id'], $kode, $expired]);
        // Log untuk debug
        error_log("[OTP] Kirim ke $phoneForWA, kode=$kode, expired=$expired, now=" . date('Y-m-d H:i:s'));

        // Kirim WA via Fonnte
        $pesan = "🔐 *STARKIDS - Reset Password*\n\nKode OTP kamu:\n\n*" . $kode . "*\n\nBerlaku 10 menit.\nJangan berikan ke siapapun!";
        $kirim = $this->sendWA($phoneForWA, $pesan);

        if ($kirim['ok']) {
            echo json_encode([
                'success'   => true,
                'message'   => 'OTP dikirim ke WhatsApp ' . $this->mask($phoneForWA),
                'user_name' => $user['name'],
            ]);
        } else {
            $this->db->prepare("DELETE FROM otp_reset WHERE phone=?")->execute([$phoneForWA]);
            $this->fail('Gagal kirim WA. ' . $kirim['detail'], 500);
        }
    }

    private function verifikasiOTP(): void {
        $d       = json_decode(file_get_contents('php://input'), true) ?? [];
        $raw     = trim($d['phone']    ?? '');
        $kode    = trim($d['kode']     ?? '');
        $newpass = trim($d['password'] ?? '');

        $phoneForWA = $this->toFonnte($raw) ?: $raw;

        if (!$kode || !$newpass)    { $this->fail('Data tidak lengkap'); return; }
        if (strlen($newpass) < 6)   { $this->fail('Password minimal 6 karakter'); return; }

        // Cari OTP yang masih valid
        $nowStr = date('Y-m-d H:i:s');
        $s = $this->db->prepare(
            "SELECT * FROM otp_reset WHERE phone=? AND kode=? AND used=0 AND expired_at>? ORDER BY id DESC LIMIT 1"
        );
        $s->execute([$phoneForWA, $kode, $nowStr]);
        $otp = $s->fetch();

        if (!$otp) {
            $cek = $this->db->prepare("SELECT expired_at,used FROM otp_reset WHERE phone=? ORDER BY id DESC LIMIT 1");
            $cek->execute([$phoneForWA]);
            $c = $cek->fetch();
            if (!$c)         { $this->fail('Kode OTP tidak ditemukan. Kirim ulang OTP.'); return; }
            if ($c['used'])  { $this->fail('Kode OTP sudah digunakan. Kirim ulang OTP.'); return; }
            $this->fail('Kode OTP sudah kadaluarsa (10 menit). Kirim ulang OTP.'); return;
        }

        // Update password
        $hash = password_hash($newpass, PASSWORD_DEFAULT);
        if ($otp['id_user'] > 0) {
            $this->db->prepare("UPDATE users SET password=? WHERE id=?")->execute([$hash, $otp['id_user']]);
        } else {
            $u = $this->findUserByPhone($raw, $phoneForWA);
            if (!$u) { $this->fail('User tidak ditemukan. Hubungi admin.'); return; }
            $this->db->prepare("UPDATE users SET password=? WHERE id=?")->execute([$hash, $u['id']]);
        }

        // Tandai OTP terpakai
        $this->db->prepare("UPDATE otp_reset SET used=1 WHERE id=?")->execute([$otp['id']]);

        // Notif WA
        $this->sendWA($phoneForWA, "✅ *STARKIDS* - Password berhasil diubah!\nSilakan login dengan password baru.");

        echo json_encode(['success' => true, 'message' => 'Password berhasil diubah! Silakan login.']);
    }

    private function findUserByPhone(string $raw, string $fonnte): ?array {
        // Coba berbagai format
        $formats = array_unique([$raw, $fonnte, '0' . substr($fonnte, 2)]);
        foreach ($formats as $fmt) {
            $s = $this->db->prepare("SELECT id, name, username FROM users WHERE phone=? LIMIT 1");
            $s->execute([$fmt]);
            $u = $s->fetch();
            if ($u) return $u;
        }
        return null;
    }

    private function sendWA(string $phone, string $pesan): array {
        if (!function_exists('curl_init')) {
            return ['ok' => false, 'detail' => 'cURL tidak aktif di PHP'];
        }

        $ch = curl_init('https://api.fonnte.com/send');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_HTTPHEADER     => ['Authorization: ' . $this->token],
            CURLOPT_POSTFIELDS     => [
                'target'  => $phone,
                'message' => $pesan,
            ],
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_TIMEOUT        => 20,
        ]);

        $resp    = curl_exec($ch);
        $curlErr = curl_error($ch);
        $code    = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($curlErr) {
            return ['ok' => false, 'detail' => 'cURL error: ' . $curlErr];
        }

        $res = json_decode($resp, true);

        // Fonnte bisa return status:1, status:true, atau status:"1"
        $ok = false;
        if (isset($res['status'])) {
            $st = $res['status'];
            $ok = ($st === 1 || $st === true || $st === '1' || $st === 'true');
        }

        // Cek juga dari detail
        if (!$ok && isset($res['detail']) && stripos($res['detail'], 'success') !== false) {
            $ok = true;
        }

        return [
            'ok'     => $ok,
            'detail' => $resp,
            'code'   => $code,
        ];
    }

    private function toFonnte(string $phone): string {
        $p = preg_replace('/\D/', '', $phone);
        if (!$p) return '';
        if (str_starts_with($p, '0')) $p = '62' . substr($p, 1);
        if (str_starts_with($p, '8')) $p = '62' . $p;
        if (strlen($p) < 10 || strlen($p) > 15) return '';
        return $p;
    }

    private function mask(string $p): string {
        if (strlen($p) < 8) return $p;
        return substr($p, 0, 4) . '****' . substr($p, -4);
    }

    private function fail(string $m, int $c = 400): void {
        http_response_code($c);
        echo json_encode(['success' => false, 'message' => $m]);
    }
}
