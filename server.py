"""
Server Website Analisis K-Means Clustering Gaya Belajar & Perilaku Siswa (OULAD)
Menyajikan antarmuka web statis (web/) sekaligus REST API berbasis scikit-learn & pandas.
"""

from __future__ import annotations

import json
import mimetypes
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
DATA_JSON_PATH = WEB_DIR / "data" / "dashboard_data.json"
PROC_CSV_PATH = BASE_DIR / "Data" / "processed" / "student_features_clustered.csv"


class AppState:
    """Menyimpan cache data terproses dan model K-Means di memori agar respons API instan."""

    def __init__(self) -> None:
        self.dashboard_data: dict = {}
        self.df: pd.DataFrame | None = None
        self.X_scaled: np.ndarray | None = None
        self.reload()

    def reload(self) -> None:
        if DATA_JSON_PATH.exists():
            with open(DATA_JSON_PATH, "r", encoding="utf-8") as f:
                self.dashboard_data = json.load(f)
        if PROC_CSV_PATH.exists():
            self.df = pd.read_csv(PROC_CSV_PATH)
            features = self.dashboard_data.get("features", [])
            scaler_meta = self.dashboard_data.get("scaler", {})
            if features and scaler_meta:
                mean = np.array(scaler_meta["mean"], dtype=float)
                scale = np.array(scaler_meta["scale"], dtype=float)
                X_raw = self.df[features].values.astype(float)
                self.X_scaled = (X_raw - mean) / np.where(scale == 0, 1.0, scale)


STATE = AppState()


class KMeansWebHandler(BaseHTTPRequestHandler):
    """HTTP handler untuk halaman web statis dan endpoint API JSON."""

    server_version = "OULAD-KMeans-Server/1.0"

    def log_message(self, format: str, *args) -> None:
        # Ringkas log agar terminal tetap bersih
        pass

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, file_path: Path) -> None:
        if not file_path.exists() or not file_path.is_file():
            self.send_error(404, "File tidak ditemukan")
            return
        mime, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix == ".json":
            mime = "application/json; charset=utf-8"
        elif file_path.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif file_path.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif file_path.suffix == ".html":
            mime = "text/html; charset=utf-8"
        else:
            mime = mime or "application/octet-stream"

        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json({
                "status": "ok",
                "dataset_loaded": STATE.df is not None,
                "total_rows": int(len(STATE.df)) if STATE.df is not None else 0,
            })
            return

        if path == "/api/dashboard":
            self._send_json(STATE.dashboard_data)
            return

        if path == "/api/students":
            self._handle_students_query(parse_qs(parsed.query))
            return

        if path == "/api/students/export":
            self._handle_students_export(parse_qs(parsed.query))
            return

        # Static file serving dari web/
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        target = (WEB_DIR / rel).resolve()
        try:
            target.relative_to(WEB_DIR.resolve())
        except ValueError:
            self.send_error(403, "Akses ditolak")
            return

        if target.is_dir():
            target = target / "index.html"
        self._send_file(target)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw_body.decode("utf-8"))
        except json.JSONDecodeError:
            self._send_json({"error": "Payload JSON tidak valid"}, status=400)
            return

        if parsed.path == "/api/predict":
            self._handle_predict(body)
            return

        if parsed.path == "/api/recluster":
            self._handle_recluster(body)
            return

        self._send_json({"error": "Endpoint tidak ditemukan"}, status=404)

    def _filter_students_df(self, params: dict[str, list[str]]) -> tuple[pd.DataFrame, str, str]:
        df = STATE.df
        k = params.get("k", [str(STATE.dashboard_data.get("default_k", 6))])[0]
        cluster_col = f"cluster_k{k}" if f"cluster_k{k}" in df.columns else "cluster"

        mask = pd.Series(True, index=df.index)
        mod = params.get("module", ["ALL"])[0]
        if mod and mod != "ALL":
            mask &= df["code_module"] == mod

        res = params.get("result", ["ALL"])[0]
        if res and res != "ALL":
            mask &= df["final_result"] == res

        cid = params.get("cluster", ["ALL"])[0]
        if cid and cid != "ALL":
            try:
                mask &= df[cluster_col] == int(cid)
            except ValueError:
                pass

        q = params.get("q", [""])[0].strip()
        if q:
            mask &= (
                df["id_student"].astype(str).str.contains(q, case=False, na=False)
                | df["code_module"].str.contains(q, case=False, na=False)
                | df["final_result"].str.contains(q, case=False, na=False)
            )

        filtered = df[mask]
        sort_by = params.get("sort_by", ["total_clicks"])[0]
        sort_dir = params.get("sort_dir", ["desc"])[0]
        allowed_sorts = {
            "id_student", "total_clicks", "active_days", "avg_score",
            "assessments_submitted", "timeliness_score", "ratio_content",
            "ratio_collaborative", "ratio_practice",
        }
        if sort_by in allowed_sorts:
            filtered = filtered.sort_values(sort_by, ascending=(sort_dir == "asc"))
        return filtered, cluster_col, str(k)

    def _handle_students_export(self, params: dict[str, list[str]]) -> None:
        if STATE.df is None:
            self._send_json({"error": "Dataset belum tersedia"}, status=500)
            return

        filtered, cluster_col, k_str = self._filter_students_df(params)
        export_cols = [
            "id_student", "code_module", "code_presentation", "gender", "age_band",
            "highest_education", "final_result", "total_clicks", "active_days",
            "clicks_per_active_day", "activity_diversity", "ratio_content",
            "ratio_collaborative", "ratio_practice", "ratio_exploratory",
            "early_clicks_ratio", "avg_score", "assessments_submitted",
            "timeliness_score", cluster_col,
        ]
        out_df = filtered[export_cols].rename(columns={cluster_col: f"cluster_k{k_str}"})
        csv_bytes = out_df.to_csv(index=False).encode("utf-8-sig")

        filename = f"educluster_students_k{k_str}.csv"
        self.send_response(200)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(csv_bytes)))
        self.end_headers()
        self.wfile.write(csv_bytes)

    def _handle_students_query(self, params: dict[str, list[str]]) -> None:
        if STATE.df is None:
            self._send_json({"error": "Dataset belum tersedia"}, status=500)
            return

        filtered, cluster_col, _ = self._filter_students_df(params)
        total = int(len(filtered))

        page = max(1, int(params.get("page", ["1"])[0]))
        page_size = min(100, max(5, int(params.get("page_size", ["15"])[0])))
        start = (page - 1) * page_size
        page_df = filtered.iloc[start : start + page_size]

        rows = []
        for _, r in page_df.iterrows():
            rows.append({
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
                "cluster_id": int(r[cluster_col]),
            })

        self._send_json({
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": max(1, (total + page_size - 1) // page_size),
            "rows": rows,
        })

    def _handle_predict(self, body: dict) -> None:
        k_str = str(body.get("k", STATE.dashboard_data.get("default_k", 4)))
        profiles = STATE.dashboard_data.get("cluster_configs", {}).get(k_str)
        if not profiles:
            self._send_json({"error": f"Konfigurasi K={k_str} tidak tersedia"}, status=400)
            return

        total_clicks = max(0.0, float(body.get("total_clicks", 800)))
        active_days = max(0.0, float(body.get("active_days", 35)))
        activity_diversity = max(0.0, min(20.0, float(body.get("activity_diversity", 8))))

        w_content = max(0.0, float(body.get("pct_content", 50)))
        w_collab = max(0.0, float(body.get("pct_collaborative", 20)))
        w_practice = max(0.0, float(body.get("pct_practice", 15)))
        w_explore = max(0.0, float(body.get("pct_exploratory", 15)))
        w_sum = w_content + w_collab + w_practice + w_explore
        if w_sum <= 0:
            r_content, r_collab, r_practice, r_explore = 0.0, 0.0, 0.0, 0.0
        else:
            r_content = w_content / w_sum
            r_collab = w_collab / w_sum
            r_practice = w_practice / w_sum
            r_explore = w_explore / w_sum

        early_ratio = max(0.0, min(100.0, float(body.get("early_clicks_pct", 18)))) / 100.0
        avg_score = max(0.0, min(100.0, float(body.get("avg_score", 72))))
        assessments_submitted = max(0.0, float(body.get("assessments_submitted", 6)))
        timeliness_score = max(-30.0, min(30.0, float(body.get("timeliness_score", 2.0))))
        clicks_per_day = (total_clicks / active_days) if active_days > 0 else 0.0

        # Urutan harus persis sama dengan CLUSTER_FEATURES di Build_dataset.py
        raw_vec = np.array([
            np.log1p(total_clicks),
            active_days,
            clicks_per_day,
            activity_diversity,
            r_content,
            r_collab,
            r_practice,
            r_explore,
            early_ratio,
            avg_score,
            assessments_submitted,
            timeliness_score,
        ], dtype=float)

        mean = np.array(STATE.dashboard_data["scaler"]["mean"], dtype=float)
        scale = np.array(STATE.dashboard_data["scaler"]["scale"], dtype=float)
        z_vec = (raw_vec - mean) / np.where(scale == 0, 1.0, scale)

        pca_comp = np.array(STATE.dashboard_data["pca"]["components"], dtype=float)
        pca_pt = (z_vec @ pca_comp.T).tolist()

        distances = []
        for p in profiles:
            c_vec = np.array(p["centroid_scaled"], dtype=float)
            dist = float(np.linalg.norm(z_vec - c_vec))
            distances.append({
                "cluster_id": p["cluster_id"],
                "name": p["name"],
                "short_name": p["short_name"],
                "color": p["color"],
                "distance": round(dist, 4),
            })

        distances.sort(key=lambda x: x["distance"])
        best_cid = distances[0]["cluster_id"]
        best_profile = next(p for p in profiles if p["cluster_id"] == best_cid)

        self._send_json({
            "predicted_cluster": best_profile,
            "distances": distances,
            "pca_point": [round(float(pca_pt[0]), 4), round(float(pca_pt[1]), 4)],
            "normalized_ratios_pct": {
                "content": round(r_content * 100, 1),
                "collaborative": round(r_collab * 100, 1),
                "practice": round(r_practice * 100, 1),
                "exploratory": round(r_explore * 100, 1),
            },
        })

    def _handle_recluster(self, body: dict) -> None:
        if STATE.df is None or STATE.X_scaled is None:
            self._send_json({"error": "Dataset belum tersedia"}, status=500)
            return

        k = max(2, min(8, int(body.get("k", 4))))
        mod = body.get("module", "ALL")

        if mod and mod != "ALL":
            mask = (STATE.df["code_module"] == mod).values
            sub_df = STATE.df[mask].copy()
            X_sub = STATE.X_scaled[mask]
        else:
            sub_df = STATE.df.copy()
            X_sub = STATE.X_scaled

        if len(sub_df) < k * 5:
            self._send_json({"error": "Jumlah data modul terlalu sedikit untuk klasterisasi"}, status=400)
            return

        km = KMeans(n_clusters=k, init="k-means++", n_init=10, max_iter=300, random_state=42)
        labels = km.fit_predict(X_sub)
        sub_df["cid"] = labels

        sample_n = min(5000, len(X_sub))
        rng = np.random.default_rng(42)
        idx = rng.choice(len(X_sub), size=sample_n, replace=False)
        sil = float(silhouette_score(X_sub[idx], labels[idx]))

        clusters_out = []
        for cid in sorted(sub_df["cid"].unique()):
            grp = sub_df[sub_df["cid"] == cid]
            f_dist = grp["final_result"].value_counts().to_dict()
            pass_rate = 100.0 * (f_dist.get("Pass", 0) + f_dist.get("Distinction", 0)) / len(grp)
            clusters_out.append({
                "cluster_id": int(cid),
                "count": int(len(grp)),
                "percentage": round(100.0 * len(grp) / len(sub_df), 2),
                "pass_distinction_rate": round(pass_rate, 2),
                "avg_clicks": round(float(grp["total_clicks"].mean()), 1),
                "avg_active_days": round(float(grp["active_days"].mean()), 1),
                "avg_score": round(float(grp["avg_score"].mean()), 1),
                "ratio_content_pct": round(float(grp["ratio_content"].mean()) * 100, 1),
                "ratio_collaborative_pct": round(float(grp["ratio_collaborative"].mean()) * 100, 1),
                "ratio_practice_pct": round(float(grp["ratio_practice"].mean()) * 100, 1),
                "ratio_exploratory_pct": round(float(grp["ratio_exploratory"].mean()) * 100, 1),
            })

        clusters_out.sort(key=lambda x: -x["avg_clicks"])
        self._send_json({
            "module": mod,
            "k": k,
            "total_students": int(len(sub_df)),
            "inertia": round(float(km.inertia_), 2),
            "silhouette": round(sil, 4),
            "clusters": clusters_out,
        })


def run_server(host: str = "127.0.0.1", port: int = 8000) -> None:
    server = ThreadingHTTPServer((host, port), KMeansWebHandler)
    print(f"Server berjalan di http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer dihentikan.")
        server.server_close()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    run_server(port=port)
