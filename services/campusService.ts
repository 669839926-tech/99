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
  User,
} from '../types';

export interface CampusAuthResult {
  user: User;
  token: string;
}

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
    ...options,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || payload?.message || `请求失败 (${res.status})`);
  }
  return payload as T;
};

export const authenticateCampusUser = async (
  username: string,
  password: string
): Promise<CampusAuthResult> => {
  return requestJson<CampusAuthResult>('/api/campus/auth', null, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
};

export const fetchCampusBootstrap = async (token: string): Promise<CampusBootstrapResponse> => {
  return requestJson<CampusBootstrapResponse>('/api/campus/bootstrap', token, {
    method: 'GET',
  });
};

// --- Schools ---
export const createCampusSchool = (token: string, data: Partial<CampusSchool>) =>
  requestJson<CampusSchool>('/api/campus/schools', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusSchool = (token: string, id: string, data: Partial<CampusSchool>) =>
  requestJson<CampusSchool>(`/api/campus/schools/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusSchool = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/schools/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });

// --- Teams ---
export const createCampusTeam = (token: string, data: Partial<CampusTeam>) =>
  requestJson<CampusTeam>('/api/campus/teams', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusTeam = (token: string, id: string, data: Partial<CampusTeam>) =>
  requestJson<CampusTeam>(`/api/campus/teams/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusTeam = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/teams/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });

// --- Players ---
export const createCampusPlayer = (token: string, data: Partial<CampusPlayer>) =>
  requestJson<CampusPlayer>('/api/campus/players', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusPlayer = (token: string, id: string, data: Partial<CampusPlayer>) =>
  requestJson<CampusPlayer>(`/api/campus/players/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusPlayer = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/players/${encodeURIComponent(id)}`, token, {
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
    '/api/campus/players/batch-import',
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
  requestJson<{ movedCount: number }>('/api/campus/players/batch-transfer', token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const exportCampusPlayersAuthorized = (
  token: string,
  payload: { schoolId?: string; teamId?: string }
) =>
  requestJson<{ players: CampusPlayer[]; count: number }>('/api/campus/players/export', token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// --- Trainings ---
export const createCampusTraining = (token: string, data: Partial<CampusTrainingSession>) =>
  requestJson<CampusTrainingSession>('/api/campus/trainings', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusTraining = (token: string, id: string, data: Partial<CampusTrainingSession>) =>
  requestJson<CampusTrainingSession>(`/api/campus/trainings/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusTraining = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/trainings/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });

// --- Matches ---
export const createCampusMatch = (token: string, data: Partial<CampusMatch>) =>
  requestJson<CampusMatch>('/api/campus/matches', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusMatch = (token: string, id: string, data: Partial<CampusMatch>) =>
  requestJson<CampusMatch>(`/api/campus/matches/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusMatch = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/matches/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });

// --- Resources ---
export const createCampusResource = (token: string, data: Partial<CampusResourceLog>) =>
  requestJson<CampusResourceLog>('/api/campus/resources', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusResource = (token: string, id: string, data: Partial<CampusResourceLog>) =>
  requestJson<CampusResourceLog>(`/api/campus/resources/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusResource = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/resources/${encodeURIComponent(id)}`, token, {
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
    `/api/campus/evaluations/snapshot?schoolId=${encodeURIComponent(schoolId)}&startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
    token,
    { method: 'GET' }
  );

export const createCampusEvaluation = (token: string, data: Partial<CampusEvaluationReport>) =>
  requestJson<CampusEvaluationReport>('/api/campus/evaluations', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusEvaluation = (token: string, id: string, data: Partial<CampusEvaluationReport>) =>
  requestJson<CampusEvaluationReport>(`/api/campus/evaluations/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusEvaluation = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/evaluations/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });

// --- Charity ---
export const createCampusCharity = (token: string, data: Partial<CampusCharityActivity>) =>
  requestJson<CampusCharityActivity>('/api/campus/charity', token, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCampusCharity = (token: string, id: string, data: Partial<CampusCharityActivity>) =>
  requestJson<CampusCharityActivity>(`/api/campus/charity/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCampusCharity = (token: string, id: string) =>
  requestJson<{ success: boolean }>(`/api/campus/charity/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });
