/**
 * API client for the Evidence Orchestrator backend.
 * Base URL points to the local FastAPI server.
 */

const HOST = 'http://localhost:8000';
const API_BASE = `${HOST}/api/v1/ingest`;
const INVESTIGATIONS_BASE = `${HOST}/api/v1/investigations`;
const ADMIN_BASE = `${HOST}/api/v1/admin`;
const ORCHESTRATION_BASE = `${HOST}/orchestration`;

function appendScope(params, investigationId) {
  if (investigationId && investigationId !== 'all') {
    params.set('investigation_id', investigationId);
  }
}

// ── Investigations (Case Folders / Projects) ─────────────────────────────────

export async function listInvestigations() {
  const res = await fetch(`${INVESTIGATIONS_BASE}/`);
  if (!res.ok) throw new Error(`List investigations failed: ${res.status}`);
  return res.json();
}

export async function createInvestigation({ name, description = '' }) {
  const res = await fetch(`${INVESTIGATIONS_BASE}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description: description || null }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Create investigation failed: ${res.status}`);
  }
  return res.json();
}

export async function updateInvestigation(id, { name, description }) {
  const res = await fetch(`${INVESTIGATIONS_BASE}/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Update investigation failed: ${res.status}`);
  }
  return res.json();
}

export async function deleteInvestigation(id, deleteFiles = false) {
  const params = new URLSearchParams();
  if (deleteFiles) params.set('delete_files', 'true');
  const res = await fetch(`${INVESTIGATIONS_BASE}/${id}?${params.toString()}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Delete investigation failed: ${res.status}`);
  }
}

// ── Ingestion & Evidence Files ───────────────────────────────────────────────

export async function uploadFiles(files, investigationId = null) {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  if (investigationId && investigationId !== 'all' && investigationId !== 'unassigned') {
    formData.append('investigation_id', investigationId);
  }

  const res = await fetch(`${API_BASE}/`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
  return res.json();
}

export async function listEvidence(filters = {}) {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.file_type) params.set('file_type', filters.file_type);
  appendScope(params, filters.investigation_id);

  const url = `${API_BASE}/?${params.toString()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`List failed: ${res.status}`);
  return res.json();
}

export async function getEvidence(id) {
  const res = await fetch(`${API_BASE}/${id}`);
  if (!res.ok) throw new Error(`Get evidence failed: ${res.status}`);
  return res.json();
}

export async function moveEvidenceInvestigation(evidenceId, investigationId) {
  const res = await fetch(`${API_BASE}/${evidenceId}/investigation`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ investigation_id: investigationId || null }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Move file failed: ${res.status}`);
  }
  return res.json();
}

export async function getEvidenceJson(id) {
  const res = await fetch(`${API_BASE}/${id}/json`);
  if (!res.ok) throw new Error(`Get JSON failed: ${res.status}`);
  return res.json();
}

export function getEvidenceDownloadUrl(id) {
  return `${API_BASE}/${id}/download`;
}

export async function getStats(investigationId = null) {
  const params = new URLSearchParams();
  appendScope(params, investigationId);
  const qs = params.toString();
  const res = await fetch(`${API_BASE}/stats${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`Stats failed: ${res.status}`);
  return res.json();
}

export async function healthCheck() {
  const res = await fetch(`${HOST}/health`);
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`);
  return res.json();
}

export async function getServiceHealth() {
  const res = await fetch(`${HOST}/health/services`);
  if (!res.ok) throw new Error(`Service health failed: ${res.status}`);
  return res.json();
}

export async function getSystemSettings() {
  const res = await fetch(`${HOST}/system/settings`);
  if (!res.ok) throw new Error(`System settings failed: ${res.status}`);
  return res.json();
}

export async function getSystemInfo(investigationId = null) {
  const params = new URLSearchParams();
  appendScope(params, investigationId);
  const qs = params.toString();
  const res = await fetch(`${HOST}/system/info${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`System info failed: ${res.status}`);
  return res.json();
}

export async function getComputeSettings() {
  const res = await fetch(`${ADMIN_BASE}/compute-settings`);
  if (!res.ok) throw new Error(`Get compute settings failed: ${res.status}`);
  return res.json();
}

export async function updateComputeSettings(payload) {
  const res = await fetch(`${ADMIN_BASE}/compute-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Update compute settings failed: ${res.status}`);
  return res.json();
}

export async function testColabConnection(payload = {}) {
  const res = await fetch(`${ADMIN_BASE}/compute-settings/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Test connection failed: ${res.status}`);
  return res.json();
}

export async function deleteEvidence(id) {
  const res = await fetch(`${API_BASE}/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
}

export async function retryEvidence(id) {
  const res = await fetch(`${API_BASE}/${id}/retry`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Retry failed: ${res.status}`);
  return res.json();
}

export async function getWorkerStatus() {
  const res = await fetch(`${API_BASE}/worker-status`);
  if (!res.ok) throw new Error(`Worker status failed: ${res.status}`);
  return res.json();
}

export async function clearWorkerLogs() {
  const res = await fetch(`${API_BASE}/worker/logs/clear`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Clear logs failed: ${res.status}`);
  return res.json();
}

export async function nukeSystem() {
  const res = await fetch(`${API_BASE}/system/nuke`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`System nuke failed: ${res.status}`);
  return res.json();
}

// ── Orchestration & Journalist Dossier API ───────────────────────────────────

export async function getDirectory(investigationId = null) {
  const params = new URLSearchParams();
  appendScope(params, investigationId);
  const qs = params.toString();
  const res = await fetch(`${ORCHESTRATION_BASE}/directory${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`Directory query failed: ${res.status}`);
  return res.json();
}

export async function getDocumentDossier(docId, investigationId = null) {
  const params = new URLSearchParams();
  appendScope(params, investigationId);
  const qs = params.toString();
  const res = await fetch(`${ORCHESTRATION_BASE}/documents/${docId}/dossier${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`Document dossier failed: ${res.status}`);
  return res.json();
}

export async function getEntityDossier(
  name,
  { investigationDate = null, minTrust = 0, investigationId = null } = {}
) {
  const params = new URLSearchParams();
  params.set('name', name);
  if (investigationDate) params.set('investigation_date', investigationDate);
  if (minTrust !== null && minTrust !== undefined) params.set('min_trust', String(minTrust));
  appendScope(params, investigationId);
  const res = await fetch(`${ORCHESTRATION_BASE}/entities/dossier?${params.toString()}`);
  if (!res.ok) throw new Error(`Entity dossier failed: ${res.status}`);
  return res.json();
}

export async function getClaimProvenance(claimId, investigationId = null) {
  const params = new URLSearchParams();
  appendScope(params, investigationId);
  const qs = params.toString();
  const res = await fetch(`${ORCHESTRATION_BASE}/claims/${claimId}${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`Claim provenance failed: ${res.status}`);
  return res.json();
}

export async function updateClaimVerification(claimId, { status, verification_note }) {
  const res = await fetch(`${ORCHESTRATION_BASE}/claims/${claimId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, verification_note }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Update claim failed: ${res.status}`);
  }
  return res.json();
}

export async function queryEvidence(
  entityName,
  investigationDate = null,
  minTrust = 0.1,
  maxResults = 20,
  investigationId = null
) {
  const res = await fetch(`${ORCHESTRATION_BASE}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entity_name: entityName,
      investigation_date: investigationDate,
      min_trust_threshold: minTrust,
      max_results: maxResults,
      investigation_id: investigationId && investigationId !== 'all' ? investigationId : null,
    }),
  });
  if (!res.ok) throw new Error(`Query evidence failed: ${res.status}`);
  return res.json();
}

export async function queryGraph(
  entityName,
  investigationDate = null,
  depth = 2,
  investigationId = null
) {
  const res = await fetch(`${ORCHESTRATION_BASE}/graph`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entity_name: entityName,
      investigation_date: investigationDate,
      depth,
      investigation_id: investigationId && investigationId !== 'all' ? investigationId : null,
    }),
  });
  if (!res.ok) throw new Error(`Query graph failed: ${res.status}`);
  return res.json();
}

export async function triggerGraphIngest(evidenceId) {
  const res = await fetch(`${ORCHESTRATION_BASE}/ingest/${evidenceId}`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Trigger graph ingest failed: ${res.status}`);
  return res.json();
}

export async function queryNodesByType(nodeType, investigationId = null) {
  const params = new URLSearchParams();
  appendScope(params, investigationId);
  const qs = params.toString();
  const res = await fetch(`${ORCHESTRATION_BASE}/nodes/${nodeType}${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`Query nodes by type failed: ${res.status}`);
  return res.json();
}
