# EduCluster — Pengelompokan Gaya Belajar dan Perilaku Siswa pada Platform E-Learning (K-Means Clustering)

Aplikasi web analitik berbasis **Open University Learning Analytics Dataset (OULAD)** untuk mengelompokkan gaya belajar dan perilaku siswa pada platform e-learning menggunakan algoritma **K-Means Clustering** (`scikit-learn`).

Tampilan menggunakan desain **Modern Luxury Editorial (Obsidian `#0A0A0A` & Champagne Gold `#D4AF37`)** dengan tipografi **Playfair Display + Plus Jakarta Sans + JetBrains Mono**, halaman awal interaktif (*Topographic Contour Waves*), serta dukungan toggle **Mode Obsidian / Mode Ivory**.

## Fitur Utama

- **Halaman Awal Interaktif:** Latar gelombang kontur topografi emas responsif kursor & klik, kartu pratinjau klaster 3D tilt, count-up statistik, dan pintasan cepat ke setiap bagian dashboard.
- **Konfigurasi Dinamis `K=3..6`:** Mengubah kartu profil klaster, metrik Silhouette/DBI/Inertia, rekomendasi pedagogis, seluruh grafik, dan tabel secara instan.
- **Peta Sebaran Klaster PCA `3D` / `2D`:** Proyeksi `PC1`, `PC2`, `PC3` interaktif yang bisa diputar 360°, zoom, auto-putar, filter per modul/hasil akhir, lengkap dengan posisi centroid dan titik siswa simulasi.
- **Radar Profil Gaya Belajar `3D` / `2D`:** Perbandingan multi-dimensi antar klaster dengan mode putar 3D, sorot/isolasi klaster, dan tooltip hover.
- **Heatmap Centroid 12 Fitur (Z-Score):** Matriks visual rata-rata terstandardisasi seluruh 12 fitur perilaku & asesmen pada setiap klaster.
- **Evaluasi & Distribusi:** Proporsi hasil akhir akademik (`Distinction`, `Pass`, `Fail`, `Withdrawn`), kurva Elbow & Silhouette (`K=2..8`), serta distribusi total klik 20 jenis aktivitas VLE.
- **Analisis & Live Re-Clustering per Modul:** Menjalankan ulang `KMeans` (`scikit-learn`) secara *real-time* pada subset modul `AAA`–`GGG`.
- **Simulasi Prediksi Siswa Baru:** Prediksi klaster dengan jarak Euclidean, bar proporsi gaya belajar ternormalisasi 100% secara langsung, tombol preset, dan visualisasi titik bintang pada peta PCA.
- **Eksplorasi Data Siswa + Export CSV + Modal Detail:** Pencarian, filter, sorting kolom backend, paginasi seluruh `32.593` data siswa, **download CSV** sesuai filter aktif, dan modal detail perbandingan siswa vs rata-rata klaster.

## Struktur Proyek

- `Data/Oulad/` — Dataset OULAD (`studentInfo.csv`, `assessments.csv`, `studentAssessment.csv`, `studentRegistration.csv`, `vle.csv`, `courses.csv`, `OULAD.names`). *Catatan: `studentVle.csv` (`432,8 MB`) dikecualikan via `.gitignore` karena melebihi batas ukuran GitHub (`100 MB`).*
- `Data/processed/student_features_clustered.csv` — Dataset hasil agregasi `32.593` enrollment siswa beserta 12 fitur perilaku, PCA, dan label klaster (`K=3..6`).
- `src/Build_dataset.py` — Pipeline rekayasa fitur, `StandardScaler`, evaluasi K-Means (`K=2..8`), PCA, grafik statis, dan ekspor JSON dashboard.
- `Notebooks/grafik/` — Grafik statis hasil analisis (`evaluasi_k_elbow_silhouette.png`, `pca_cluster_scatter.png`, `distribusi_hasil_per_klaster.png`).
- `server.py` — Server HTTP & REST API Python (`/api/health`, `/api/dashboard`, `/api/students`, `/api/students/export`, `/api/predict`, `/api/recluster`).
- `web/` — Frontend (`index.html`, `styles.css`, `app.js`, `data/dashboard_data.json`).
- `requirements.txt` — Daftar dependensi Python.

## Cara Menjalankan

1. Pasang dependensi Python:
   ```bash
   pip install -r requirements.txt
   ```
2. (Opsional) Jalankan ulang pipeline dari dataset mentah OULAD (unduh `studentVle.csv` dari [situs resmi OULAD](https://analyse.kmi.open.ac.uk/open_dataset) dan letakkan di `Data/Oulad/`):
   ```bash
   python src/Build_dataset.py
   ```
3. Jalankan server website:
   ```bash
   python server.py
   ```
4. Buka browser di `http://127.0.0.1:8000`.
