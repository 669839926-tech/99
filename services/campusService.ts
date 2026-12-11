import {
  CampusBootstrapResponse,
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  CampusTrainingSession,
  CampusMatch,
  CampusResourceLog,
  CampusEvaluationReport,
  CampusEvaluationStatsSnapshot,
  CampusCharityActivity,
  CampusSyncStatus,
  User,
} from '../types';

export interface CampusAuthResult {
  user: User;
  token: string;
}

const campusUrl = (resource: string, extraQuery?: Record<string, string>) => {
  const params = new URLSearchParams({ resource, ...(extraQuery || {}) });
  return `/api/campus?${params.toString()}`;
};

type SyncListener = (status: Partial<CampusSyncStatus>) => void;
const syncListeners = new Set<SyncListener>();

export const subscribeCampusSyncStatus = (listener: SyncListener): (() => void) => {
  syncListeners.add(listener);
  return () => {
    syncListeners.delete(listener);
  };
};

const emitSyncHeaders = (res: Response) => {
  const syncedHeader = res.headers.get('X-Campus-Cloud-Synced');
  if (syncedHeader === null) return;
  const errRaw = res.headers.get('X-Campus-Cloud-Error');
  const updatedAt = res.headers.get('X-Campus-Updated-At') || undefined;
  const cloudSynced = syncedHeader === 'true';
  const patch: Partial<CampusSyncStatus> = {
    cloudSynced,
    cloudError: errRaw ? decodeURIComponent(errRaw) : null,
    updatedAt,
    ...(cloudSynced ? { lastCloudSyncAt: new Date().toISOString() } : {}),
  };
  syncListeners.forEach((fn) => fn(patch));
};

const requestJson = async <T>(
  url: string,
  token: string | null,
  options: RequestInit = {}
): Promise<T> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
  });

  emitSyncHeaders(res);

  const rawText = await res.text().catch(() => '');
  let payload: any = {};
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = {};
    }
  }
  if (!res.ok) {
    const msg = payload?.error || payload?.message || `请求失败 (${res.status})`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return payload as T;
};

export const authenticateCampusUser = async (
  username: string,
  password: string
): Promise<CampusAuthResult> => {
  return requestJson<CampusAuthResult>(campusUrl('auth'), null, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
};

export const fetchCampusBootstrap = async (token: string): Promise<CampusBootstrapResponse> => {
  return requestJson<CampusBootstrapResponse>(campusUrl('bootstrap'), token, {
    method: 'GET',
  });
};

// --- Schools ---
export const createCampusSchool = (token: string, data: Partial<CampusSchool>) =>
  requestJson<CampusSchool>(campusUrl('schools'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusSchool = (token: string, id: string, data: Partial<CampusSchool>) =>
  requestJson<CampusSchool>(campusUrl(`schools/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusSchool = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`schools/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Teams ---
export const createCampusTeam = (token: string, data: Partial<CampusTeam>) =>
  requestJson<CampusTeam>(campusUrl('teams'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusTeam = (token: string, id: string, data: Partial<CampusTeam>) =>
  requestJson<CampusTeam>(campusUrl(`teams/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusTeam = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`teams/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Players ---
export const createCampusPlayer = (token: string, data: Partial<CampusPlayer>) =>
  requestJson<CampusPlayer>(campusUrl('players'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusPlayer = (token: string, id: string, data: Partial<CampusPlayer>) =>
  requestJson<CampusPlayer>(campusUrl(`players/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusPlayer = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`players/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

export const batchImportCampusPlayers = (
  token: string,
  payload: {
    schoolId: string;
    teamId?: string;
    rows: any[];
    duplicatePolicy: 'skip' | 'overwrite';
  }
) =>
  requestJson<{ createdCount: number; updatedCount: number; skippedCount: number }>(
    campusUrl('players/batch-import'),
    token,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );

export const batchTransferCampusPlayers = (
  token: string,
  payload: { playerIds: string[]; targetTeamId?: string; reason?: string }
) =>
  requestJson<{ movedCount: number }>(campusUrl('players/batch-transfer'), token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const exportCampusPlayersAuthorized = (
  token: string,
  payload: { schoolId?: string; teamId?: string }
) =>
  requestJson<{ players: CampusPlayer[]; count: number }>(campusUrl('players/export'), token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// --- Trainings ---
export const createCampusTraining = (token: string, data: Partial<CampusTrainingSession>) =>
  requestJson<CampusTrainingSession>(campusUrl('trainings'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusTraining = (token: string, id: string, data: Partial<CampusTrainingSession>) =>
  requestJson<CampusTrainingSession>(campusUrl(`trainings/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusTraining = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`trainings/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Matches ---
export const createCampusMatch = (token: string, data: Partial<CampusMatch>) =>
  requestJson<CampusMatch>(campusUrl('matches'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusMatch = (token: string, id: string, data: Partial<CampusMatch>) =>
  requestJson<CampusMatch>(campusUrl(`matches/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusMatch = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`matches/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Resources ---
export const createCampusResource = (token: string, data: Partial<CampusResourceLog>) =>
  requestJson<CampusResourceLog>(campusUrl('resources'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusResource = (token: string, id: string, data: Partial<CampusResourceLog>) =>
  requestJson<CampusResourceLog>(campusUrl(`resources/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusResource = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`resources/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Evaluations ---
export const fetchEvaluationSnapshot = (
  token: string,
  schoolId: string,
  startDate: string,
  endDate: string
) =>
  requestJson<CampusEvaluationStatsSnapshot>(
    campusUrl('evaluations/snapshot', { schoolId, startDate, endDate }),
    token,
    { method: 'GET' }
  );

export const createCampusEvaluation = (token: string, data: Partial<CampusEvaluationReport>) =>
  requestJson<CampusEvaluationReport>(campusUrl('evaluations'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusEvaluation = (token: string, id: string, data: Partial<CampusEvaluationReport>) =>
  requestJson<CampusEvaluationReport>(campusUrl(`evaluations/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusEvaluation = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`evaluations/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Charity ---
export const createCampusCharity = (token: string, data: Partial<CampusCharityActivity>) =>
  requestJson<CampusCharityActivity>(campusUrl('charity'), token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusCharity = (token: string, id: string, data: Partial<CampusCharityActivity>) =>
  requestJson<CampusCharityActivity>(campusUrl(`charity/${encodeURIComponent(id)}`), token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusCharity = (token: string, id: string) =>
  requestJson<{ success: boolean }>(campusUrl(`charity/${encodeURIComponent(id)}`), token, {
    method: 'DELETE',
  });

// --- Cloud Sync & Backups ---
export interface CampusCloudSyncResponse {
  success: boolean;
  cloudSynced: boolean;
  cloudError?: string | null;
  updatedAt?: string;
  recordCount?: number;
  syncStatus?: CampusSyncStatus;
}

export interface CampusCloudBlobItem {
  url: string;
  downloadUrl?: string;
  pathname: string;
  size: number;
  uploadedAt: string;
}

export const syncCampusToCloud = (token: string, direction: 'push' | 'pull' = 'push') =>
  requestJson<CampusCloudSyncResponse>(campusUrl('sync-cloud'), token, {
    method: 'POST',
    body: JSON.stringify({ direction }),
  });

export const listCampusCloudBackups = (token: string) =>
  requestJson<{ success: boolean; blobs: CampusCloudBlobItem[]; message?: string }>(
    campusUrl('cloud-backups'),
    token,
    { method: 'GET' }
  );

export const createCampusCloudBackup = (token: string) =>
  requestJson<{ success: boolean; pathname: string; url: string; message: string }>(
    campusUrl('cloud-backup'),
    token,
    { method: 'POST' }
  );

export const restoreCampusCloudBackup = (token: string, url: string) =>
  requestJson<CampusCloudSyncResponse>(campusUrl('cloud-restore'), token, {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
