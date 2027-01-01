# FAMILY RUSH · Perwira 4 · v9

Game kelompok untuk sesi yang dapat dipakai ulang. Arsip acara Perwira 4 tanggal 31 Desember 2026 tetap tersimpan. Pendaftaran resmi dibuka manual oleh panitia melalui **Buka Pendaftaran · 10 menit**. Tidak dibuka otomatis pukul 19.50. Sebelum dibuka, layar menunggu tanpa QR/countdown. Setelah dibuka, QR dan countdown maksimal sepuluh menit muncul. Panitia dapat menekan **Tutup Pendaftaran** kapan saja sebelum tenggat; setelah tutup langsung dapat membentuk tim. Pembukaan ulang/reset tenggat ditolak. Semua validasi mengikuti server. Minimal tiga peserta per tim: satu keluarga berisi tiga peserta atau lebih tetap utuh; keluarga kecil digabung acak tanpa dipecah. Semua anggota menjawab/bermain sendiri. Tidak ada ketua.

## Identitas dan akses
- Peserta: `index.html`, kode absen atau pencarian nama UBAID; satu DID dihitung sekali. Peserta terdaftar dapat menyambung kembali sesudah penutupan.
- Panitia: `admin.html`, hanya identitas Setyo Nugroho (DID 4075), verifikasi PIN UBAID yang aktif. Login pengurus lain/sesi lama tidak memberi akses panitia.
- Proyektor: `layar.html`, tautan berkunci dari panel panitia. Jangan bagikan tautan proyektor kepada peserta.

## Bank aktif
Empat bagian, masing-masing lima tantangan. Lima dalil/ibadah yang umum; lima sikap semangat beramal dan santun; lima matematika dasar; lima game. Teks dan pilihan dipendekkan untuk dibaca dalam sepuluh detik. Rujukan ayat/hadis tampil pada pembahasan. Bank jawaban hanya disimpan server, tidak diterbitkan pada aset publik.

## Waktu dan game
Kuis: sepuluh detik menjawab. Semua game baru diawali sepuluh detik membaca petunjuk; input ditolak server selama tahap ini.

- Pukul Tikus: dua puluh detik, dua puluh kemunculan. Tepat +1; salah −1; nilai akhir minimum nol. Tikus yang terpukul memiliki animasi, bintang dan efek pukulan.
- Perjalanan Ngaji: dua puluh detik, dua puluh tahap. Bintang +1, rintangan −1, jalur kosong 0. Motor berdua memakai helm, kemudian mogok dan dilanjutkan berjalan. Mouse/touch/keyboard, gerakan kaki, latar bergerak, asap, kilatan koleksi dan benturan.
- Pohon Kebaikan: tanpa batas waktu. Sembilan perawatan benar sampai berbuah. Salah tidak menurunkan pertumbuhan; boleh mencoba lagi. Server mencatat waktu penyelesaian.
- Rumah yang Mendukung dan Langkah Anak Berbakti: masing-masing lima keputusan tanpa batas waktu. Salah dapat direnungkan dan dicoba lagi. Pilihan benar menampilkan hikmah; peserta menekan **Lanjut renungan** setelah siap. Pilihan dan layar tidak berganti sendiri karena waktu. Waktu total penyelesaian dicatat, termasuk jeda refleksi sebelum lanjut.

Tantangan tanpa batas waktu berakhir otomatis setelah seluruh peserta selesai. Panitia memiliki **Tutup tantangan · nilai progres** untuk peserta terputus/belum selesai. Progres yang sudah masuk dinilai; peserta yang belum selesai tidak dianggap menyelesaikan tantangan.

## Penilaian
Tiap tantangan berbobot sama. Nilai kuis: benar 1, salah 0. Game berdurasi tetap: poin bersih dibagi target, dibatasi 0–1. Game penyelesaian: tahapan benar dibagi target; selesai penuh bernilai 1. Nilai tim dirata-ratakan terhadap seluruh anggota terdaftar, termasuk yang tidak bermain (nilai 0).

Peringkat: nilai rata-rata tertinggi, kemudian waktu rata-rata terendah sebelum pembulatan. Waktu kuis dari pembukaan sampai permintaan diterima server. Game berdurasi tetap memakai waktu respons rata-rata per kemunculan; yang terlewat diberi sepuluh detik. Game penyelesaian memakai waktu total sampai tuntas; saat ditutup manual, waktu peserta belum selesai setidaknya satu detik lebih lambat dari waktu penutupan (minimum sepuluh detik). Jam di HP/laptop dikoreksi terhadap server. Catatan waktu tampil hingga tiga desimal dalam detik. UUID tim memberi urutan stabil bila seluruh nilai dan waktu persis sama.

Setelah tantangan terakhir selesai, panitia klik **Tutup Permainan · Tampilkan Podium**. Podium 1–3 tidak muncul otomatis. Top Chart dan status berdampingan pada desktop, menumpuk pada layar kecil.

## Latihan
**Buat sesi latihan · 20 tantangan** menyalin bank aktif. **Latihan 5 game saja** melewati lima belas kuis. Setiap latihan memiliki pendaftaran sepuluh menit yang dapat ditutup lebih awal, tautan dan QR sendiri. Buat latihan baru untuk versi bank baru. Latihan lama dipertahankan.

## Implementasi dan verifikasi
Tema hijau terang/kuning dengan aksen merah putih. Ilustrasi/animasi CSS asli; tanpa audio. Tokoh mengikuti gender peserta sendiri bila tersedia dan dapat dipilih ulang tanpa mengubah data jamaah. Node game dipertahankan selama polling, termasuk jeda refleksi.

Tabel game berada di schema private dengan RLS dan akses langsung dicabut. API memvalidasi sesi, lingkup acara, tim, tahap, nomor tantangan dan tenggat. `fr_game_run` menyimpan progres penyelesaian; `fr_game_attempt` menyimpan permintaan ber-ID unik untuk mencegah retry menggandakan progres. Klien tidak menentukan skor atau waktu resmi. Kunci cerita disembunyikan sampai pembahasan; umpan balik diberikan hanya untuk pilihan yang dikirim peserta.

Tes SQL transaksi rollback: kuis sepuluh detik, petunjuk terlihat selama persiapan sepuluh detik, input awal ditolak, game dua puluh detik, tanpa deadline untuk penyelesaian, salah tidak merusak pohon, retry idempoten, langkah tidak bisa dilompati, waktu selesai lebih dari dua puluh detik, selesai otomatis, penutupan hanya panitia, progres parsial, normalisasi seluruh anggota dan podium manual. Tes DOM: lima game, efek pukulan, pertumbuhan sampai berbuah, jeda refleksi tanpa pergantian otomatis, waktu beku saat selesai, adegan tidak diulang polling, kontrol laptop, QR, podium dan regresi fokus login. Pengujian browser interaktif seluruh game belum dilakukan; tes DOM dan SQL berjalan terpisah.

Pengujian pembukaan manual: melewati jadwal lama tetap tidak membuka pendaftaran; hanya panitia dapat membuka/menutup; jendela sepuluh menit dimulai saat tombol ditekan; penutupan awal menolak pendaftar baru; peserta lama tetap dapat tersambung; pembentukan tim setelah penutupan; QR/countdown mengikuti fase tanpa menghapus fokus input identitas.

## Sesi umum dan pengaturan v9
Panitia memilih **Buat sesi baru**, memberi nama, memilih peserta **Umum** atau **UBAID**, mode soal **Otomatis** atau **Dikendalikan panitia**, serta durasi pendaftaran 1–180 menit. Sesi baru memakai bank aktif dan memiliki kode enam karakter, tautan, peserta dan hasil terpisah. Pengaturan peserta/durasi disimpan sebelum membuka pendaftaran; panitia tetap dapat menutupnya lebih awal.

Halaman peserta tanpa parameter acara membuka lobi kode sesi. Link/QR dengan event UUID tetap langsung membuka sesi, termasuk arsip. Peserta umum memasukkan nama dan memilih ikut sendiri, membuat keluarga/tim, atau bergabung lewat kode keluarga/tim pada sesi yang sama. Tidak memerlukan kode UBAID. Gender tokoh dipilih sendiri. Kelompok tiga orang atau lebih tetap bersama; kelompok kecil digabung mengikuti aturan tim yang ada.

Kunci perangkat acak dan token peserta umum disimpan lokal agar halaman bisa disambungkan kembali; kunci perangkat hanya disimpan sebagai hash di tabel private. Pengulangan pendaftaran dari kunci yang sama tidak menambah orang atau mengganti identitas, termasuk setelah pendaftaran ditutup. Satu perangkat/profil browser mewakili satu peserta per sesi. Data UBAID dan akses panitia tidak diubah.

Mode otomatis dimulai setelah panitia membentuk tim dan menekan Mulai Game. Sesudah hasil/pembahasan tampil lima detik, server membuka soal berikutnya. Game tanpa batas waktu tetap menunggu peserta selesai atau penutupan oleh panitia; tidak dipotong otomatis. Panitia dapat beralih ke manual/otomatis saat permainan berlangsung. Podium akhir tetap dipicu tombol panitia. Pergantian otomatis diproses pada pembaruan status berikutnya, sehingga layar/perangkat yang terhubung menjaga alur berjalan.

Regresi tambahan: pendaftaran umum tanpa UBAID, keluarga lintas perangkat tetapi terisolasi per sesi, pengulangan kunci perangkat, penyambungan setelah tutup, pembatasan akses panitia, durasi terkonfigurasi, transisi otomatis yang tidak ganda, kembali ke manual, game tanpa deadline dan podium akhir. Tes DOM mencakup lobi, formulir umum, token lokal, kode keluarga, serta fokus/isian pengaturan yang bertahan selama polling.
