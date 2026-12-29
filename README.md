# Pengelompokan Gaya Belajar dan Perilaku Siswa pada Platform E-Learning Menggunakan Algoritma K-Means Clustering

Aplikasi web analitik berbasis **Open University Learning Analytics Dataset (OULAD)** untuk mengelompokkan gaya belajar dan perilaku siswa pada platform e-learning menggunakan algoritma **K-Means Clustering** (`scikit-learn`).

## Struktur Proyek

- `Data/Oulad/` — Dataset mentah OULAD (`studentInfo.csv`, `studentVle.csv`, `vle.csv`, `assessments.csv`, `studentAssessment.csv`, `studentRegistration.csv`, `courses.csv`).
- `Data/processed/student_features_clustered.csv` — Dataset hasil agregasi 32.593 enrollment siswa beserta 12 fitur perilaku, koordinat PCA 2D, dan label klaster (`K=3..6`).
- `src/Build_dataset.py` — Pipeline rekayasa fitur, standardisasi (`StandardScaler`), evaluasi K-Means (`K=2..8`), PCA 2D, ekspor grafik statis, dan ekspor JSON dashboard.
- `Notebooks/grafik/` — Grafik statis hasil analisis (`evaluasi_k_elbow_silhouette.png`, `pca_cluster_scatter.png`, `distribusi_hasil_per_klaster.png`).
- `server.py` — Server HTTP & REST API Python (`http.server` + `scikit-learn` + `pandas`).
- `web/` — Antarmuka website (`index.html`, `styles.css`, `app.js`, `data/dashboard_data.json`).

## Cara Menjalankan Website

1. (Opsional, jika ingin memproses ulang dataset dari awal):
   ```bash
   python src/Build_dataset.py
   ```
2. Jalankan server website:
   ```bash
   python server.py
   ```
3. Buka browser dan akses `http://127.0.0.1:8000`.
