const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || data.message || `Request failed (${response.status})`);
  }
  return data;
}

export function checkBackendHealth() {
  return request("/health");
}

export function getReports({ reportType = "all", category = "All items", search = "", status = "open" } = {}) {
  const params = new URLSearchParams();
  if (reportType && reportType !== "all") params.set("report_type", reportType);
  if (category && category !== "All items") params.set("category", category);
  if (search && search.trim()) params.set("search", search.trim());
  if (status) params.set("status", status);
  const qs = params.toString();
  return request(`/reports${qs ? `?${qs}` : ""}`);
}

export function getFoundItems() {
  return request("/reports/found");
}

export function createReport(payload) {
  return request("/reports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateReportStatus(reportId, status) {
  return request(`/reports/${reportId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function getMatches({ reportId = "", status = "all", minScore = 0 } = {}) {
  const params = new URLSearchParams();
  if (reportId) params.set("report_id", reportId);
  if (status && status !== "all") params.set("status", status);
  if (minScore > 0) params.set("min_score", String(minScore));
  const qs = params.toString();
  return request(`/matches${qs ? `?${qs}` : ""}`);
}

export function recomputeMatches() {
  return request("/matches/recompute", { method: "POST" });
}

export function updateMatchStatus(matchId, status) {
  return request(`/matches/${matchId}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function submitMatchClaim(matchId, payload) {
  return request(`/matches/${matchId}/claim`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getNetworkActivity() {
  return request("/activity");
}
