# FAMILY RUSH · Perwira 4

Game live multi-HP untuk 31 Desember 2026. Halaman berdiri sendiri; data absensi dan data induk jamaah tetap digunakan sebagai sumber identitas.

## Halaman dan akses
- `index.html`: satu kolom kode absen atau pencarian nama seperti UBAID. Satu DID dihitung sekali meskipun masuk dari beberapa HP. Keluarga mengikuti data jamaah.
- `admin.html`: hanya identitas Setyo Nugroho, DID 4075, dengan verifikasi PIN UBAID yang aktif. Sesi pengurus lain dan login username/password lama tidak memberi akses panitia.
- `layar.html`: buka tautan berkunci dari panel panitia. Bagikan tautan peserta, bukan tautan layar.

## Acara resmi
Pendaftaran 31 Desember 2026 pukul 19.50 sampai sebelum 20.00 WIB, mengikuti server. Setelah tutup, panitia klik **Bentuk Tim**. Keluarga dengan minimal tiga peserta tetap utuh; keluarga kecil diacak menjadi tim minimal tiga tanpa memecah keluarga. Sisa keluarga kecil bergabung ke tim terkecil. Minimal tiga peserta total diperlukan.

Tidak ada ketua maupun pemilihan ketua. Setelah tim terbentuk panitia langsung klik **Mulai Game**. Setiap anggota mengirim jawaban sendiri dari HP masing-masing. Jawaban pertama terkunci dan waktunya dicatat server. Peserta lama dapat menyambung kembali setelah penutupan; peserta baru tidak dapat mendaftar lagi.

20 tantangan dalam empat bagian, masing-masing lima:
1. Dalil Al-Qur’an dan hadis beserta penerapannya. Rujukan ditampilkan saat pembahasan.
2. Semangat ibadah, tabayun, sikap santun menghadapi kritik, dan manfaat bagi sesama. Skenario tidak menyatakan adanya peristiwa aktual LDII–MUI.
3. Matematika: persentase bertingkat, rata-rata, laju kerja, luas, pola bilangan.
4. Lima game: Pukul Tikus, Pohon Kebaikan, Perjalanan Ngaji, Rumah yang Mendukung, Langkah Anak Berbakti.

Kuis **10 detik per soal**. Game memiliki persiapan tiga detik lalu durasi 18/18/24/30/30 detik. Tikus dan pohon +1 tepat/−1 keliru, minimum nol. Runner: bintang +1, rintangan −1, jalur kosong 0. Motor berdua memakai helm lalu mogok, tokoh melanjutkan berjalan. Pilihan keluarga: lima keputusan, masing-masing enam detik, +1 tepat. Semua tahapan dan skor dihitung server. Satu input pertama per tahap terkunci. Tokoh mengikuti jenis kelamin pada identitas peserta sendiri bila tersedia, dan dapat dipilih ulang tanpa mengubah data jamaah.

## Penilaian
Nilai kuis adalah 1 bila benar dan 0 bila salah. Nilai setiap game adalah poin bersih dibagi target maksimum, dibatasi 0–1. Setiap tantangan memiliki bobot sama. Nilai tim merupakan rata-rata seluruh anggota terdaftar dan seluruh tantangan; peserta yang tidak bermain bernilai nol.

Peringkat pertama membandingkan rata-rata nilai tertinggi, lalu rata-rata waktu respons terendah, sebelum pembulatan tampilan. Waktu kuis dihitung dari pembukaan soal hingga permintaan diterima server; waktu game dihitung dari awal setiap langkah hingga input diterima server. Waktu di HP/laptop dikoreksi terhadap server agar jam perangkat yang salah tidak mempengaruhi hasil. Langkah/jawaban kosong mendapat waktu sepuluh detik. Catatan waktu tiap peserta ditampilkan sampai tiga angka desimal dalam detik. Jika nilai dan waktu persis sama, UUID tim memberi urutan stabil.

Tabel `fr_game_action` menyimpan input per peserta/tantangan/langkah; klien tidak mengirim angka skor. Server memvalidasi fase, sesi, tim, nomor tantangan, rentang pilihan dan jendela langkah. Toleransi kedatangan akhir langkah 350 ms; tenggat tantangan tetap mutlak. Tidak ada mutasi skor dari dashboard peserta.

Top Chart diperbarui setelah setiap soal. Setelah soal terakhir selesai, panitia klik **Tutup Permainan · Tampilkan Podium**. Podium tidak muncul otomatis; animasi juara 1, 2, dan 3 berjalan setelah tombol itu diklik.

## Layar utama
Sebelum registrasi: countdown pembukaan. Saat registrasi: QR dinamis, tautan, countdown penutupan, jumlah peserta dan nama pendaftar. Setelah tutup: menunggu pembentukan tim. Saat permainan: dua bagian, Top Chart dan status/soal/progres jawaban. Akhir: podium animasi dan hasil akhir. Layar kecil menumpuk kedua bagian agar tetap terbaca; preferensi reduced-motion dihormati.

## Latihan
Panel panitia menyediakan **Buat sesi latihan**. Pendaftaran berlangsung sepuluh menit dan dapat ditutup lebih awal khusus latihan. Gunakan sesi latihan baru untuk bank 20 tantangan. Tombol **Latihan 5 game saja** membuat sesi terpisah yang langsung memuat game tanpa 15 kuis pembuka. Data latihan lama tetap tersimpan; data acara resmi terpisah. QR mengikuti sesi yang dipilih.

## Implementasi dan validasi
Halaman statis; QR memakai salinan lokal qrcodejs 1.0.0. API `public.family_rush` memanggil dispatcher private. Tabel game memakai RLS, tanpa akses tabel langsung bagi anon/authenticated. Server memvalidasi sesi, lingkup PW4, tenggat, fase dan keanggotaan. Mutasi penting mengunci baris acara. Bank soal dan kunci dikonfigurasi langsung di database, tidak diterbitkan dalam aset publik.

- Tes SQL transaksi rollback: tim ukuran 3/4/5, keluarga utuh, jawaban individual terkunci, waktu sepuluh detik, penolakan jawaban terlambat dan tahap ingatan, normalisasi skor, nonrespons, dua belas soal versi sebelumnya dan dua puluh tantangan baru dan penutupan podium manual.
- Tes DOM: jawaban setiap anggota, countdown–QR–penutupan, layar terbagi, progres, podium hanya saat selesai dan animasi tidak berulang setiap polling.
- Regresi login: kolom dan fokus tetap stabil selama polling, sesi kosong/kedaluwarsa.
- Pemeriksaan sintaks JavaScript. Browser visual penuh belum diuji karena binary Chromium tidak tersedia pada lingkungan kerja.

Polling 1,5 detik; countdown lokal dikoreksi terhadap waktu server. Tidak ada audio.


## Versi hijau-kuning v6
Tema hijau terang dan kuning, garis merah putih Indonesia. `bright.css` memuat tema dan ilustrasi CSS asli; `minigames.js` adalah mesin game tanpa audio/dependensi eksternal. Node game dipertahankan saat polling sehingga karakter, input dan animasi tidak diulang. Kontrol mouse/touch/keyboard tersedia sesuai game.

Pengujian tambahan mencakup kelima game, pohon berbuah, pergantian motor ke berjalan, tokoh perempuan, input pertama terkunci, waktu pribadi, polling stabil, skor parsial/penalti/anggota tidak bermain, redaksi kunci cerita, dan podium manual setelah 20 tantangan. Hasil latihan lama dipertahankan.
