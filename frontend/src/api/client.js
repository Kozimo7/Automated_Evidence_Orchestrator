/**
 * API client for the Evidence Orchestrator backend.
 * Base URL points to the FastAPI server.
 */

const API_BASE = 'http://localhost:8000/api/v1/ingest';

/**
 * Upload one or more files to the ingestion endpoint.
 * @param {File[]} files
 * @returns {Promise<{results: Array, summary_message: string}>}
 */
export async function uploadFiles(files) {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  const res = await fetch(`${API_BASE}/`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
  return res.json();
}

/**
 * List all evidence files, with optional filters.
 * @param {{ status?: string, file_type?: string }} filters
 * @returns {Promise<Array>}
 */
export async function listEvidence(filters = {}) {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.file_type) params.set('file_type', filters.file_type);

  const url = `${API_BASE}/?${params.toString()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`List failed: ${res.status}`);
  return res.json();
}

/**
 * Get a single evidence file's metadata.
 * @param {string} id
 * @returns {Promise<Object>}
 */
export async function getEvidence(id) {
  const res = await fetch(`${API_BASE}/${id}`);
  if (!res.ok) throw new Error(`Get evidence failed: ${res.status}`);
  return res.json();
}

/**
 * Get the processed JSON (Unified Evidence Schema) for a file.
 * @param {string} id
 * @returns {Promise<Object>}
 */
export async function getEvidenceJson(id) {
  const res = await fetch(`${API_BASE}/${id}/json`);
  if (!res.ok) throw new Error(`Get JSON failed: ${res.status}`);
  return res.json();
}

/**
 * Get the URL to download the original file directly.
 * Useful for <iframe>, <video>, <img> or <audio> tags.
 * @param {string} id
 * @returns {string}
 */
export function getEvidenceDownloadUrl(id) {
  return `${API_BASE}/${id}/download`;
}

/**
 * Get ingestion statistics (counts by status and type).
 * @returns {Promise<{total: number, by_status: Object, by_type: Object}>}
 */
export async function getStats() {
  const res = await fetch(`${API_BASE}/stats`);
  if (!res.ok) throw new Error(`Stats failed: ${res.status}`);
  return res.json();
}

/**
 * Check the API health.
 * @returns {Promise<Object>}
 */
export async function healthCheck() {
  const res = await fetch('http://localhost:8000/health');
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`);
  return res.json();
}

/**
 * Get detailed health status for every backing service.
 * @returns {Promise<{services: Object}>}
 */
export async function getServiceHealth() {
  const res = await fetch('http://localhost:8000/health/services');
  if (!res.ok) throw new Error(`Service health failed: ${res.status}`);
  return res.json();
}

/**
 * Get the current system settings/configuration.
 * @returns {Promise<Object>}
 */
export async function getSystemSettings() {
  const res = await fetch('http://localhost:8000/system/settings');
  if (!res.ok) throw new Error(`System settings failed: ${res.status}`);
  return res.json();
}

/**
 * Get aggregated system information (stats, uptime, graph, storage).
 * @returns {Promise<Object>}
 */
export async function getSystemInfo() {
  const res = await fetch('http://localhost:8000/system/info');
  if (!res.ok) throw new Error(`System info failed: ${res.status}`);
  return res.json();
}

const ADMIN_BASE = 'http://localhost:8000/api/v1/admin';

/**
 * Get dynamic compute settings (local CPU vs Colab GPU).
 * @returns {Promise<{compute_mode: string, colab_url: string, colab_ollama_model: string, fallback_to_local: boolean, has_auth_token: boolean}>}
 */
export async function getComputeSettings() {
  const res = await fetch(`${ADMIN_BASE}/compute-settings`);
  if (!res.ok) throw new Error(`Get compute settings failed: ${res.status}`);
  return res.json();
}

/**
 * Save dynamic compute settings to Redis (takes effect immediately, no restart).
 * @param {Object} payload
 * @returns {Promise<Object>}
 */
export async function updateComputeSettings(payload) {
  const res = await fetch(`${ADMIN_BASE}/compute-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Update compute settings failed: ${res.status}`);
  return res.json();
}

/**
 * Test connection to the unified Colab GPU tunnel URL.
 * @param {{ colab_url?: string, colab_auth_token?: string }} payload
 * @returns {Promise<{ok: boolean, gpu?: string, whisper_model?: string, ollama_status?: string, ollama_models?: string[], error?: string}>}
 */
export async function testColabConnection(payload = {}) {
  const res = await fetch(`${ADMIN_BASE}/compute-settings/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Test connection failed: ${res.status}`);
  return res.json();
}

/**
 * Delete an evidence file from storage and database.
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function deleteEvidence(id) {
  const res = await fetch(`${API_BASE}/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
}

/**
 * Retry processing a failed or stuck evidence file.
 * @param {string} id
 * @returns {Promise<{status: string, stage: string, id: string}>}
 */
export async function retryEvidence(id) {
  const res = await fetch(`${API_BASE}/${id}/retry`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Retry failed: ${res.status}`);
  return res.json();
}

/**
 * Get real-time worker status (active tasks, logs, etc).
 * @returns {Promise<{active_tasks: Array, completed_today: number, processed_bytes_today: number, logs: Array}>}
 */
export async function getWorkerStatus() {
  const res = await fetch(`${API_BASE}/worker-status`);
  if (!res.ok) throw new Error(`Worker status failed: ${res.status}`);
  return res.json();
}

/**
 * Clear the worker logs.
 * @returns {Promise<{status: string}>}
 */
export async function clearWorkerLogs() {
  const res = await fetch(`${API_BASE}/worker/logs/clear`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Clear logs failed: ${res.status}`);
  return res.json();
}

/**
 * Wipe the entire system state (Neo4j, Postgres, Storage, Celery)
 * @returns {Promise<{status: string, message: string}>}
 */
export async function nukeSystem() {
  const res = await fetch(`${API_BASE}/system/nuke`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`System nuke failed: ${res.status}`);
  return res.json();
}

// ── Orchestration API ────────────────────────────────────────────────────────

const ORCHESTRATION_BASE = 'http://localhost:8000/orchestration';

/**
 * Query evidence chains and compute trust score for an entity.
 * @param {string} entityName
 * @param {string|null} [investigationDate=null] ISO 8601 Date
 * @param {number} [minTrust=0.10]
 * @param {number} [maxResults=20]
 * @returns {Promise<{entity: string, claim_confidence: number, evidence: Array}>}
 */
export async function queryEvidence(entityName, investigationDate = null, minTrust = 0.10, maxResults = 20) {
  const res = await fetch(`${ORCHESTRATION_BASE}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entity_name: entityName,
      investigation_date: investigationDate,
      min_trust_threshold: minTrust,
      max_results: maxResults,
    }),
  });
  if (!res.ok) throw new Error(`Query evidence failed: ${res.status}`);
  return res.json();
}

/**
 * Retrieve the relationship subgraph around an entity.
 * @param {string} entityName
 * @param {string|null} [investigationDate=null] ISO 8601 Date
 * @param {number} [depth=2]
 * @returns {Promise<{entity: string, nodes: Array, edges: Array}>}
 */
export async function queryGraph(entityName, investigationDate = null, depth = 2) {
  const res = await fetch(`${ORCHESTRATION_BASE}/graph`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entity_name: entityName,
      investigation_date: investigationDate,
      depth,
    }),
  });
  if (!res.ok) throw new Error(`Query graph failed: ${res.status}`);
  return res.json();
}

/**
 * Manually trigger graph ingestion for a document.
 * @param {string} evidenceId
 * @returns {Promise<Object>}
 */
export async function triggerGraphIngest(evidenceId) {
  const res = await fetch(`${ORCHESTRATION_BASE}/ingest/${evidenceId}`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Trigger graph ingest failed: ${res.status}`);
  return res.json();
}

/**
 * Fetch all nodes of a specific type.
 * @param {string} nodeType ('Document', 'Entity', 'Claim', 'Chunk')
 * @returns {Promise<{nodes: Array, edges: Array}>}
 */
export async function queryNodesByType(nodeType) {
  const res = await fetch(`${ORCHESTRATION_BASE}/nodes/${nodeType}`);
  if (!res.ok) throw new Error(`Query nodes by type failed: ${res.status}`);
  return res.json();
}
