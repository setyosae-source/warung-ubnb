# PPG Online V1.4

Login menampilkan hasil pencarian nama sebagai tombol langsung di bawah isian, mendukung keyboard, dan membatalkan pilihan identitas ketika teks diubah. Pilihan modul kembali memakai kartu sambutan dengan ikon, rincian fitur, dan tombol masuk.

Navigasi Pilihan modul, mode orang tua, mode guru/pengurus, dan Chat Konsultasi berada sebaris. Guru/pengurus yang memiliki hak workspace langsung membuka runtime PPG Perwira existing, tanpa layar monitoring pengganti. Batas peran dan penyimpanan existing tetap berlaku. Nama anak dipilih di bagian kedua, diikuti nama terpilih dan kalender.

Akun tanpa anak dapat membuka bagian pertama sebagai raport ketertiban pribadi per bulan. RPC baru `ppg_online_personal_report` hanya memakai identitas sesi modul yang valid, tanpa parameter DID. Sumber kewajiban dan status mengikuti `raport_v2_parent`, termasuk batas waktu kegiatan yang sudah berjalan. Tidak membuat publikasi resmi atau mengubah kehadiran.

Chat Konsultasi memakai daftar percakapan, panel ruang pesan, balon pesan beserta pengirim/waktu, dan kolom balasan sebelum tindak lanjut. Formulir ruang baru dan tindak lanjut ditutup secara default. Pembaruan otomatis setiap 3 detik ketika halaman aktif, tetap dengan PIN dan batas anggota existing. Ini polling, bukan subscription Realtime. Foto yang telah dimuat tidak ditambahkan berulang saat polling. Tidak ada pesan uji dikirim ke jamaah nyata.

Keluar akun membersihkan sesi modul, sesi Dashboard, token Absen, grant, dan ingatan login sebelum kembali ke login Dashboard Kelompok. Pencabutan push tidak dapat menahan navigasi keluar lebih dari 1,5 detik.

Validasi: seluruh suite `npm test --prefix tests` lulus, termasuk pencarian nama, pembatalan pilihan lama, raport tanpa anak, pembukaan workspace langsung, composer chat dan pengiriman dengan API sintetis, pembersihan sesi. SQL UAT berjalan dalam transaksi rollback dan mencakup laporan sendiri, guru tanpa anak, bulan tidak valid/future, dan penolakan entry akun berbeda. Preview lokal menyajikan dokumen berbeda dari checkout serta tidak dapat dihubungi dari executor, sehingga tidak digunakan sebagai bukti visual versi baru.

## Penerbitan terintegrasi V1.4.1

Mode pengurus memiliki Laporan → Raport Bulanan di menu PPG Perwira serta tombol Laporan pada navigasi Online. Formulir langsung memakai akun terpilih, lingkup dari profil server, tanggal mulai/akhir, dan RPC `raport_v2_publish` existing. Grant verifikasi saat masuk modul dipakai kembali; jika belum diverifikasi, penerbitan memerlukan pemeriksaan Kunci Login tanpa opsi lewati. Tidak ada API atau hak publikasi baru. Seluruh penolakan grant/scope tetap ditegakkan oleh RPC existing.

Tes tambahan meliputi scope kelompok/Desa, non-pengurus, input periode salah, pembatalan, submit ganda, verifikasi wajib ketika masuk tanpa PIN, serta jumlah hasil. Pengujian memakai API sintetis; tidak menerbitkan raport atau mengirim pesan kepada jamaah nyata.
