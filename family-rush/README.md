# FAMILY RUSH · Perwira 4

Game live multi-HP untuk 31 Desember 2026. Halaman baru berdiri sendiri dan tidak mengubah absensi maupun data induk jamaah.

## Halaman
- `index.html`: peserta, satu kolom kode absen empat digit atau pencarian nama seperti UBAID. Satu DID dihitung sekali meskipun masuk dari beberapa HP. Keluarga mengikuti `jamaah_desa.keluarga_id`; data tanpa keluarga masuk sebagai satu peserta yang dapat digabung.
- `admin.html`: login kode absen atau pencarian nama; hanya identitas Setyo Nugroho yang dapat menjadi panitia. PIN/kunci login menggunakan modul UBAID yang sudah aktif, kemudian server memvalidasi pemilik terverifikasi. Akun pengurus lain dan sesi username/password lama tidak diberi akses panitia.
- `layar.html`: layar proyektor dengan key khusus. Buka tautan dari panel panitia. Jangan membagikan link layar sebagai link peserta.

## Acara resmi
Pendaftaran 31 Desember 2026 pukul 19.50 sampai sebelum 20.00 WIB, divalidasi server. Panitia menyalin link atau menampilkan QR. Setelah waktu habis, klik **Bentuk Tim**. Keluarga berisi minimal tiga peserta tetap utuh; keluarga kecil diacak menjadi tim minimal tiga tanpa memecah keluarga. Sisa keluarga kecil bergabung ke tim terkecil. Minimal tiga peserta total diperlukan.

Klik **Mulai pilih ketua** untuk hitung mundur 30 detik. Suara terbanyak menang; hasil seri atau tanpa suara dipilih acak. Pemilihan selesai otomatis pada permintaan pembaruan pertama sesudah tenggat. Setelah nama ketua tampil, klik **Mulai game**.

Anggota memilih usulan lewat HP. Ketua juga memilih usulan sendiri, lalu mengirim jawaban final. Jawaban resmi pertama terkunci; hanya ketua yang dapat mengirim. Semua anggota menerima hasil yang sama. Putus koneksi tidak menghapus peserta atau poin; identitas terdaftar dapat masuk kembali setelah penutupan, peserta baru tidak.

12 soal dalam tiga babak: Mata Elang (4), Ingatan Keluarga (4), Rebut Puncak (4). Soal biasa 20 detik. Babak ingatan menampilkan gambar 6 detik, menyembunyikannya, kemudian membuka pertanyaan selama 20 detik. Waktu dan kunci jawaban disimpan di server; gambar tidak dikirim pada tahap menjawab dan kunci tidak dikirim sebelum hasil dibuka.

Babak 1–2: benar 100 poin; babak 3: benar 150 poin. Bonus kecepatan 0–20 poin. Peringkat: total poin, jumlah benar, lalu total waktu menjawab; ID tim mengurutkan hasil yang sepenuhnya sama secara stabil. Top Chart diperbarui setelah setiap soal. Selesai soal 12, klik **Tampilkan podium**. Tiga tim teratas menerima tiga hadiah.

## Latihan
Panel panitia menyediakan **Buat sesi latihan**. Pendaftaran latihan berlangsung 10 menit dan dapat ditutup lebih awal dengan tombol khusus latihan. Peserta menggunakan link latihan dan identitas jamaah yang sama, tetapi semua pendaftaran, tim dan skor terpisah dari acara resmi. QR statis khusus acara resmi; gunakan salinan link untuk latihan.

## Implementasi
Halaman statis tanpa dependensi runtime eksternal. QR SVG dibuat lokal. API `public.family_rush` memanggil dispatcher di schema private. Semua tabel game memakai RLS dan tidak memberikan akses tabel langsung kepada anon/authenticated. Dispatcher memvalidasi token peserta atau sesi pengurus, lingkup PW4, tenggat, fase, keanggotaan tim dan ketua. Mutasi permainan dikunci pada row acara agar pembentukan tim dan jawaban final tidak berlomba.

Bank soal telah dikonfigurasi langsung di database; kunci jawaban tidak disertakan dalam aset publik. Sesi uji menyalin bank soal server. Jangan menambahkan file JSON kunci jawaban ke halaman publik.

## Validasi
- SQL transaksi yang di-rollback: minimal tim, keluarga tidak dipecah, semua peserta tertampung, pembentukan ulang ditolak, ketua otomatis, anggota tak bisa kirim final, jawaban resmi terkunci, skor benar, kunci tidak bocor, tahap ingatan, jawaban basi ditolak.
- SQL transaksi yang di-rollback: pendaftaran sebelum waktu ditolak, satu identitas tidak dihitung ganda, peserta lama bisa menyambung kembali, peserta baru ditolak setelah penutupan.
- Tes DOM: login peserta, voting ketua, usulan anggota, tombol khusus ketua, kunci jawaban final, tahap ingatan, tombol pembentukan tim mengikuti waktu server.
- `node --check` lolos. Browser visual penuh belum diuji karena binary Chromium tidak tersedia pada lingkungan kerja.

Polling sinkronisasi 1,5 detik; timer lokal dikoreksi terhadap waktu server. Tidak ada musik atau efek audio.
