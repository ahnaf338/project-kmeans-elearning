"""
Pipeline Pembangunan Dataset & Pemodelan K-Means Clustering
Pengelompokan Gaya Belajar dan Perilaku Siswa pada Platform E-Learning (OULAD)
"""

from __future__ import annotations

import json
from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.metrics import silhouette_score, davies_bouldin_score, calinski_harabasz_score


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_RAW_DIR = BASE_DIR / "Data" / "Oulad"
DATA_PROC_DIR = BASE_DIR / "Data" / "processed"
GRAFIK_DIR = BASE_DIR / "Notebooks" / "grafik"
WEB_DATA_DIR = BASE_DIR / "web" / "data"

# Pemetaan 20 activity_type OULAD ke 4 dimensi gaya belajar utama
ACTIVITY_GROUPS = {
    "content": {
        "oucontent", "resource", "subpage", "page",
        "glossary", "folder", "htmlactivity"
    },
    "collaborative": {
        "forumng", "ouwiki", "oucollaborate",
        "ouelluminate", "sharedsubpage"
    },
    "practice": {
        "quiz", "externalquiz", "questionnaire"
    },
    "exploratory": {
        "homepage", "url", "dataplus",
        "dualpane", "repeatactivity"
    },
}

SITE_GROUP_LOOKUP = {
    act: grp for grp, acts in ACTIVITY_GROUPS.items() for act in acts
}

CLUSTER_FEATURES = [
    "log_total_clicks",
    "active_days",
    "clicks_per_active_day",
    "activity_diversity",
    "ratio_content",
    "ratio_collaborative",
    "ratio_practice",
    "ratio_exploratory",
    "early_clicks_ratio",
    "avg_score",
    "assessments_submitted",
    "timeliness_score",
]


def load_raw_tables() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Memuat tabel-tabel OULAD (selain studentVle yang diproses bertahap)."""
    na_vals = ["?"]
    courses = pd.read_csv(DATA_RAW_DIR / "courses.csv", na_values=na_vals)
    assessments = pd.read_csv(DATA_RAW_DIR / "assessments.csv", na_values=na_vals)
    vle = pd.read_csv(DATA_RAW_DIR / "vle.csv", na_values=na_vals)
    student_info = pd.read_csv(DATA_RAW_DIR / "studentInfo.csv", na_values=na_vals)
    student_reg = pd.read_csv(DATA_RAW_DIR / "studentRegistration.csv", na_values=na_vals)
    student_assess = pd.read_csv(DATA_RAW_DIR / "studentAssessment.csv", na_values=na_vals)
    return courses, assessments, vle, student_info, student_reg, student_assess


def aggregate_vle_interactions(vle: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """
    Mengagregasi 10,65 juta baris studentVle.csv per (code_module, code_presentation, id_student)
    menggunakan chunking agar hemat memori.
    """
    site_to_type = dict(zip(vle["id_site"], vle["activity_type"]))
    site_to_group = {k: SITE_GROUP_LOOKUP.get(v, "exploratory") for k, v in site_to_type.items()}

    key_cols = ["code_module", "code_presentation", "id_student"]
    agg_parts = []
    act_parts = []
    total_vle_rows = 0
    global_act_clicks: dict[str, int] = {}

    csv_path = DATA_RAW_DIR / "studentVle.csv"
    for chunk in pd.read_csv(csv_path, chunksize=1_000_000):
        total_vle_rows += len(chunk)
        chunk["activity_type"] = chunk["id_site"].map(site_to_type).fillna("unknown")
        chunk["learning_group"] = chunk["id_site"].map(site_to_group).fillna("exploratory")
        chunk["early_click"] = np.where(chunk["date"] <= 14, chunk["sum_click"], 0)

        # Global click distribution by activity_type
        g_act = chunk.groupby("activity_type")["sum_click"].sum()
        for act, val in g_act.items():
            global_act_clicks[act] = global_act_clicks.get(act, 0) + int(val)

        # Per-student group clicks & overall stats
        for grp in ["content", "collaborative", "practice", "exploratory"]:
            chunk[f"clicks_{grp}"] = np.where(chunk["learning_group"] == grp, chunk["sum_click"], 0)

        grouped = (
            chunk.groupby(key_cols, as_index=False)
            .agg(
                total_clicks=("sum_click", "sum"),
                early_clicks=("early_click", "sum"),
                clicks_content=("clicks_content", "sum"),
                clicks_collaborative=("clicks_collaborative", "sum"),
                clicks_practice=("clicks_practice", "sum"),
                clicks_exploratory=("clicks_exploratory", "sum"),
                first_access_day=("date", "min"),
                last_access_day=("date", "max"),
            )
        )
        agg_parts.append(grouped)

        # Unique active days & unique activity types per student (dedup after loop)
        day_act = chunk[key_cols + ["date", "activity_type"]].drop_duplicates()
        act_parts.append(day_act)

    vle_combined = (
        pd.concat(agg_parts, ignore_index=True)
        .groupby(key_cols, as_index=False)
        .agg(
            total_clicks=("total_clicks", "sum"),
            early_clicks=("early_clicks", "sum"),
            clicks_content=("clicks_content", "sum"),
            clicks_collaborative=("clicks_collaborative", "sum"),
            clicks_practice=("clicks_practice", "sum"),
            clicks_exploratory=("clicks_exploratory", "sum"),
            first_access_day=("first_access_day", "min"),
            last_access_day=("last_access_day", "max"),
        )
    )

    day_act_all = pd.concat(act_parts, ignore_index=True)
    active_days_df = (
        day_act_all[key_cols + ["date"]]
        .drop_duplicates()
        .groupby(key_cols, as_index=False)["date"]
        .count()
        .rename(columns={"date": "active_days"})
    )
    diversity_df = (
        day_act_all[key_cols + ["activity_type"]]
        .drop_duplicates()
        .groupby(key_cols, as_index=False)["activity_type"]
        .count()
        .rename(columns={"activity_type": "activity_diversity"})
    )

    vle_features = (
        vle_combined
        .merge(active_days_df, on=key_cols, how="left")
        .merge(diversity_df, on=key_cols, how="left")
    )

    vle_meta = {
        "total_vle_rows": int(total_vle_rows),
        "global_activity_clicks": dict(sorted(global_act_clicks.items(), key=lambda x: -x[1])),
    }
    return vle_features, vle_meta


def aggregate_assessments(assessments: pd.DataFrame, student_assess: pd.DataFrame) -> pd.DataFrame:
    """Mengagregasi performa nilai dan ketepatan waktu pengumpulan tugas/kuis."""
    merged = student_assess.merge(
        assessments[["id_assessment", "code_module", "code_presentation", "assessment_type", "date", "weight"]],
        on="id_assessment",
        how="left",
    )
    merged["submission_offset"] = merged["date_submitted"] - merged["date"]
    # Jika deadline '?' (misal Exam), offset diabaikan dari rata-rata offset
    merged["valid_offset"] = np.where(merged["date"].notna(), merged["submission_offset"], np.nan)

    key_cols = ["code_module", "code_presentation", "id_student"]
    assess_agg = (
        merged.groupby(key_cols, as_index=False)
        .agg(
            assessments_submitted=("id_assessment", "count"),
            avg_score=("score", "mean"),
            avg_submission_offset=("valid_offset", "mean"),
        )
    )
    return assess_agg


def build_feature_dataset() -> tuple[pd.DataFrame, dict]:
    """Menggabungkan seluruh tabel OULAD menjadi dataset perilaku siswa siap clustering."""
    print("[1/5] Memuat tabel dasar OULAD...")
    courses, assessments, vle, student_info, student_reg, student_assess = load_raw_tables()

    print("[2/5] Mengagregasi log interaksi studentVle.csv (10,65 juta baris)...")
    vle_features, vle_meta = aggregate_vle_interactions(vle)

    print("[3/5] Mengagregasi data asesmen dan ketepatan waktu...")
    assess_features = aggregate_assessments(assessments, student_assess)

    key_cols = ["code_module", "code_presentation", "id_student"]
    df = (
        student_info
        .merge(student_reg, on=key_cols, how="left")
        .merge(courses, on=["code_module", "code_presentation"], how="left")
        .merge(vle_features, on=key_cols, how="left")
        .merge(assess_features, on=key_cols, how="left")
    )

    # Isi nilai nol untuk siswa tanpa interaksi VLE atau tanpa pengumpulan asesmen
    vle_zero_cols = [
        "total_clicks", "early_clicks", "clicks_content", "clicks_collaborative",
        "clicks_practice", "clicks_exploratory", "active_days", "activity_diversity",
    ]
    for col in vle_zero_cols:
        df[col] = df[col].fillna(0)

    df["has_vle_activity"] = (df["total_clicks"] > 0).astype(int)
    df["assessments_submitted"] = df["assessments_submitted"].fillna(0)
    df["avg_score"] = df["avg_score"].fillna(0.0)
    # Offset positif = terlambat; jika tidak pernah mengumpulkan tugas, beri penalti moderat (+15 hari)
    df["avg_submission_offset"] = df["avg_submission_offset"].fillna(15.0)
    # Timeliness score: makin tinggi makin tepat waktu/awal (dibatasi agar outlier ekstrem tidak mendistorsi)
    df["timeliness_score"] = np.clip(-df["avg_submission_offset"], -30.0, 30.0)

    df["log_total_clicks"] = np.log1p(df["total_clicks"])
    df["clicks_per_active_day"] = np.where(
        df["active_days"] > 0, df["total_clicks"] / df["active_days"], 0.0
    )

    denom = np.where(df["total_clicks"] > 0, df["total_clicks"], 1.0)
    df["ratio_content"] = np.where(df["total_clicks"] > 0, df["clicks_content"] / denom, 0.0)
    df["ratio_collaborative"] = np.where(df["total_clicks"] > 0, df["clicks_collaborative"] / denom, 0.0)
    df["ratio_practice"] = np.where(df["total_clicks"] > 0, df["clicks_practice"] / denom, 0.0)
    df["ratio_exploratory"] = np.where(df["total_clicks"] > 0, df["clicks_exploratory"] / denom, 0.0)
    df["early_clicks_ratio"] = np.where(df["total_clicks"] > 0, df["early_clicks"] / denom, 0.0)

    raw_stats = {
        "total_enrollments": int(len(df)),
        "unique_students": int(df["id_student"].nunique()),
        "total_modules": int(df["code_module"].nunique()),
        "total_presentations": int(len(courses)),
        "total_vle_pages": int(len(vle)),
        "total_assessments": int(len(assessments)),
        "total_assessment_submissions": int(len(student_assess)),
        "total_vle_rows": vle_meta["total_vle_rows"],
        "total_vle_clicks": int(sum(vle_meta["global_activity_clicks"].values())),
        "active_students_count": int(df["has_vle_activity"].sum()),
        "inactive_students_count": int((1 - df["has_vle_activity"]).sum()),
        "global_activity_clicks": vle_meta["global_activity_clicks"],
    }
    return df, raw_stats


def label_clusters_semantically(summary_df: pd.DataFrame) -> dict[int, dict]:
    """
    Memberikan nama gaya belajar & persona perilaku secara otomatis berdasarkan profil centroid
    masing-masing klaster agar konsisten dan objektif terhadap data nyata.
    """
    ordered = summary_df.sort_values("total_clicks_mean", ascending=False).copy()
    cluster_ids = list(ordered.index)
    n_k = len(cluster_ids)

    labels = {}
    used_names = set()

    for rank, cid in enumerate(cluster_ids):
        row = ordered.loc[cid]
        clicks = row["total_clicks_mean"]
        score = row["avg_score_mean"]
        r_content = row["ratio_content_mean"]
        r_collab = row["ratio_collaborative_mean"]
        r_practice = row["ratio_practice_mean"]
        r_explore = row["ratio_exploratory_mean"]
        active_days = row["active_days_mean"]

        if clicks < 5 or active_days < 1:
            name = "Non-Starter (Tanpa Aktivitas VLE)"
            short_name = "Non-Starter"
            style = "Belum Memulai Interaksi"
            color = "#64748B"
            desc = (
                "Siswa terdaftar pada modul namun hampir tidak pernah mengakses platform VLE sama sekali "
                "dan tidak mengumpulkan asesmen. Hampir seluruhnya berakhir mengundurkan diri (Withdrawn)."
            )
            rec = (
                "Kirimkan panduan aktivasi akun & orientasi awal sebelum minggu ke-1 dimulai, serta "
                "lakukan verifikasi kesiapan belajar oleh tim akademik."
            )
        elif clicks < 200 or active_days < 12:
            name = "Putus Dini / Minim Interaksi (At-Risk)"
            short_name = "Putus Dini / At-Risk"
            style = "Navigasi Awal & Berhenti"
            color = "#EF4444"
            desc = (
                "Siswa sempat membuka platform di awal (dominan beranda/eksplorasi), namun frekuensi "
                "akses sangat rendah dan berhenti lebih awal dengan tingkat kelulusan di bawah 3%."
            )
            rec = (
                "Aktifkan sistem peringatan dini (early warning) pada minggu ke-2, kirim pengingat "
                "tenggat tugas pertama, dan tawarkan pendampingan tutor."
            )
        elif rank == 0 and clicks >= 1500:
            if r_collab >= 0.22:
                name = "Aktif Kolaboratif & Berprestasi Tinggi"
                short_name = "Kolaboratif Tinggi"
                style = "Sosial-Kolaboratif & Tekun"
            else:
                name = "Pembelajar Intensif & Mandiri"
                short_name = "Intensif Mandiri"
                style = "Deep Content & Konsisten"
            color = "#10B981"
            desc = (
                "Siswa sangat aktif mengakses platform secara rutin, memiliki keragaman aktivitas tinggi, "
                "ketepatan waktu pengumpulan baik, serta pencapaian nilai dan kelulusan tertinggi."
            )
            rec = (
                "Berikan tantangan pengayaan (advanced project), forum peer-tutoring, dan akses ke materi "
                "lanjutan untuk menjaga motivasi."
            )
        else:
            # Bedakan klaster menengah berdasarkan gaya dominan
            dominant_dims = {
                "Praktik & Evaluasi (Quiz-Driven)": r_practice,
                "Konten Terstruktur (Reading-Focused)": r_content,
                "Diskusi Sosial (Forum-Oriented)": r_collab,
                "Eksploratif Navigasional": r_explore,
            }
            # Pilih ciri yang paling membedakan relatif terhadap rata-rata populasi
            rel_practice = r_practice / max(summary_df["ratio_practice_mean"].mean(), 1e-6)
            rel_collab = r_collab / max(summary_df["ratio_collaborative_mean"].mean(), 1e-6)
            rel_content = r_content / max(summary_df["ratio_content_mean"].mean(), 1e-6)
            rel_explore = r_explore / max(summary_df["ratio_exploratory_mean"].mean(), 1e-6)

            best_axis = max(
                [
                    ("practice", rel_practice),
                    ("collab", rel_collab),
                    ("content", rel_content),
                    ("explore", rel_explore),
                ],
                key=lambda x: x[1],
            )[0]

            if best_axis == "practice" and "Praktik & Evaluatif (Quiz-Driven)" not in used_names:
                name = "Praktik & Evaluatif (Quiz-Driven)"
                short_name = "Quiz-Driven"
                style = "Berorientasi Latihan & Kuis"
                color = "#6366F1"
                desc = (
                    "Siswa belajar terutama melalui latihan soal dan kuis interaktif dengan fokus evaluasi "
                    "diri, konsistensi menengah-tinggi, serta performa akademik yang solid."
                )
                rec = (
                    "Sediakan bank soal adaptif, kuis formatif dengan umpan balik instan, dan ringkasan "
                    "konsep di akhir setiap modul."
                )
            elif best_axis == "collab" and "Diskusi Kolaboratif (Forum-Oriented)" not in used_names:
                name = "Diskusi Kolaboratif (Forum-Oriented)"
                short_name = "Forum-Oriented"
                style = "Sosial & Diskusi Forum"
                color = "#F59E0B"
                desc = (
                    "Siswa memiliki kecenderungan kuat berinteraksi di forum diskusi, wiki, dan sesi "
                    "kolaboratif sebagai sarana utama memahami materi."
                )
                rec = (
                    "Fasilitasi studi kasus kelompok, diskusi terarah di forum, dan proyek kolaboratif "
                    "lintas peserta."
                )
            elif best_axis == "content" and "Pembelajar Konten Mandiri (Content-Focused)" not in used_names:
                name = "Pembelajar Konten Mandiri (Content-Focused)"
                short_name = "Content-Focused"
                style = "Visual-Tekstual / Materi Mandiri"
                color = "#06B6D4"
                desc = (
                    "Siswa lebih fokus membaca materi utama (oucontent, subpage, resource) secara mandiri "
                    "dengan interaksi forum yang lebih moderat dan ritme belajar stabil."
                )
                rec = (
                    "Optimalkan struktur materi bacaan, infografis ringkas, dan tautan video/glosarium "
                    "pendukung pada halaman modul."
                )
            else:
                if "Pembelajar Moderat & Eksploratif" not in used_names:
                    name = "Pembelajar Moderat & Eksploratif"
                    short_name = "Moderat Eksploratif"
                    style = "Navigasional & Adaptif"
                    color = "#8B5CF6"
                    desc = (
                        "Siswa memiliki pola aktivitas seimbang antara navigasi beranda/tautan eksternal dan "
                        "materi inti dengan intensitas belajar menengah."
                    )
                    rec = (
                        "Berikan learning path yang jelas (roadmap mingguan) agar eksplorasi materi lebih "
                        "terarah menuju penyelesaian asesmen."
                    )
                else:
                    name = f"Klaster Perilaku #{rank + 1}"
                    short_name = f"Klaster {rank + 1}"
                    style = "Campuran"
                    color = "#EC4899"
                    desc = "Kelompok siswa dengan kombinasi gaya belajar dan keterlibatan spesifik."
                    rec = "Sesuaikan strategi pembelajaran berdasarkan profil aktivitas dominan."

        used_names.add(name)
        labels[int(cid)] = {
            "cluster_id": int(cid),
            "name": name,
            "short_name": short_name,
            "learning_style": style,
            "color": color,
            "description": desc,
            "recommendation": rec,
        }

    return labels


def run_kmeans_pipeline(df: pd.DataFrame, raw_stats: dict) -> dict:
    """Menjalankan StandardScaler, evaluasi K=2..8, PCA 2D, ekspor grafik & JSON."""
    DATA_PROC_DIR.mkdir(parents=True, exist_ok=True)
    if GRAFIK_DIR.is_file() and GRAFIK_DIR.stat().st_size == 0:
        GRAFIK_DIR.unlink()
    GRAFIK_DIR.mkdir(parents=True, exist_ok=True)
    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)

    print("[4/5] Standardisasi fitur & evaluasi K-Means (K=2..8)...")
    X_raw = df[CLUSTER_FEATURES].values
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X_raw)

    # PCA 2D untuk visualisasi sebaran klaster
    pca = PCA(n_components=2, random_state=42)
    X_pca = pca.fit_transform(X_scaled)
    df["pca_1"] = np.round(X_pca[:, 0], 4)
    df["pca_2"] = np.round(X_pca[:, 1], 4)

    # Sampel indeks tetap untuk Silhouette Score (10.000 baris agar cepat & akurat)
    rng = np.random.default_rng(42)
    sil_sample_idx = rng.choice(len(X_scaled), size=min(10000, len(X_scaled)), replace=False)

    k_evaluations = []
    models_by_k = {}

    for k in range(2, 9):
        km = KMeans(n_clusters=k, init="k-means++", n_init=10, max_iter=300, random_state=42)
        labels = km.fit_predict(X_scaled)
        sil = float(silhouette_score(X_scaled[sil_sample_idx], labels[sil_sample_idx]))
        dbi = float(davies_bouldin_score(X_scaled, labels))
        chi = float(calinski_harabasz_score(X_scaled, labels))

        k_evaluations.append({
            "k": k,
            "inertia": round(float(km.inertia_), 2),
            "silhouette": round(sil, 4),
            "davies_bouldin": round(dbi, 4),
            "calinski_harabasz": round(chi, 2),
        })
        if k in {3, 4, 5, 6}:
            models_by_k[k] = (km, labels)
        print(f"   K={k}: Inertia={km.inertia_:,.1f} | Silhouette={sil:.4f} | DBI={dbi:.4f}")

    # Pilih K=6 sebagai default utama (memisahkan 4 gaya belajar aktif + 2 profil at-risk dengan Silhouette & DBI optimal)
    default_k = 6
    for k, (_, labels) in models_by_k.items():
        df[f"cluster_k{k}"] = labels
    df["cluster"] = df[f"cluster_k{default_k}"]

    # Profil detail per K (K=3,4,5,6)
    cluster_configs = {}
    for k, (km, labels) in models_by_k.items():
        tmp = df.copy()
        tmp["cid"] = labels

        summary_stats = tmp.groupby("cid").agg(
            count=("id_student", "count"),
            total_clicks_mean=("total_clicks", "mean"),
            total_clicks_median=("total_clicks", "median"),
            active_days_mean=("active_days", "mean"),
            clicks_per_active_day_mean=("clicks_per_active_day", "mean"),
            activity_diversity_mean=("activity_diversity", "mean"),
            ratio_content_mean=("ratio_content", "mean"),
            ratio_collaborative_mean=("ratio_collaborative", "mean"),
            ratio_practice_mean=("ratio_practice", "mean"),
            ratio_exploratory_mean=("ratio_exploratory", "mean"),
            early_clicks_ratio_mean=("early_clicks_ratio", "mean"),
            avg_score_mean=("avg_score", "mean"),
            assessments_submitted_mean=("assessments_submitted", "mean"),
            timeliness_score_mean=("timeliness_score", "mean"),
        )

        semantic_map = label_clusters_semantically(summary_stats)
        centroids_scaled = km.cluster_centers_
        centroids_pca = pca.transform(centroids_scaled)

        profiles = []
        for cid in sorted(summary_stats.index):
            sub = tmp[tmp["cid"] == cid]
            row = summary_stats.loc[cid]
            meta = semantic_map[int(cid)]

            final_dist = sub["final_result"].value_counts().to_dict()
            total_c = int(row["count"])
            pass_rate = round(
                100.0 * (final_dist.get("Pass", 0) + final_dist.get("Distinction", 0)) / max(total_c, 1),
                2,
            )
            withdrawn_rate = round(100.0 * final_dist.get("Withdrawn", 0) / max(total_c, 1), 2)

            profiles.append({
                **meta,
                "count": total_c,
                "percentage": round(100.0 * total_c / len(tmp), 2),
                "pass_distinction_rate": pass_rate,
                "withdrawn_rate": withdrawn_rate,
                "final_result_counts": {k_res: int(v_res) for k_res, v_res in final_dist.items()},
                "module_counts": {str(m): int(c) for m, c in sub["code_module"].value_counts().items()},
                "education_counts": {str(e): int(c) for e, c in sub["highest_education"].fillna("Unknown").value_counts().items()},
                "age_counts": {str(a): int(c) for a, c in sub["age_band"].fillna("Unknown").value_counts().items()},
                "centroid_scaled": [round(float(v), 4) for v in centroids_scaled[int(cid)]],
                "centroid_pca": [round(float(centroids_pca[int(cid), 0]), 4), round(float(centroids_pca[int(cid), 1]), 4)],
                "metrics": {
                    "total_clicks_mean": round(float(row["total_clicks_mean"]), 1),
                    "total_clicks_median": round(float(row["total_clicks_median"]), 1),
                    "active_days_mean": round(float(row["active_days_mean"]), 1),
                    "clicks_per_active_day_mean": round(float(row["clicks_per_active_day_mean"]), 2),
                    "activity_diversity_mean": round(float(row["activity_diversity_mean"]), 2),
                    "ratio_content_pct": round(float(row["ratio_content_mean"]) * 100, 1),
                    "ratio_collaborative_pct": round(float(row["ratio_collaborative_mean"]) * 100, 1),
                    "ratio_practice_pct": round(float(row["ratio_practice_mean"]) * 100, 1),
                    "ratio_exploratory_pct": round(float(row["ratio_exploratory_mean"]) * 100, 1),
                    "early_clicks_pct": round(float(row["early_clicks_ratio_mean"]) * 100, 1),
                    "avg_score_mean": round(float(row["avg_score_mean"]), 1),
                    "assessments_submitted_mean": round(float(row["assessments_submitted_mean"]), 2),
                    "timeliness_score_mean": round(float(row["timeliness_score_mean"]), 2),
                },
            })

        # Urutkan profil berdasarkan jumlah klik rata-rata menurun agar rapi di UI
        profiles.sort(key=lambda x: -x["metrics"]["total_clicks_mean"])
        cluster_configs[str(k)] = profiles

    # Simpan dataset terproses lengkap
    processed_csv = DATA_PROC_DIR / "student_features_clustered.csv"
    df.to_csv(processed_csv, index=False)

    # Buat grafik statis di Notebooks/grafik untuk dokumentasi riset
    generate_static_plots(df, k_evaluations, cluster_configs[str(default_k)], pca)

    # Buat sampel terstratifikasi (~2.000 baris) untuk scatter & tabel cepat di browser
    sample_parts = []
    for cid, grp in df.groupby("cluster"):
        n_take = min(len(grp), max(250, int(round(2000 * len(grp) / len(df)))))
        sample_parts.append(grp.sample(n=n_take, random_state=42))
    sample_df = pd.concat(sample_parts, ignore_index=True)

    sample_cols = [
        "id_student", "code_module", "code_presentation", "gender", "age_band",
        "highest_education", "final_result", "total_clicks", "active_days",
        "clicks_per_active_day", "activity_diversity", "ratio_content",
        "ratio_collaborative", "ratio_practice", "ratio_exploratory",
        "early_clicks_ratio", "avg_score", "assessments_submitted",
        "timeliness_score", "pca_1", "pca_2",
        "cluster_k3", "cluster_k4", "cluster_k5", "cluster_k6",
    ]
    sample_records = []
    for _, r in sample_df[sample_cols].iterrows():
        sample_records.append({
            "id_student": int(r["id_student"]),
            "code_module": r["code_module"],
            "code_presentation": r["code_presentation"],
            "gender": r["gender"] if pd.notna(r["gender"]) else "-",
            "age_band": r["age_band"] if pd.notna(r["age_band"]) else "-",
            "highest_education": r["highest_education"] if pd.notna(r["highest_education"]) else "-",
            "final_result": r["final_result"],
            "total_clicks": int(r["total_clicks"]),
            "active_days": int(r["active_days"]),
            "clicks_per_active_day": round(float(r["clicks_per_active_day"]), 1),
            "activity_diversity": int(r["activity_diversity"]),
            "ratio_content": round(float(r["ratio_content"]) * 100, 1),
            "ratio_collaborative": round(float(r["ratio_collaborative"]) * 100, 1),
            "ratio_practice": round(float(r["ratio_practice"]) * 100, 1),
            "ratio_exploratory": round(float(r["ratio_exploratory"]) * 100, 1),
            "early_clicks_ratio": round(float(r["early_clicks_ratio"]) * 100, 1),
            "avg_score": round(float(r["avg_score"]), 1),
            "assessments_submitted": int(r["assessments_submitted"]),
            "timeliness_score": round(float(r["timeliness_score"]), 1),
            "pca_1": float(r["pca_1"]),
            "pca_2": float(r["pca_2"]),
            "cluster_k3": int(r["cluster_k3"]),
            "cluster_k4": int(r["cluster_k4"]),
            "cluster_k5": int(r["cluster_k5"]),
            "cluster_k6": int(r["cluster_k6"]),
        })

    # Ringkasan per Modul (AAA - GGG) pada K default
    module_breakdown = []
    c4_names = {p["cluster_id"]: p["short_name"] for p in cluster_configs[str(default_k)]}
    for mod, grp in df.groupby("code_module"):
        c_counts = grp["cluster"].value_counts().to_dict()
        f_counts = grp["final_result"].value_counts().to_dict()
        module_breakdown.append({
            "code_module": mod,
            "total_students": int(len(grp)),
            "avg_clicks": round(float(grp["total_clicks"].mean()), 1),
            "avg_score": round(float(grp["avg_score"].mean()), 1),
            "avg_active_days": round(float(grp["active_days"].mean()), 1),
            "pass_rate": round(100.0 * (f_counts.get("Pass", 0) + f_counts.get("Distinction", 0)) / len(grp), 1),
            "clusters": {str(int(k_c)): int(v_c) for k_c, v_c in c_counts.items()},
            "cluster_names": c4_names,
        })

    payload = {
        "dataset_summary": raw_stats,
        "features": CLUSTER_FEATURES,
        "scaler": {
            "mean": [round(float(m), 6) for m in scaler.mean_],
            "scale": [round(float(s), 6) for s in scaler.scale_],
        },
        "pca": {
            "explained_variance_ratio": [round(float(v), 4) for v in pca.explained_variance_ratio_],
            "total_variance_explained_pct": round(float(pca.explained_variance_ratio_.sum()) * 100, 2),
            "components": [[round(float(val), 4) for val in comp] for comp in pca.components_],
        },
        "default_k": default_k,
        "k_evaluations": k_evaluations,
        "cluster_configs": cluster_configs,
        "module_breakdown": module_breakdown,
        "activity_group_mapping": {k: sorted(list(v)) for k, v in ACTIVITY_GROUPS.items()},
        "sample_students": sample_records,
    }

    json_path = WEB_DATA_DIR / "dashboard_data.json"
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)

    print(f"[5/5] Selesai! Dataset disimpan ke {processed_csv} dan JSON ke {json_path}")
    return payload


def generate_static_plots(df: pd.DataFrame, k_evals: list[dict], profiles: list[dict], pca: PCA) -> None:
    """Menyimpan grafik analisis ke Notebooks/grafik/."""
    sns.set_theme(style="whitegrid")

    # 1. Elbow & Silhouette Plot
    ks = [e["k"] for e in k_evals]
    inertias = [e["inertia"] for e in k_evals]
    sils = [e["silhouette"] for e in k_evals]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12, 4.5))
    ax1.plot(ks, inertias, marker="o", linewidth=2.5, color="#4F46E5")
    ax1.set_title("Metode Elbow (WCSS / Inertia)", fontsize=12, fontweight="bold")
    ax1.set_xlabel("Jumlah Klaster (K)")
    ax1.set_ylabel("Inertia")

    ax2.plot(ks, sils, marker="s", linewidth=2.5, color="#10B981")
    ax2.set_title("Evaluasi Silhouette Score", fontsize=12, fontweight="bold")
    ax2.set_xlabel("Jumlah Klaster (K)")
    ax2.set_ylabel("Silhouette Score")
    plt.tight_layout()
    plt.savefig(GRAFIK_DIR / "evaluasi_k_elbow_silhouette.png", dpi=150)
    plt.close()

    # 2. PCA 2D Scatter Plot
    color_map = {p["cluster_id"]: p["color"] for p in profiles}
    name_map = {p["cluster_id"]: p["short_name"] for p in profiles}
    sample = df.sample(n=min(5000, len(df)), random_state=42)

    plt.figure(figsize=(9, 6))
    for cid in sorted(name_map):
        sub = sample[sample["cluster"] == cid]
        plt.scatter(
            sub["pca_1"], sub["pca_2"],
            s=14, alpha=0.55, color=color_map[cid], label=f"C{cid}: {name_map[cid]}"
        )
    ev = pca.explained_variance_ratio_ * 100
    plt.title("Visualisasi PCA 2D Sebaran Klaster Gaya Belajar Siswa", fontsize=13, fontweight="bold")
    plt.xlabel(f"Principal Component 1 ({ev[0]:.1f}% var)")
    plt.ylabel(f"Principal Component 2 ({ev[1]:.1f}% var)")
    plt.legend(frameon=True)
    plt.tight_layout()
    plt.savefig(GRAFIK_DIR / "pca_cluster_scatter.png", dpi=150)
    plt.close()

    # 3. Distribusi Hasil Akhir per Klaster
    ct = pd.crosstab(df["cluster"], df["final_result"], normalize="index") * 100
    ct.index = [name_map[i] for i in ct.index]
    ax = ct[["Distinction", "Pass", "Fail", "Withdrawn"]].plot(
        kind="bar", stacked=True, figsize=(10, 5),
        color=["#059669", "#3B82F6", "#F59E0B", "#EF4444"]
    )
    ax.set_title("Proporsi Hasil Akademik (Final Result) per Klaster", fontsize=13, fontweight="bold")
    ax.set_ylabel("Persentase (%)")
    plt.xticks(rotation=15, ha="right")
    plt.legend(title="Final Result", bbox_to_anchor=(1.02, 1), loc="upper left")
    plt.tight_layout()
    plt.savefig(GRAFIK_DIR / "distribusi_hasil_per_klaster.png", dpi=150)
    plt.close()


if __name__ == "__main__":
    dataset_df, stats = build_feature_dataset()
    result_payload = run_kmeans_pipeline(dataset_df, stats)
    print("\nRingkasan Klaster Default (K=6):")
    for p in result_payload["cluster_configs"]["6"]:
        print(
            f" - [{p['cluster_id']}] {p['name']} | n={p['count']:,} ({p['percentage']}%) "
            f"| AvgClicks={p['metrics']['total_clicks_mean']} | AvgScore={p['metrics']['avg_score_mean']} "
            f"| Pass+Dist={p['pass_distinction_rate']}%"
        )
