"use strict";

const state = {
  data: null,
  activeK: 6,
  charts: {},
  predictedPoint: null,
  tablePage: 1,
  tableTotalPages: 1,
  searchTimer: null,
};

const fmtInt = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n));
const fmtDec = (n, d = 1) =>
  new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(n);

const ACTIVITY_GROUP_COLORS = {
  content: "#06B6D4",
  collaborative: "#F59E0B",
  practice: "#6366F1",
  exploratory: "#8B5CF6",
};

async function init() {
  try {
    let res = await fetch("/api/dashboard");
    if (!res.ok) {
      res = await fetch("/data/dashboard_data.json");
    }
    state.data = await res.json();
    state.activeK = state.data.default_k || 6;

    populateFilters();
    setupEventListeners();
    renderAll();
    await runPrediction();
    await loadStudentsTable();
  } catch (err) {
    console.error("Gagal memuat dashboard:", err);
    document.getElementById("serverStatusText").textContent = "Gagal memuat data";
  }
}

function getActiveProfiles() {
  return state.data.cluster_configs[String(state.activeK)] || [];
}

function getClusterLookup() {
  const map = {};
  for (const p of getActiveProfiles()) {
    map[p.cluster_id] = p;
  }
  return map;
}

function populateFilters() {
  const modules = (state.data.module_breakdown || []).map((m) => m.code_module).sort();
  const selects = ["pcaModuleFilter", "reclusterModule", "tblModuleFilter"];
  for (const id of selects) {
    const el = document.getElementById(id);
    if (!el) continue;
    for (const mod of modules) {
      const opt = document.createElement("option");
      opt.value = mod;
      opt.textContent = `Modul ${mod}`;
      el.appendChild(opt);
    }
  }
  refreshTableClusterOptions();
}

function refreshTableClusterOptions() {
  const el = document.getElementById("tblClusterFilter");
  const current = el.value;
  el.innerHTML = '<option value="ALL">Semua Klaster</option>';
  for (const p of getActiveProfiles()) {
    const opt = document.createElement("option");
    opt.value = String(p.cluster_id);
    opt.textContent = `C${p.cluster_id}: ${p.short_name}`;
    el.appendChild(opt);
  }
  if ([...el.options].some((o) => o.value === current)) {
    el.value = current;
  }
}

function setupEventListeners() {
  // K selector buttons
  document.querySelectorAll("#kSelector .k-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeK = Number(btn.dataset.k);
      document.querySelectorAll("#kSelector .k-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      refreshTableClusterOptions();
      renderAll();
      runPrediction();
      state.tablePage = 1;
      loadStudentsTable();
    });
  });

  // Sidebar active nav
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".nav-link").forEach((l) => l.classList.remove("active"));
      link.classList.add("active");
    });
  });

  // PCA filters
  document.getElementById("pcaModuleFilter").addEventListener("change", renderPcaChart);
  document.getElementById("pcaResultFilter").addEventListener("change", renderPcaChart);

  // Table filters
  document.getElementById("studentSearch").addEventListener("input", () => {
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(() => {
      state.tablePage = 1;
      loadStudentsTable();
    }, 250);
  });
  ["tblModuleFilter", "tblResultFilter", "tblClusterFilter"].forEach((id) => {
    document.getElementById(id).addEventListener("change", () => {
      state.tablePage = 1;
      loadStudentsTable();
    });
  });
  document.getElementById("prevPageBtn").addEventListener("click", () => {
    if (state.tablePage > 1) {
      state.tablePage -= 1;
      loadStudentsTable();
    }
  });
  document.getElementById("nextPageBtn").addEventListener("click", () => {
    if (state.tablePage < state.tableTotalPages) {
      state.tablePage += 1;
      loadStudentsTable();
    }
  });

  // Recluster form
  document.getElementById("reclusterForm").addEventListener("submit", handleRecluster);

  // Prediction sliders & presets
  const sliderSync = [
    ["inClicks", "valClicks", (v) => v],
    ["inDays", "valDays", (v) => v],
    ["inDiversity", "valDiversity", (v) => v],
    ["inEarly", "valEarly", (v) => `${v}%`],
    ["inScore", "valScore", (v) => v],
    ["inAssess", "valAssess", (v) => v],
    ["inContent", "valContent", (v) => v],
    ["inCollab", "valCollab", (v) => v],
    ["inPractice", "valPractice", (v) => v],
    ["inExplore", "valExplore", (v) => v],
    ["inTimeliness", "valTimeliness", (v) => (Number(v) > 0 ? `+${v}` : v)],
  ];
  for (const [inputId, labelId, fmt] of sliderSync) {
    const inp = document.getElementById(inputId);
    const lbl = document.getElementById(labelId);
    inp.addEventListener("input", () => {
      lbl.textContent = fmt(inp.value);
    });
  }

  document.getElementById("predictForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runPrediction();
  });

  const presets = {
    intensive: {
      inClicks: 3800, inDays: 115, inDiversity: 12, inEarly: 22,
      inScore: 82, inAssess: 10, inContent: 50, inCollab: 14, inPractice: 24, inExplore: 12, inTimeliness: 4,
    },
    forum: {
      inClicks: 1650, inDays: 92, inDiversity: 10, inEarly: 18,
      inScore: 78, inAssess: 8, inContent: 24, inCollab: 44, inPractice: 7, inExplore: 25, inTimeliness: 2,
    },
    quiz: {
      inClicks: 900, inDays: 45, inDiversity: 8, inEarly: 15,
      inScore: 69, inAssess: 7, inContent: 22, inCollab: 8, inPractice: 52, inExplore: 18, inTimeliness: 1,
    },
    atrisk: {
      inClicks: 75, inDays: 6, inDiversity: 4, inEarly: 30,
      inScore: 12, inAssess: 1, inContent: 40, inCollab: 12, inPractice: 4, inExplore: 44, inTimeliness: -12,
    },
  };
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = presets[btn.dataset.preset];
      if (!p) return;
      for (const [k, v] of Object.entries(p)) {
        const el = document.getElementById(k);
        el.value = v;
        el.dispatchEvent(new Event("input"));
      }
      runPrediction();
    });
  });
}

function renderAll() {
  updateActiveKHeader();
  renderKpis();
  renderClusterCards();
  renderPcaChart();
  renderRadarChart();
  renderOutcomeStackedChart();
  renderElbowSilhouetteChart();
  renderActivityBarChart();
  renderModuleTable();
}

function updateActiveKHeader() {
  document.getElementById("activeKBadge").textContent = `Model Aktif: K = ${state.activeK}`;
  document.getElementById("clusterCountTitle").textContent = String(state.activeK);
  const evalItem = (state.data.k_evaluations || []).find((e) => e.k === state.activeK);
  if (evalItem) {
    document.getElementById("kMetricsNote").innerHTML =
      `Silhouette: <strong>${evalItem.silhouette}</strong><br>` +
      `Davies-Bouldin: <strong>${evalItem.davies_bouldin}</strong><br>` +
      `Inertia: <strong>${fmtInt(evalItem.inertia)}</strong>`;
  }
}

function renderKpis() {
  const s = state.data.dataset_summary;
  const evalItem = (state.data.k_evaluations || []).find((e) => e.k === state.activeK);
  const cards = [
    {
      label: "Total Enrollments",
      value: fmtInt(s.total_enrollments),
      sub: `${fmtInt(s.unique_students)} siswa unik di ${s.total_modules} modul`,
    },
    {
      label: "Log Interaksi VLE",
      value: "10,65 Juta",
      sub: `${fmtInt(s.total_vle_clicks)} total klik di ${fmtInt(s.total_vle_pages)} halaman`,
    },
    {
      label: "Siswa Aktif vs Non-Starter",
      value: `${fmtDec((100 * s.active_students_count) / s.total_enrollments, 1)}%`,
      sub: `${fmtInt(s.active_students_count)} aktif • ${fmtInt(s.inactive_students_count)} tanpa VLE`,
    },
    {
      label: `Silhouette Score (K=${state.activeK})`,
      value: evalItem ? String(evalItem.silhouette) : "-",
      sub: evalItem ? `Davies-Bouldin: ${evalItem.davies_bouldin} • PCA Var: ${state.data.pca.total_variance_explained_pct}%` : "",
    },
  ];
  document.getElementById("kpiGrid").innerHTML = cards
    .map(
      (c) => `
      <div class="kpi-card">
        <div class="kpi-label">${c.label}</div>
        <div class="kpi-value">${c.value}</div>
        <div class="kpi-sub">${c.sub}</div>
      </div>`
    )
    .join("");
}

function renderClusterCards() {
  const profiles = getActiveProfiles();
  const container = document.getElementById("clusterCardsGrid");
  container.innerHTML = profiles
    .map((p) => {
      const m = p.metrics;
      return `
      <article class="cluster-card" style="--cluster-color: ${p.color}">
        <div class="cluster-card-top">
          <span class="cluster-badge" style="background: ${p.color}">Klaster ${p.cluster_id}</span>
          <span class="cluster-pct">${fmtInt(p.count)} siswa (${p.percentage}%)</span>
        </div>
        <div>
          <h3>${p.name}</h3>
          <div class="cluster-style-tag">Gaya Belajar: ${p.learning_style}</div>
        </div>
        <p class="cluster-desc">${p.description}</p>

        <div class="cluster-metrics-row">
          <div class="cm-item"><span>Rata² Klik</span><strong>${fmtInt(m.total_clicks_mean)}</strong></div>
          <div class="cm-item"><span>Rata² Nilai</span><strong>${m.avg_score_mean}</strong></div>
          <div class="cm-item"><span>Lulus+Dist</span><strong>${p.pass_distinction_rate}%</strong></div>
        </div>

        <div class="style-bars">
          ${renderBarRow("Konten", m.ratio_content_pct, "#06B6D4")}
          ${renderBarRow("Kolaboratif", m.ratio_collaborative_pct, "#F59E0B")}
          ${renderBarRow("Praktik/Kuis", m.ratio_practice_pct, "#6366F1")}
          ${renderBarRow("Eksploratif", m.ratio_exploratory_pct, "#8B5CF6")}
        </div>

        <div class="cluster-rec"><strong>Rekomendasi:</strong> ${p.recommendation}</div>
      </article>`;
    })
    .join("");
}

function renderBarRow(label, pct, color) {
  const w = Math.min(100, Math.max(0, pct));
  return `
    <div class="style-bar-row">
      <span>${label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${w}%; background:${color}"></div></div>
      <span style="text-align:right;font-family:'JetBrains Mono',monospace;">${pct}%</span>
    </div>`;
}

function destroyChart(key) {
  if (state.charts[key]) {
    state.charts[key].destroy();
    delete state.charts[key];
  }
}

function renderPcaChart() {
  destroyChart("pca");
  const modFilter = document.getElementById("pcaModuleFilter").value;
  const resFilter = document.getElementById("pcaResultFilter").value;
  const profiles = getActiveProfiles();
  const clusterKey = `cluster_k${state.activeK}`;

  const filtered = (state.data.sample_students || []).filter((s) => {
    if (modFilter !== "ALL" && s.code_module !== modFilter) return false;
    if (resFilter !== "ALL" && s.final_result !== resFilter) return false;
    return true;
  });

  const datasets = profiles.map((p) => {
    const pts = filtered
      .filter((s) => s[clusterKey] === p.cluster_id)
      .map((s) => ({
        x: s.pca_1,
        y: s.pca_2,
        meta: s,
      }));
    return {
      label: `C${p.cluster_id}: ${p.short_name}`,
      data: pts,
      backgroundColor: p.color + "88",
      borderColor: p.color,
      pointRadius: 3.3,
      pointHoverRadius: 6,
    };
  });

  // Centroids overlay
  datasets.push({
    label: "Centroid Klaster",
    data: profiles.map((p) => ({
      x: p.centroid_pca[0],
      y: p.centroid_pca[1],
      centroidName: p.name,
    })),
    backgroundColor: "#0F172A",
    borderColor: "#FFFFFF",
    borderWidth: 2,
    pointStyle: "rectRot",
    pointRadius: 8,
    pointHoverRadius: 10,
  });

  if (state.predictedPoint) {
    datasets.push({
      label: "Siswa Simulasi (Prediksi)",
      data: [{ x: state.predictedPoint[0], y: state.predictedPoint[1] }],
      backgroundColor: "#EC4899",
      borderColor: "#FFFFFF",
      borderWidth: 2,
      pointStyle: "star",
      pointRadius: 11,
      pointHoverRadius: 13,
    });
  }

  const ev = state.data.pca.explained_variance_ratio;
  const ctx = document.getElementById("pcaScatterChart").getContext("2d");
  state.charts.pca = new Chart(ctx, {
    type: "scatter",
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label(ctxItem) {
              const raw = ctxItem.raw;
              if (raw.meta) {
                const m = raw.meta;
                return `${ctxItem.dataset.label} | ID ${m.id_student} (${m.code_module}) | Klik: ${m.total_clicks}, Nilai: ${m.avg_score}, ${m.final_result}`;
              }
              if (raw.centroidName) {
                return `Centroid: ${raw.centroidName}`;
              }
              return `${ctxItem.dataset.label} (${raw.x}, ${raw.y})`;
            },
          },
        },
      },
      scales: {
        x: { title: { display: true, text: `PC 1 (${(ev[0] * 100).toFixed(1)}% varians)` } },
        y: { title: { display: true, text: `PC 2 (${(ev[1] * 100).toFixed(1)}% varians)` } },
      },
    },
  });
}

function renderRadarChart() {
  destroyChart("radar");
  const profiles = getActiveProfiles();
  const maxClicks = Math.max(...profiles.map((p) => p.metrics.total_clicks_mean), 1);
  const maxDays = Math.max(...profiles.map((p) => p.metrics.active_days_mean), 1);

  const datasets = profiles.map((p) => {
    const m = p.metrics;
    return {
      label: `C${p.cluster_id}: ${p.short_name}`,
      data: [
        Math.round((100 * m.total_clicks_mean) / maxClicks),
        Math.round((100 * m.active_days_mean) / maxDays),
        m.ratio_content_pct,
        m.ratio_collaborative_pct,
        m.ratio_practice_pct,
        m.avg_score_mean,
      ],
      borderColor: p.color,
      backgroundColor: p.color + "22",
      borderWidth: 2,
      pointRadius: 3,
    };
  });

  const ctx = document.getElementById("radarStyleChart").getContext("2d");
  state.charts.radar = new Chart(ctx, {
    type: "radar",
    data: {
      labels: ["Intensitas Klik", "Hari Aktif", "Konten (%)", "Kolaboratif (%)", "Praktik/Kuis (%)", "Rata² Nilai"],
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: {
        r: { min: 0, max: 100, ticks: { stepSize: 25, backdropColor: "transparent" } },
      },
    },
  });
}

function renderOutcomeStackedChart() {
  destroyChart("outcome");
  const profiles = getActiveProfiles();
  const labels = profiles.map((p) => `C${p.cluster_id}: ${p.short_name}`);
  const categories = [
    { key: "Distinction", color: "#059669" },
    { key: "Pass", color: "#3B82F6" },
    { key: "Fail", color: "#F59E0B" },
    { key: "Withdrawn", color: "#EF4444" },
  ];

  const datasets = categories.map((cat) => ({
    label: cat.key,
    backgroundColor: cat.color,
    data: profiles.map((p) => {
      const cnt = (p.final_result_counts && p.final_result_counts[cat.key]) || 0;
      return Number(((100 * cnt) / Math.max(p.count, 1)).toFixed(1));
    }),
  }));

  const ctx = document.getElementById("outcomeStackedChart").getContext("2d");
  state.charts.outcome = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom" } },
      scales: {
        x: { stacked: true },
        y: { stacked: true, max: 100, title: { display: true, text: "Persentase (%)" } },
      },
    },
  });
}

function renderElbowSilhouetteChart() {
  destroyChart("elbow");
  const evals = state.data.k_evaluations || [];
  const ctx = document.getElementById("elbowSilhouetteChart").getContext("2d");
  state.charts.elbow = new Chart(ctx, {
    type: "line",
    data: {
      labels: evals.map((e) => `K=${e.k}`),
      datasets: [
        {
          label: "Inertia (WCSS)",
          data: evals.map((e) => e.inertia),
          borderColor: "#4F46E5",
          backgroundColor: "#4F46E522",
          yAxisID: "y",
          tension: 0.25,
          borderWidth: 2.5,
        },
        {
          label: "Silhouette Score",
          data: evals.map((e) => e.silhouette),
          borderColor: "#10B981",
          backgroundColor: "#10B98122",
          yAxisID: "y1",
          tension: 0.25,
          borderWidth: 2.5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom" } },
      scales: {
        y: { type: "linear", position: "left", title: { display: true, text: "Inertia" } },
        y1: {
          type: "linear",
          position: "right",
          grid: { drawOnChartArea: false },
          title: { display: true, text: "Silhouette" },
        },
      },
    },
  });
}

function renderActivityBarChart() {
  destroyChart("activity");
  const raw = state.data.dataset_summary.global_activity_clicks || {};
  const mapping = state.data.activity_group_mapping || {};
  const actToColor = {};
  for (const [grp, list] of Object.entries(mapping)) {
    for (const act of list) {
      actToColor[act] = ACTIVITY_GROUP_COLORS[grp] || "#64748B";
    }
  }

  const topEntries = Object.entries(raw).slice(0, 12);
  const ctx = document.getElementById("activityBarChart").getContext("2d");
  state.charts.activity = new Chart(ctx, {
    type: "bar",
    data: {
      labels: topEntries.map(([k]) => k),
      datasets: [
        {
          label: "Total Klik VLE",
          data: topEntries.map(([, v]) => v),
          backgroundColor: topEntries.map(([k]) => actToColor[k] || "#64748B"),
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { title: { display: true, text: "Jumlah Total Klik" } },
      },
    },
  });
}

function renderModuleTable() {
  const tbody = document.querySelector("#moduleTable tbody");
  const mods = state.data.module_breakdown || [];
  tbody.innerHTML = mods
    .map(
      (m) => `
      <tr>
        <td><strong>Modul ${m.code_module}</strong></td>
        <td>${fmtInt(m.total_students)}</td>
        <td>${fmtInt(m.avg_clicks)}</td>
        <td>${m.avg_active_days} hari</td>
        <td>${m.avg_score}</td>
        <td><strong>${m.pass_rate}%</strong></td>
      </tr>`
    )
    .join("");
}

async function handleRecluster(e) {
  e.preventDefault();
  const mod = document.getElementById("reclusterModule").value;
  const k = Number(document.getElementById("reclusterK").value);
  const out = document.getElementById("reclusterResult");
  out.innerHTML = '<p class="muted">Menjalankan K-Means pada server scikit-learn...</p>';

  try {
    const res = await fetch("/api/recluster", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module: mod, k }),
    });
    const data = await res.json();
    if (!res.ok) {
      out.innerHTML = `<p class="muted">${data.error || "Terjadi kesalahan."}</p>`;
      return;
    }

    out.innerHTML = `
      <div class="kpi-sub" style="margin-bottom:10px;">
        Subset: <strong>${mod === "ALL" ? "Semua Modul" : "Modul " + mod}</strong> •
        Sampel: <strong>${fmtInt(data.total_students)}</strong> •
        Silhouette: <strong>${data.silhouette}</strong> •
        Inertia: <strong>${fmtInt(data.inertia)}</strong>
      </div>
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Klaster</th>
              <th>Jumlah</th>
              <th>Klik</th>
              <th>Konten</th>
              <th>Forum</th>
              <th>Kuis</th>
              <th>Nilai</th>
              <th>Lulus</th>
            </tr>
          </thead>
          <tbody>
            ${data.clusters
              .map(
                (c) => `
              <tr>
                <td><strong>C${c.cluster_id}</strong></td>
                <td>${fmtInt(c.count)} (${c.percentage}%)</td>
                <td>${fmtInt(c.avg_clicks)}</td>
                <td>${c.ratio_content_pct}%</td>
                <td>${c.ratio_collaborative_pct}%</td>
                <td>${c.ratio_practice_pct}%</td>
                <td>${c.avg_score}</td>
                <td><strong>${c.pass_distinction_rate}%</strong></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  } catch (err) {
    out.innerHTML = '<p class="muted">Endpoint live K-Means membutuhkan backend server Python (<code>python server.py</code>).</p>';
  }
}

function predictClientFallback(payload) {
  const profiles = getActiveProfiles();
  const totalClicks = Math.max(0, payload.total_clicks);
  const activeDays = Math.max(0, payload.active_days);
  const wSum = payload.pct_content + payload.pct_collaborative + payload.pct_practice + payload.pct_exploratory;
  const rCont = wSum > 0 ? payload.pct_content / wSum : 0;
  const rCol = wSum > 0 ? payload.pct_collaborative / wSum : 0;
  const rPrac = wSum > 0 ? payload.pct_practice / wSum : 0;
  const rExp = wSum > 0 ? payload.pct_exploratory / wSum : 0;

  const raw = [
    Math.log1p(totalClicks),
    activeDays,
    activeDays > 0 ? totalClicks / activeDays : 0,
    payload.activity_diversity,
    rCont,
    rCol,
    rPrac,
    rExp,
    payload.early_clicks_pct / 100,
    payload.avg_score,
    payload.assessments_submitted,
    payload.timeliness_score,
  ];
  const mean = state.data.scaler.mean;
  const scale = state.data.scaler.scale;
  const z = raw.map((v, i) => (v - mean[i]) / (scale[i] || 1));

  const comp = state.data.pca.components;
  const pcaPt = [
    z.reduce((acc, v, i) => acc + v * comp[0][i], 0),
    z.reduce((acc, v, i) => acc + v * comp[1][i], 0),
  ];

  const distances = profiles
    .map((p) => {
      const dist = Math.sqrt(
        p.centroid_scaled.reduce((acc, c, i) => acc + (z[i] - c) ** 2, 0)
      );
      return {
        cluster_id: p.cluster_id,
        name: p.name,
        short_name: p.short_name,
        color: p.color,
        distance: Number(dist.toFixed(4)),
      };
    })
    .sort((a, b) => a.distance - b.distance);

  const predicted = profiles.find((p) => p.cluster_id === distances[0].cluster_id);
  return { predicted_cluster: predicted, distances, pca_point: pcaPt };
}

async function runPrediction() {
  const payload = {
    k: state.activeK,
    total_clicks: Number(document.getElementById("inClicks").value),
    active_days: Number(document.getElementById("inDays").value),
    activity_diversity: Number(document.getElementById("inDiversity").value),
    early_clicks_pct: Number(document.getElementById("inEarly").value),
    avg_score: Number(document.getElementById("inScore").value),
    assessments_submitted: Number(document.getElementById("inAssess").value),
    pct_content: Number(document.getElementById("inContent").value),
    pct_collaborative: Number(document.getElementById("inCollab").value),
    pct_practice: Number(document.getElementById("inPractice").value),
    pct_exploratory: Number(document.getElementById("inExplore").value),
    timeliness_score: Number(document.getElementById("inTimeliness").value),
  };

  let result;
  try {
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error("Fallback");
    result = await res.json();
  } catch {
    result = predictClientFallback(payload);
  }

  state.predictedPoint = result.pca_point;
  renderPcaChart();

  const p = result.predicted_cluster;
  const maxDist = Math.max(...result.distances.map((d) => d.distance), 1);

  document.getElementById("predictOutput").innerHTML = `
    <div class="predict-hero" style="border-left-color: ${p.color}">
      <span class="cluster-badge" style="background: ${p.color}">Klaster ${p.cluster_id} • ${p.learning_style}</span>
      <h4>${p.name}</h4>
      <p class="cluster-desc">${p.description}</p>
      <p style="font-size:0.83rem;margin-top:8px;"><strong>Rekomendasi:</strong> ${p.recommendation}</p>
    </div>

    <div>
      <div style="font-size:0.82rem;font-weight:700;margin-bottom:8px;">Jarak ke Setiap Centroid Klaster (Makin Kecil Makin Dekat)</div>
      <div class="distance-list">
        ${result.distances
          .map((d) => {
            const pct = Math.min(100, (100 * d.distance) / maxDist);
            return `
            <div class="dist-row">
              <span>C${d.cluster_id}: ${d.short_name}</span>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:${d.color}"></div></div>
              <span style="text-align:right;font-family:'JetBrains Mono',monospace;">${d.distance.toFixed(2)}</span>
            </div>`;
          })
          .join("")}
      </div>
    </div>`;
}

async function loadStudentsTable() {
  const q = document.getElementById("studentSearch").value.trim();
  const mod = document.getElementById("tblModuleFilter").value;
  const resVal = document.getElementById("tblResultFilter").value;
  const cid = document.getElementById("tblClusterFilter").value;

  let data;
  try {
    const qs = new URLSearchParams({
      k: String(state.activeK),
      module: mod,
      result: resVal,
      cluster: cid,
      q,
      page: String(state.tablePage),
      page_size: "12",
    });
    const res = await fetch(`/api/students?${qs.toString()}`);
    if (!res.ok) throw new Error("Fallback");
    data = await res.json();
  } catch {
    const cKey = `cluster_k${state.activeK}`;
    const filtered = (state.data.sample_students || []).filter((s) => {
      if (mod !== "ALL" && s.code_module !== mod) return false;
      if (resVal !== "ALL" && s.final_result !== resVal) return false;
      if (cid !== "ALL" && String(s[cKey]) !== cid) return false;
      if (q && !String(s.id_student).includes(q) && !s.code_module.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
    const pageSize = 12;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (state.tablePage - 1) * pageSize;
    data = {
      total,
      page: state.tablePage,
      total_pages: totalPages,
      rows: filtered.slice(start, start + pageSize).map((r) => ({ ...r, cluster_id: r[cKey] })),
    };
  }

  state.tableTotalPages = data.total_pages;
  const lookup = getClusterLookup();
  const tbody = document.querySelector("#studentsTable tbody");

  if (!data.rows.length) {
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:#64748b;">Tidak ada siswa yang cocok dengan filter.</td></tr>';
  } else {
    tbody.innerHTML = data.rows
      .map((r) => {
        const c = lookup[r.cluster_id] || { short_name: `C${r.cluster_id}`, color: "#64748B" };
        return `
        <tr>
          <td><code>${r.id_student}</code></td>
          <td>${r.code_module} (${r.code_presentation})</td>
          <td><span class="status-chip chip-${r.final_result}">${r.final_result}</span></td>
          <td>${fmtInt(r.total_clicks)}</td>
          <td>${r.active_days} hr</td>
          <td>${r.ratio_content}%</td>
          <td>${r.ratio_collaborative}%</td>
          <td>${r.ratio_practice}%</td>
          <td>${r.avg_score}</td>
          <td>
            <span class="cluster-pill">
              <span class="cluster-dot" style="background:${c.color}"></span>
              C${r.cluster_id}: ${c.short_name}
            </span>
          </td>
        </tr>`;
      })
      .join("");
  }

  document.getElementById("paginationInfo").textContent =
    `Halaman ${data.page} dari ${data.total_pages} (${fmtInt(data.total)} siswa)`;
  document.getElementById("prevPageBtn").disabled = data.page <= 1;
  document.getElementById("nextPageBtn").disabled = data.page >= data.total_pages;
}

document.addEventListener("DOMContentLoaded", init);
