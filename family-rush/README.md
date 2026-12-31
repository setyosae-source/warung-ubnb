# FAMILY RUSH · Perwira 4

Game live multi-HP untuk 31 Desember 2026. Halaman berdiri sendiri; data absensi dan data induk jamaah tetap digunakan sebagai sumber identitas.

## Halaman dan akses
- `index.html`: satu kolom kode absen atau pencarian nama seperti UBAID. Satu DID dihitung sekali meskipun masuk dari beberapa HP. Keluarga mengikuti data jamaah.
- `admin.html`: hanya identitas Setyo Nugroho, DID 4075, dengan verifikasi PIN UBAID yang aktif. Sesi pengurus lain dan login username/password lama tidak memberi akses panitia.
- `layar.html`: buka tautan berkunci dari panel panitia. Bagikan tautan peserta, bukan tautan layar.

## Acara resmi
Pendaftaran 31 Desember 2026 pukul 19.50 sampai sebelum 20.00 WIB, mengikuti server. Setelah tutup, panitia klik **Bentuk Tim**. Keluarga dengan minimal tiga peserta tetap utuh; keluarga kecil diacak menjadi tim minimal tiga tanpa memecah keluarga. Sisa keluarga kecil bergabung ke tim terkecil. Minimal tiga peserta total diperlukan.

Tidak ada ketua maupun pemilihan ketua. Setelah tim terbentuk panitia langsung klik **Mulai Game**. Setiap anggota mengirim jawaban sendiri dari HP masing-masing. Jawaban pertama terkunci dan waktunya dicatat server. Peserta lama dapat menyambung kembali setelah penutupan; peserta baru tidak dapat mendaftar lagi.

12 soal, tiga babak: Mata Elang, Ingatan Keluarga, Rebut Puncak, masing-masing empat soal. Waktu menjawab **10 detik per soal**. Babak ingatan menampilkan gambar enam detik terlebih dahulu, kemudian gambar disembunyikan dan waktu menjawab sepuluh detik dimulai. Kunci jawaban baru dikirim setelah waktu habis.

## Penilaian
Untuk setiap soal, persentase benar dan waktu rata-rata dihitung terhadap seluruh anggota terdaftar dalam tim. Tidak menjawab dihitung salah dengan waktu sepuluh detik. Waktu jawaban salah tetap dicatat. Hasil seluruh soal dirata-ratakan; peringkat ditentukan persentase benar tertinggi lalu waktu rata-rata tercepat. Tim besar tidak mendapat keunggulan dari jumlah jawaban mentah. Jika seluruh nilai sama, UUID tim mengurutkan hasil secara stabil.

Top Chart diperbarui setelah setiap soal. Setelah soal terakhir selesai, panitia klik **Tutup Permainan · Tampilkan Podium**. Podium tidak muncul otomatis; animasi juara 1, 2, dan 3 berjalan setelah tombol itu diklik.

## Layar utama
Sebelum registrasi: countdown pembukaan. Saat registrasi: QR dinamis, tautan, countdown penutupan, jumlah peserta dan nama pendaftar. Setelah tutup: menunggu pembentukan tim. Saat permainan: dua bagian, Top Chart dan status/soal/progres jawaban. Akhir: podium animasi dan hasil akhir. Layar kecil menumpuk kedua bagian agar tetap terbaca; preferensi reduced-motion dihormati.

## Latihan
Panel panitia menyediakan **Buat sesi latihan**. Pendaftaran berlangsung sepuluh menit dan dapat ditutup lebih awal khusus latihan. Gunakan sesi latihan baru untuk mencoba penilaian individual. Data latihan lama tetap tersimpan; data acara resmi terpisah. QR mengikuti sesi yang dipilih.

## Implementasi dan validasi
Halaman statis; QR memakai salinan lokal qrcodejs 1.0.0. API `public.family_rush` memanggil dispatcher private. Tabel game memakai RLS, tanpa akses tabel langsung bagi anon/authenticated. Server memvalidasi sesi, lingkup PW4, tenggat, fase dan keanggotaan. Mutasi penting mengunci baris acara. Bank soal dan kunci dikonfigurasi langsung di database, tidak diterbitkan dalam aset publik.

- Tes SQL transaksi rollback: tim ukuran 3/4/5, keluarga utuh, jawaban individual terkunci, waktu sepuluh detik, penolakan jawaban terlambat dan tahap ingatan, normalisasi skor, nonrespons, dua belas soal dan penutupan podium manual.
- Tes DOM: jawaban setiap anggota, countdown–QR–penutupan, layar terbagi, progres, podium hanya saat selesai dan animasi tidak berulang setiap polling.
- Regresi login: kolom dan fokus tetap stabil selama polling, sesi kosong/kedaluwarsa.
- Pemeriksaan sintaks JavaScript. Browser visual penuh belum diuji karena binary Chromium tidak tersedia pada lingkungan kerja.

Polling 1,5 detik; countdown lokal dikoreksi terhadap waktu server. Tidak ada audio.
