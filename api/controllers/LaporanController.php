<?php
class LaporanController {
    private PDO $db;
    public function __construct(PDO $db) { $this->db = $db; }

    public function handle(string $m): void {
        if ($m !== 'GET') { http_response_code(405); echo json_encode(['success'=>false,'message'=>'Method tidak diizinkan']); return; }
        try {
            $from = $_GET['from'] ?? null;
            $to   = $_GET['to']   ?? null;

            $w   = "WHERE 1=1";
            $par = [];
            if ($from) { $w .= " AND p.tgl_transaksi >= ?"; $par[] = $from . ' 00:00:00'; }
            if ($to)   { $w .= " AND p.tgl_transaksi <= ?"; $par[] = $to   . ' 23:59:59'; }

            // SUMMARY
            $sumQ = $this->db->prepare(
                "SELECT COUNT(p.id) AS total_transaksi,
                        COALESCE(SUM(p.total_penjualan),0) AS total_omzet,
                        COALESCE(SUM(p.diskon),0) AS total_diskon
                 FROM penjualan p $w"
            );
            $sumQ->execute($par);
            $summary = $sumQ->fetch() ?: ['total_transaksi'=>0,'total_omzet'=>0,'total_diskon'=>0];

            // Hitung total modal dari detail penjualan (untuk pendapatan bersih)
            $wDet = str_replace('p.tgl_transaksi', 'pj.tgl_transaksi', $w);
            $parDet = $par;
            $modalQ = $this->db->prepare(
                "SELECT COALESCE(SUM(dp.qty * pr.harga_modal), 0) AS total_modal
                 FROM penjualan pj
                 LEFT JOIN detail_penjualan dp ON dp.id_penjualan = pj.id
                 LEFT JOIN produk pr ON pr.id = dp.id_produk
                 $wDet"
            );
            $modalQ->execute($parDet);
            $modalRow = $modalQ->fetch();
            $totalModal = (float)($modalRow['total_modal'] ?? 0);
            $summary['total_modal'] = $totalModal;
            $summary['pendapatan_bersih'] = (float)$summary['total_omzet'] - $totalModal;

            // TOP PRODUK
            $parTop = $par;
            $topQ = $this->db->prepare(
                "SELECT pr.id, pr.name,
                        COALESCE(SUM(dp.qty),0) AS total_qty,
                        COALESCE(SUM(dp.total),0) AS total_omzet
                 FROM penjualan pj
                 LEFT JOIN detail_penjualan dp ON dp.id_penjualan = pj.id
                 LEFT JOIN produk pr ON pr.id = dp.id_produk
                 $wDet
                 GROUP BY pr.id, pr.name
                 ORDER BY total_omzet DESC
                 LIMIT 10"
            );
            $topQ->execute($parTop);
            $topProduk = $topQ->fetchAll() ?: [];

            // KASIR
            $kasirQ = $this->db->prepare(
                "SELECT u.id, u.name,
                        COUNT(p.id) AS total_transaksi,
                        COALESCE(SUM(p.total_penjualan),0) AS total_omzet
                 FROM penjualan p
                 LEFT JOIN users u ON u.id = p.id_user
                 $w GROUP BY u.id, u.name ORDER BY total_omzet DESC"
            );
            $kasirQ->execute($par);
            $kasir = $kasirQ->fetchAll() ?: [];

            // TRANSAKSI
            $trxQ = $this->db->prepare(
                "SELECT p.id, p.kode_transaksi, p.tgl_transaksi, p.total_penjualan, p.diskon,
                        u.name AS nama_kasir
                 FROM penjualan p
                 LEFT JOIN users u ON u.id = p.id_user
                 $w ORDER BY p.tgl_transaksi DESC LIMIT 500"
            );
            $trxQ->execute($par);
            $transaksi = $trxQ->fetchAll() ?: [];

            $totalItems = 0;
            if (!empty($transaksi)) {
                $ids    = implode(',', array_column($transaksi, 'id'));
                $detQ   = $this->db->query(
                    "SELECT dp.id_penjualan, dp.qty, dp.harga, dp.nilai_diskon, dp.total,
                            pr.name AS nama_produk, pr.sku
                     FROM detail_penjualan dp
                     LEFT JOIN produk pr ON pr.id = dp.id_produk
                     WHERE dp.id_penjualan IN ($ids)"
                );
                $allDet = $detQ->fetchAll();
                $byTrx  = [];
                foreach ($allDet as $d) {
                    $byTrx[$d['id_penjualan']][] = $d;
                    $totalItems += (int)$d['qty'];
                }
                foreach ($transaksi as &$t) $t['detail'] = $byTrx[$t['id']] ?? [];
            }
            $summary['total_items'] = $totalItems;

            echo json_encode([
                'success'    => true,
                'summary'    => $summary,
                'top_produk' => $topProduk,
                'kasir'      => $kasir,
                'transaksi'  => $transaksi,
            ]);
        } catch (Exception $e) {
            http_response_code(500);
            echo json_encode(['success'=>false,'message'=>'Error laporan: '.$e->getMessage()]);
        }
    }
}
