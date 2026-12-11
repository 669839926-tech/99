import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { put, list } from '@vercel/blob';
import type {
  User,
  UserRole,
  RolePermissions,
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  CampusTrainingSession,
  CampusMatch,
  CampusResourceLog,
  CampusEvaluationReport,
  CampusCharityActivity,
  CampusAuditLog,
  CampusClubConflict,
  CampusBootstrapResponse,
  CampusRosterHistoryRecord,
  CampusEvaluationStatsSnapshot,
  CampusSyncStatus,
} from '../types';

export interface CampusDatabase {
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  trainings: CampusTrainingSession[];
  matches: CampusMatch[];
  resources: CampusResourceLog[];
  evaluations: CampusEvaluationReport[];
  charityActivities: CampusCharityActivity[];
  auditLogs: CampusAuditLog[];
  updatedAt: string;
}

const CAMPUS_DB_FILENAME = 'campus_football_db.json';
const LOCAL_CAMPUS_DB_PATH = path.join(process.cwd(), 'campus_football_db.json');
const TMP_CAMPUS_DB_PATH = path.join('/tmp', 'campus_football_db.json');

const LOCAL_CLUB_DB_PATH = path.join(process.cwd(), 'football_manager_db.json');
const TMP_CLUB_DB_PATH = path.join('/tmp', 'football_manager_db.json');

// Session signing secret: reads env if configured, otherwise derives stable fallback when blob token is present
const IN_MEMORY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const getSessionSecret = () => {
  if (process.env.CAMPUS_SESSION_SECRET) return process.env.CAMPUS_SESSION_SECRET;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return crypto.createHash('sha256').update(`campus-session:${process.env.BLOB_READ_WRITE_TOKEN}`).digest('hex');
  }
  return IN_MEMORY_SESSION_SECRET;
};

const emptyCampusDB = (): CampusDatabase => ({
  schools: [],
  teams: [],
  players: [],
  trainings: [],
  matches: [],
  resources: [],
  evaluations: [],
  charityActivities: [],
  auditLogs: [],
  updatedAt: new Date().toISOString(),
});

const readJsonSafe = (filePath: string): any | null => {
  if (!fs.existsSync(filePath)) return null;
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    if (content && content.trim() !== '') {
      return JSON.parse(content);
    }
  } catch (err) {
    console.warn(`[Campus API] Failed to read JSON at ${filePath}:`, err);
  }
  return null;
};

const getFileMtime = (filePath: string): number => {
  try {
    if (!fs.existsSync(filePath)) return 0;
    return fs.statSync(filePath).mtimeMs || 0;
  } catch {
    return 0;
  }
};

const getBlobToken = (): string | null => {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token || token.trim() === '' || token === 'YOUR_BLOB_TOKEN_HERE') {
    return null;
  }
  return token.trim();
};

const withTimeout = <T>(promise: Promise<T>, ms: number, label = 'Operation'): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms)),
  ]);
};

const cacheBustUrl = (url: string): string => {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}t=${Date.now()}`;
};

const countCampusRecords = (db?: Partial<CampusDatabase> | null): number => {
  if (!db) return 0;
  return (
    (Array.isArray(db.schools) ? db.schools.length : 0) +
    (Array.isArray(db.teams) ? db.teams.length : 0) +
    (Array.isArray(db.players) ? db.players.length : 0) +
    (Array.isArray(db.trainings) ? db.trainings.length : 0) +
    (Array.isArray(db.matches) ? db.matches.length : 0) +
    (Array.isArray(db.resources) ? db.resources.length : 0) +
    (Array.isArray(db.evaluations) ? db.evaluations.length : 0) +
    (Array.isArray(db.charityActivities) ? db.charityActivities.length : 0)
  );
};

interface CampusWriteResult {
  localOk: boolean;
  cloudSynced: boolean;
  cloudUrl?: string;
  cloudError?: string | null;
  updatedAt: string;
}

interface RecentlyWrittenCampusDB {
  db: CampusDatabase;
  writtenAtMs: number;
  updatedAtMs: number;
}

let recentlyWrittenCampusDB: RecentlyWrittenCampusDB | null = null;
let lastCloudUploadAtMs = 0;

let lastSyncStatus: CampusSyncStatus = {
  cloudConfigured: Boolean(getBlobToken()),
  cloudSynced: false,
  lastCloudSyncAt: null,
  cloudError: null,
};

let lastClubCloudCheckAt = 0;

const readClubDB = (): any => {
  const tmpTime = getFileMtime(TMP_CLUB_DB_PATH);
  const localTime = getFileMtime(LOCAL_CLUB_DB_PATH);
  if (tmpTime >= localTime && tmpTime > 0) {
    return readJsonSafe(TMP_CLUB_DB_PATH) || readJsonSafe(LOCAL_CLUB_DB_PATH) || {};
  }
  return readJsonSafe(LOCAL_CLUB_DB_PATH) || readJsonSafe(TMP_CLUB_DB_PATH) || {};
};

const ensureClubDBFresh = async (): Promise<void> => {
  const localClub = readClubDB();
  const hasUsers = Array.isArray(localClub?.users) && localClub.users.length > 0;
  const now = Date.now();
  if (hasUsers && now - lastClubCloudCheckAt < 15000) return;

  const token = getBlobToken();
  if (!token) return;
  lastClubCloudCheckAt = now;

  try {
    const { blobs } = await withTimeout(list({ prefix: 'football_manager_db', token }), 5000, 'Club blob list');
    if (!blobs || blobs.length === 0) return;
    const sorted = [...blobs].sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
    const primary = sorted.find((b) => b.pathname === 'football_manager_db.json') || sorted[0];
    if (!primary) return;

    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(cacheBustUrl(primary.url), { cache: 'no-store', signal: controller.signal });
    clearTimeout(tid);
    if (!res.ok) return;
    const cloudClub = await res.json();
    if (!cloudClub || typeof cloudClub !== 'object') return;

    const localPlayersCount = Array.isArray(localClub?.players) ? localClub.players.length : 0;
    const cloudPlayersCount = Array.isArray(cloudClub?.players) ? cloudClub.players.length : 0;
    const shouldUpdateLocal = !hasUsers || cloudPlayersCount > localPlayersCount || !fs.existsSync(TMP_CLUB_DB_PATH);
    if (shouldUpdateLocal) {
      const jsonStr = JSON.stringify(cloudClub, null, 2);
      try {
        fs.writeFileSync(LOCAL_CLUB_DB_PATH + '.tmp', jsonStr, 'utf-8');
        fs.renameSync(LOCAL_CLUB_DB_PATH + '.tmp', LOCAL_CLUB_DB_PATH);
      } catch {
        // Ignore read-only root
      }
      try {
        const tmpDir = path.dirname(TMP_CLUB_DB_PATH);
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
        fs.writeFileSync(TMP_CLUB_DB_PATH + '.tmp', jsonStr, 'utf-8');
        fs.renameSync(TMP_CLUB_DB_PATH + '.tmp', TMP_CLUB_DB_PATH);
      } catch {
        // Ignore /tmp error
      }
    }
  } catch (err: any) {
    console.warn('[Campus API] Club DB cloud refresh skipped:', err?.message || err);
  }
};

const readLocalCampusDB = (): CampusDatabase | null => {
  const fromTmp = readJsonSafe(TMP_CAMPUS_DB_PATH);
  const fromRoot = readJsonSafe(LOCAL_CAMPUS_DB_PATH);

  if (fromTmp && fromRoot) {
    const tmpUpdated = Date.parse(fromTmp.updatedAt || '') || 0;
    const rootUpdated = Date.parse(fromRoot.updatedAt || '') || 0;
    if (tmpUpdated > rootUpdated) return { ...emptyCampusDB(), ...fromTmp };
    if (rootUpdated > tmpUpdated) return { ...emptyCampusDB(), ...fromRoot };
    const tmpMtime = getFileMtime(TMP_CAMPUS_DB_PATH);
    const rootMtime = getFileMtime(LOCAL_CAMPUS_DB_PATH);
    return { ...emptyCampusDB(), ...(tmpMtime >= rootMtime ? fromTmp : fromRoot) };
  }
  if (fromTmp) return { ...emptyCampusDB(), ...fromTmp };
  if (fromRoot) return { ...emptyCampusDB(), ...fromRoot };
  return null;
};

const rememberCampusDB = (db: CampusDatabase) => {
  const updatedAtMs = Date.parse(db.updatedAt || '') || Date.now();
  recentlyWrittenCampusDB = {
    db,
    writtenAtMs: Date.now(),
    updatedAtMs,
  };
};

const fetchCloudCampusDB = async (token: string): Promise<CampusDatabase | null> => {
  const { blobs } = await withTimeout(list({ prefix: 'campus_football_db', token }), 7000, 'Campus blob list');
  if (!blobs || blobs.length === 0) return null;
  const sorted = [...blobs].sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  const primary = sorted.find((b) => b.pathname === CAMPUS_DB_FILENAME) || sorted[0];
  if (!primary) return null;

  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(cacheBustUrl(primary.url), {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching cloud campus DB`);
    }
    const parsed = await res.json();
    return { ...emptyCampusDB(), ...parsed };
  } finally {
    clearTimeout(tid);
  }
};

const writeCampusDBLocal = (db: CampusDatabase): boolean => {
  let ok = false;
  const payload = JSON.stringify(db, null, 2);
  try {
    const tmpRoot = LOCAL_CAMPUS_DB_PATH + '.tmp';
    fs.writeFileSync(tmpRoot, payload, 'utf-8');
    fs.renameSync(tmpRoot, LOCAL_CAMPUS_DB_PATH);
    ok = true;
  } catch (err) {
    console.warn('[Campus API] Root DB write skipped/failed:', err);
  }
  try {
    const tmpDir = path.dirname(TMP_CAMPUS_DB_PATH);
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const tmpTmp = TMP_CAMPUS_DB_PATH + '.tmp';
    fs.writeFileSync(tmpTmp, payload, 'utf-8');
    fs.renameSync(tmpTmp, TMP_CAMPUS_DB_PATH);
    ok = true;
  } catch (err) {
    console.error('[Campus API] /tmp DB write failed:', err);
  }
  return ok;
};

const uploadCampusDBToCloud = async (stamped: CampusDatabase, token: string): Promise<{ url: string }> => {
  const result = await withTimeout(
    put(CAMPUS_DB_FILENAME, JSON.stringify(stamped), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
      contentType: 'application/json',
      token,
    }),
    20000,
    'Campus blob upload'
  );
  return { url: result.url };
};

const writeCampusDB = async (db: CampusDatabase): Promise<CampusWriteResult> => {
  const updatedAt = new Date().toISOString();
  const stamped: CampusDatabase = { ...db, updatedAt };
  rememberCampusDB(stamped);
  const localOk = writeCampusDBLocal(stamped);

  const token = getBlobToken();
  if (!token) {
    const msg = '未配置云端存储 Token (BLOB_READ_WRITE_TOKEN)';
    lastSyncStatus = {
      cloudConfigured: false,
      cloudSynced: false,
      lastCloudSyncAt: lastSyncStatus.lastCloudSyncAt || null,
      cloudError: msg,
      updatedAt,
    };
    return { localOk, cloudSynced: false, cloudError: msg, updatedAt };
  }

  try {
    const { url } = await uploadCampusDBToCloud(stamped, token);
    lastCloudUploadAtMs = Date.now();
    lastSyncStatus = {
      cloudConfigured: true,
      cloudSynced: true,
      lastCloudSyncAt: updatedAt,
      cloudError: null,
      updatedAt,
    };
    return { localOk, cloudSynced: true, cloudUrl: url, cloudError: null, updatedAt };
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.warn('[Campus API] Cloud blob sync failed:', msg);
    lastSyncStatus = {
      cloudConfigured: true,
      cloudSynced: false,
      lastCloudSyncAt: lastSyncStatus.lastCloudSyncAt || null,
      cloudError: msg,
      updatedAt,
    };
    return { localOk, cloudSynced: false, cloudError: msg, updatedAt };
  }
};

const readCampusDB = async (): Promise<CampusDatabase> => {
  const diskLocal = readLocalCampusDB();
  const diskTs = Date.parse(diskLocal?.updatedAt || '') || 0;
  const memFresh =
    recentlyWrittenCampusDB &&
    Date.now() - recentlyWrittenCampusDB.writtenAtMs < 120000 &&
    recentlyWrittenCampusDB.updatedAtMs >= diskTs
      ? recentlyWrittenCampusDB.db
      : null;
  const localData = memFresh || diskLocal;
  const token = getBlobToken();

  if (!token) {
    lastSyncStatus = {
      cloudConfigured: false,
      cloudSynced: false,
      lastCloudSyncAt: null,
      cloudError: '未配置云端存储 Token (BLOB_READ_WRITE_TOKEN)',
      updatedAt: localData?.updatedAt,
    };
    return localData || emptyCampusDB();
  }

  try {
    const cloudData = await fetchCloudCampusDB(token);
    if (!cloudData) {
      if (localData && (countCampusRecords(localData) > 0 || (localData.auditLogs || []).length > 0)) {
        // Cloud has no campus DB yet; push local data up immediately
        await writeCampusDB(localData);
        return localData;
      }
      lastSyncStatus = {
        cloudConfigured: true,
        cloudSynced: true,
        lastCloudSyncAt: new Date().toISOString(),
        cloudError: null,
        updatedAt: localData?.updatedAt,
      };
      return localData || emptyCampusDB();
    }

    if (!localData) {
      rememberCampusDB(cloudData);
      writeCampusDBLocal(cloudData);
      lastSyncStatus = {
        cloudConfigured: true,
        cloudSynced: true,
        lastCloudSyncAt: new Date().toISOString(),
        cloudError: null,
        updatedAt: cloudData.updatedAt,
      };
      return cloudData;
    }

    const cloudTs = Date.parse(cloudData.updatedAt || '') || 0;
    const localTs = Date.parse(localData.updatedAt || '') || 0;
    const cloudCount = countCampusRecords(cloudData);
    const localCount = countCampusRecords(localData);
    const isUntouchedEmptySeed =
      localCount === 0 && (!Array.isArray(localData.auditLogs) || localData.auditLogs.length === 0);

    // If we wrote or deleted records within Vercel Blob's 60s CDN cache window, never let a stale CDN snapshot overwrite local
    if (
      recentlyWrittenCampusDB &&
      Date.now() - recentlyWrittenCampusDB.writtenAtMs < 90000 &&
      cloudTs < recentlyWrittenCampusDB.updatedAtMs
    ) {
      lastSyncStatus = {
        cloudConfigured: true,
        cloudSynced: lastSyncStatus.cloudSynced,
        lastCloudSyncAt: lastSyncStatus.lastCloudSyncAt || recentlyWrittenCampusDB.db.updatedAt,
        cloudError: lastSyncStatus.cloudError,
        updatedAt: recentlyWrittenCampusDB.db.updatedAt,
      };
      return recentlyWrittenCampusDB.db;
    }

    // Cloud wins when local is an untouched empty seed (fresh container) OR cloud timestamp is strictly newer
    if ((isUntouchedEmptySeed && cloudCount > 0) || cloudTs > localTs) {
      rememberCampusDB(cloudData);
      writeCampusDBLocal(cloudData);
      lastSyncStatus = {
        cloudConfigured: true,
        cloudSynced: true,
        lastCloudSyncAt: new Date().toISOString(),
        cloudError: null,
        updatedAt: cloudData.updatedAt,
      };
      return cloudData;
    }

    // Local is strictly newer than cloud (including DELETEs where localCount < cloudCount) -> sync up if needed
    if (localTs > cloudTs) {
      if (!lastSyncStatus.cloudSynced || Date.now() - lastCloudUploadAtMs > 65000) {
        await writeCampusDB(localData);
      } else {
        lastSyncStatus = {
          cloudConfigured: true,
          cloudSynced: true,
          lastCloudSyncAt: lastSyncStatus.lastCloudSyncAt || localData.updatedAt,
          cloudError: null,
          updatedAt: localData.updatedAt,
        };
      }
      return localData;
    }

    lastSyncStatus = {
      cloudConfigured: true,
      cloudSynced: true,
      lastCloudSyncAt: lastSyncStatus.lastCloudSyncAt || new Date().toISOString(),
      cloudError: null,
      updatedAt: localData.updatedAt,
    };
    return localData;
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.warn('[Campus API] Cloud read fallback to local:', msg);
    lastSyncStatus = {
      cloudConfigured: true,
      cloudSynced: false,
      lastCloudSyncAt: lastSyncStatus.lastCloudSyncAt || null,
      cloudError: msg,
      updatedAt: localData?.updatedAt,
    };
    return localData || emptyCampusDB();
  }
};

const applySyncHeaders = (res: any, syncResult: CampusWriteResult | CampusSyncStatus) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Campus-Cloud-Synced', syncResult.cloudSynced ? 'true' : 'false');
  if (syncResult.updatedAt) {
    res.setHeader('X-Campus-Updated-At', syncResult.updatedAt);
  }
  if (syncResult.cloudError) {
    res.setHeader('X-Campus-Cloud-Error', encodeURIComponent(syncResult.cloudError));
  }
};

const commitAndRespond = async (res: any, db: CampusDatabase, statusCode: number, body: any) => {
  const writeRes = await writeCampusDB(db);
  applySyncHeaders(res, writeRes);
  if (!writeRes.localOk) {
    return res.status(500).json({
      error: writeRes.cloudError || '校园足球数据写入失败，请稍后重试',
    });
  }
  return res.status(statusCode).json(body);
};

// Signed Bearer Token Helpers
interface CampusTokenPayload {
  uid: string;
  role: UserRole;
  exp: number;
}

export const signCampusToken = (user: User): string => {
  const payloadObj: CampusTokenPayload = {
    uid: user.id,
    role: user.role,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
};

const verifyCampusToken = (tokenStr?: string): CampusTokenPayload | null => {
  if (!tokenStr || typeof tokenStr !== 'string') return null;
  const parts = tokenStr.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as CampusTokenPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
};

interface AuthScope {
  user: User;
  isDirector: boolean;
  canEditCampus: boolean;
  canViewCosts: boolean;
  canManageAllSchools: boolean;
  canExportPlayers: boolean;
  authorizedSchoolIds: Set<string>;
  authorizedTeamIds: Set<string>;
}

const getPermissionsForRole = (clubDb: any, role: UserRole): 'none' | 'view' | 'edit' => {
  const perms = clubDb?.permissions as Partial<RolePermissions> | undefined;
  if (perms && perms[role] && perms[role]?.campus) {
    return perms[role].campus;
  }
  if (role === 'director') return 'edit';
  if (role === 'coach') return 'edit';
  if (role === 'assistant_coach') return 'view';
  return 'none';
};

const authenticateAndScope = (req: any, campusDb: CampusDatabase): { error?: { status: number; message: string }; scope?: AuthScope } => {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verified = verifyCampusToken(bearer);
  if (!verified) {
    return { error: { status: 401, message: '未登录或会话已过期，请重新登录校园足球系统。' } };
  }

  const clubDb = readClubDB();
  const users: User[] = Array.isArray(clubDb?.users) ? clubDb.users : [];
  const liveUser = users.find((u) => u.id === verified.uid);
  if (!liveUser) {
    return { error: { status: 401, message: '账号状态无效或已被移除。' } };
  }

  if (liveUser.role === 'parent') {
    return { error: { status: 403, message: '家长账号无权访问校园足球共建及未成年球员档案。' } };
  }

  const campusPerm = getPermissionsForRole(clubDb, liveUser.role);
  if (campusPerm === 'none') {
    return { error: { status: 403, message: '当前角色未开启校园足球共建模块权限。' } };
  }

  const isDirector = liveUser.role === 'director';
  const canEditCampus = campusPerm === 'edit';
  const canViewCosts = isDirector;
  const canManageAllSchools = isDirector;
  const canExportPlayers = isDirector || (liveUser.role === 'coach' && canEditCampus);

  const authorizedSchoolIds = new Set<string>();
  const authorizedTeamIds = new Set<string>();

  if (isDirector) {
    campusDb.schools.forEach((s) => authorizedSchoolIds.add(s.id));
    campusDb.teams.forEach((t) => authorizedTeamIds.add(t.id));
  } else {
    // 教练及助教仅能访问本人负责的学校与校队
    const leadSchoolIds = new Set<string>();
    campusDb.schools.forEach((s) => {
      if (s.clubLeadId === liveUser.id || (Array.isArray(s.coachIds) && s.coachIds.includes(liveUser.id))) {
        authorizedSchoolIds.add(s.id);
        leadSchoolIds.add(s.id);
      }
    });
    campusDb.teams.forEach((t) => {
      const coachesTeam =
        t.coachId === liveUser.id ||
        (Array.isArray(t.assistantCoachIds) && t.assistantCoachIds.includes(liveUser.id)) ||
        leadSchoolIds.has(t.schoolId);
      if (coachesTeam) {
        authorizedTeamIds.add(t.id);
        authorizedSchoolIds.add(t.schoolId);
      }
    });
  }

  return {
    scope: {
      user: liveUser,
      isDirector,
      canEditCampus,
      canViewCosts,
      canManageAllSchools,
      canExportPlayers,
      authorizedSchoolIds,
      authorizedTeamIds,
    },
  };
};

const isSchoolAuthorized = (scope: AuthScope, schoolId?: string): boolean => {
  if (scope.isDirector) return true;
  if (!schoolId) return false;
  return scope.authorizedSchoolIds.has(schoolId);
};

const isTeamAuthorized = (scope: AuthScope, campusDb: CampusDatabase, teamId?: string): boolean => {
  if (scope.isDirector) return true;
  if (!teamId) return false;
  if (scope.authorizedTeamIds.has(teamId)) return true;
  const team = campusDb.teams.find((t) => t.id === teamId);
  return team ? scope.authorizedSchoolIds.has(team.schoolId) && team.coachId === scope.user.id : false;
};

const appendAuditLog = (
  db: CampusDatabase,
  scope: AuthScope,
  action: CampusAuditLog['action'],
  entityType: string,
  targetId: string,
  summary: string
) => {
  const entry: CampusAuditLog = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    userId: scope.user.id,
    userName: scope.user.name,
    role: scope.user.role,
    action,
    entityType,
    targetId,
    summary,
  };
  db.auditLogs = [entry, ...(db.auditLogs || [])].slice(0, 300);
};

const computeClubConflicts = (campusDb: CampusDatabase, scope: AuthScope): CampusClubConflict[] => {
  const clubDb = readClubDB();
  const clubTrainings: any[] = Array.isArray(clubDb?.trainings) ? clubDb.trainings : [];
  const clubTeams: any[] = Array.isArray(clubDb?.teams) ? clubDb.teams : [];
  const teamNameMap = new Map(clubTeams.map((t: any) => [t.id, t.name]));

  const conflicts: CampusClubConflict[] = [];
  const visibleTrainings = campusDb.trainings.filter(
    (s) => s.status !== 'Cancelled' && isSchoolAuthorized(scope, s.schoolId)
  );

  visibleTrainings.forEach((cs) => {
    const involvedCoachIds = new Set<string>([cs.coachId, ...(cs.assistantCoachIds || [])].filter(Boolean));
    clubTrainings.forEach((ct: any) => {
      if (!ct || ct.date !== cs.date) return;
      const clubCoachIds = new Set<string>([ct.coachId, ...(ct.assistantCheckInIds || [])].filter(Boolean));
      involvedCoachIds.forEach((cid) => {
        if (clubCoachIds.has(cid)) {
          conflicts.push({
            id: `conf-${cs.id}-${ct.id}-${cid}`,
            coachId: cid,
            coachName: cs.coachName || '教练员',
            date: cs.date,
            campusSessionId: cs.id,
            campusTitle: cs.title || cs.theme,
            campusTime: `${cs.startTime || ''}-${cs.endTime || ''}`,
            clubSessionId: ct.id,
            clubTitle: ct.title || ct.focus || '俱乐部常规训练',
            clubTeamName: teamNameMap.get(ct.teamId) || '俱乐部梯队',
            severity: 'same_day',
          });
        }
      });
    });
  });

  return conflicts;
};

const sanitizeResourceForScope = (r: CampusResourceLog, canViewCosts: boolean): CampusResourceLog => {
  if (canViewCosts) return r;
  const clone = { ...r };
  delete clone.coachCost;
  delete clone.transportCost;
  delete clone.otherCost;
  delete clone.schoolRevenue;
  return clone;
};

const sanitizeCharityForScope = (c: CampusCharityActivity, canViewCosts: boolean): CampusCharityActivity => {
  if (canViewCosts) return c;
  const clone = { ...c };
  delete clone.expenseAmount;
  return clone;
};

const computeRealStatsSnapshot = (
  db: CampusDatabase,
  schoolId: string,
  startDate: string,
  endDate: string
): CampusEvaluationStatsSnapshot => {
  const schoolTeams = db.teams.filter((t) => t.schoolId === schoolId && t.status !== 'archived');
  const schoolPlayers = db.players.filter((p) => p.schoolId === schoolId && !p.isArchived);
  const inRange = (d?: string) => Boolean(d && (!startDate || d >= startDate) && (!endDate || d <= endDate));

  const trainings = db.trainings.filter((t) => t.schoolId === schoolId && inRange(t.date));
  const completedTrainings = trainings.filter((t) => t.status === 'Completed');

  let totalPresent = 0;
  let totalAttendanceEntries = 0;
  completedTrainings.forEach((t) => {
    (t.attendance || []).forEach((a) => {
      totalAttendanceEntries += 1;
      if (a.status === 'Present') totalPresent += 1;
    });
  });
  const avgAttendanceRate =
    totalAttendanceEntries > 0 ? Math.round((totalPresent / totalAttendanceEntries) * 100) : 0;

  const matches = db.matches.filter((m) => m.schoolId === schoolId && inRange(m.date));
  const completedMatches = matches.filter((m) => m.status === 'Completed').length;
  const charityCount = db.charityActivities.filter((c) => c.schoolId === schoolId && inRange(c.date)).length;
  const totalServiceHours = db.resources
    .filter((r) => r.schoolId === schoolId && inRange(r.date))
    .reduce((sum, r) => sum + (Number(r.serviceHours) || 0), 0);

  return {
    teamCount: schoolTeams.length,
    playerCount: schoolPlayers.length,
    trainingCount: trainings.length,
    completedTrainings: completedTrainings.length,
    avgAttendanceRate,
    matchCount: matches.length,
    completedMatches,
    charityCount,
    totalServiceHours: Math.round(totalServiceHours * 10) / 10,
  };
};

const buildBootstrapPayload = (db: CampusDatabase, scope: AuthScope): CampusBootstrapResponse => {
  const clubDb = readClubDB();
  const clubUsers: User[] = Array.isArray(clubDb?.users) ? clubDb.users : [];
  const clubTeams: any[] = Array.isArray(clubDb?.teams) ? clubDb.teams : [];
  const clubTeamNameMap = new Map(clubTeams.map((t: any) => [t.id, t.name]));
  const clubPlayers: any[] = Array.isArray(clubDb?.players) ? clubDb.players : [];

  const schools = scope.isDirector
    ? db.schools
    : db.schools.filter((s) => scope.authorizedSchoolIds.has(s.id));

  const teams = scope.isDirector
    ? db.teams
    : db.teams.filter((t) => scope.authorizedTeamIds.has(t.id) || scope.authorizedSchoolIds.has(t.schoolId));

  const players = scope.isDirector
    ? db.players
    : db.players.filter((p) => {
        if (!scope.authorizedSchoolIds.has(p.schoolId)) return false;
        if (!p.teamId) return true;
        return scope.authorizedTeamIds.has(p.teamId) || schools.some((s) => s.id === p.schoolId && (s.clubLeadId === scope.user.id || (s.coachIds || []).includes(scope.user.id)));
      });

  const trainings = scope.isDirector
    ? db.trainings
    : db.trainings.filter((t) => scope.authorizedSchoolIds.has(t.schoolId));

  const matches = scope.isDirector
    ? db.matches
    : db.matches.filter((m) => scope.authorizedSchoolIds.has(m.schoolId));

  const resources = (
    scope.isDirector
      ? db.resources
      : db.resources.filter((r) => scope.authorizedSchoolIds.has(r.schoolId) || r.coachId === scope.user.id)
  ).map((r) => sanitizeResourceForScope(r, scope.canViewCosts));

  const evaluations = (
    scope.isDirector
      ? db.evaluations
      : db.evaluations.filter((e) => scope.authorizedSchoolIds.has(e.schoolId))
  ).map((e) =>
    scope.canViewCosts
      ? e
      : { ...e, coachResourceInput: e.coachResourceInput ? '[服务课时统计已展示，财务成本仅授权管理员可见]' : '' }
  );

  const charityActivities = (
    scope.isDirector
      ? db.charityActivities
      : db.charityActivities.filter(
          (c) =>
            (c.schoolId && scope.authorizedSchoolIds.has(c.schoolId)) ||
            (Array.isArray(c.coachIds) && c.coachIds.includes(scope.user.id))
        )
  ).map((c) => sanitizeCharityForScope(c, scope.canViewCosts));

  const coaches = clubUsers
    .filter((u) => u.role === 'director' || u.role === 'coach' || u.role === 'assistant_coach')
    .map((u) => ({ id: u.id, name: u.name, role: u.role }));

  // 仅向有编辑权限的教练/总监提供用于“人工确认关联”的最小化俱乐部学员索引，绝不合并或暴露缴费/隐私明细
  const clubPlayersForLinking = scope.canEditCampus
    ? clubPlayers.map((p: any) => ({
        id: p.id,
        name: p.name,
        teamId: p.teamId,
        teamName: clubTeamNameMap.get(p.teamId) || '俱乐部梯队',
        birthDate: p.birthDate || '',
      }))
    : [];

  const auditLogs = scope.isDirector
    ? (db.auditLogs || []).slice(0, 100)
    : (db.auditLogs || []).filter((l) => l.userId === scope.user.id).slice(0, 50);

  return {
    schools,
    teams,
    players,
    trainings,
    matches,
    resources,
    evaluations,
    charityActivities,
    auditLogs,
    conflicts: computeClubConflicts(db, scope),
    coaches,
    clubPlayersForLinking,
    canViewCosts: scope.canViewCosts,
    canEditCampus: scope.canEditCampus,
    canManageAllSchools: scope.canManageAllSchools,
    canExportPlayers: scope.canExportPlayers,
    syncStatus: {
      ...lastSyncStatus,
      updatedAt: db.updatedAt,
    },
  };
};

const validateString = (v: any, maxLen = 500): string => {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
};

const sanitizeAvatar = (v: any): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/')) {
    return trimmed.slice(0, 600000);
  }
  if (/^(https?:\/\/|\/)/i.test(trimmed)) {
    return trimmed.slice(0, 1000);
  }
  return undefined;
};

const normalizeChineseIdCard = (raw?: string): string => {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').toUpperCase().slice(0, 18);
};

const isValidCalendarDate = (year: number, month: number, day: number): boolean => {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
};

const parseChineseIdCard = (raw?: string): { normalized: string; birthDate: string; gender?: '男' | '女' } => {
  const normalized = normalizeChineseIdCard(raw);
  if (!normalized) return { normalized: '', birthDate: '' };
  if (/^\d{17}[\dX]$/.test(normalized)) {
    const year = parseInt(normalized.slice(6, 10), 10);
    const month = parseInt(normalized.slice(10, 12), 10);
    const day = parseInt(normalized.slice(12, 14), 10);
    if (!isValidCalendarDate(year, month, day)) return { normalized, birthDate: '' };
    const birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const genderDigit = parseInt(normalized.charAt(16), 10);
    return { normalized, birthDate, gender: genderDigit % 2 === 1 ? '男' : '女' };
  }
  if (/^\d{15}$/.test(normalized)) {
    const year = 1900 + parseInt(normalized.slice(6, 8), 10);
    const month = parseInt(normalized.slice(8, 10), 10);
    const day = parseInt(normalized.slice(10, 12), 10);
    if (!isValidCalendarDate(year, month, day)) return { normalized, birthDate: '' };
    const birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const genderDigit = parseInt(normalized.charAt(14), 10);
    return { normalized, birthDate, gender: genderDigit % 2 === 1 ? '男' : '女' };
  }
  return { normalized, birthDate: '' };
};

export default async function campusHandler(req: any, res: any) {
  try {
    if (typeof req.body === 'string') {
      try {
        req.body = req.body.trim() ? JSON.parse(req.body) : {};
      } catch {
        req.body = {};
      }
    }
    const urlPath = (req.path || req.url || '').split('?')[0];
    const subRoute = urlPath.replace(/^\/api\/campus\/?/, '').replace(/^\/+/, '');
    const actionQuery = req.query?.resource ? String(req.query.resource) : subRoute;

    // 1. Auth endpoint: issues signed Bearer token verified against club users DB
    if (actionQuery === 'auth' && req.method === 'POST') {
      const username = validateString(req.body?.username, 80);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!username || !password) {
        return res.status(400).json({ error: '请输入用户名和密码' });
      }
      await ensureClubDBFresh();
      const clubDb = readClubDB();
      const users: User[] = Array.isArray(clubDb?.users) ? clubDb.users : [];
      const found = users.find((u) => u.username === username && u.password === password);
      if (!found) {
        return res.status(401).json({ error: '用户名或密码错误' });
      }
      const token = signCampusToken(found);
      const safeUser: User = { ...found };
      delete safeUser.password;
      return res.status(200).json({ user: safeUser, token });
    }

    await ensureClubDBFresh();
    const db = await readCampusDB();
    const { error, scope } = authenticateAndScope(req, db);
    if (error || !scope) {
      return res.status(error?.status || 401).json({ error: error?.message || 'Unauthorized' });
    }

    // 2. Bootstrap endpoint (returns strictly RBAC-scoped payload)
    if ((actionQuery === '' || actionQuery === 'bootstrap') && req.method === 'GET') {
      applySyncHeaders(res, { ...lastSyncStatus, updatedAt: db.updatedAt });
      return res.status(200).json(buildBootstrapPayload(db, scope));
    }

    // 2b. Cloud sync / backup / restore endpoints for Campus Football
    if (actionQuery === 'sync-cloud' && req.method === 'POST') {
      const direction = req.body?.direction === 'pull' ? 'pull' : 'push';
      const token = getBlobToken();
      if (!token) {
        const msg = '未配置云端存储 Token (BLOB_READ_WRITE_TOKEN)，当前仅本地保存';
        lastSyncStatus = {
          cloudConfigured: false,
          cloudSynced: false,
          lastCloudSyncAt: null,
          cloudError: msg,
          updatedAt: db.updatedAt,
        };
        applySyncHeaders(res, lastSyncStatus);
        return res.status(200).json({
          success: false,
          cloudSynced: false,
          cloudError: msg,
          syncStatus: lastSyncStatus,
        });
      }

      if (direction === 'pull') {
        const cloudDb = await fetchCloudCampusDB(token);
        if (!cloudDb) {
          return res.status(404).json({ error: '云端暂未发现校园足球数据库文件' });
        }
        rememberCampusDB(cloudDb);
        writeCampusDBLocal(cloudDb);
        lastSyncStatus = {
          cloudConfigured: true,
          cloudSynced: true,
          lastCloudSyncAt: new Date().toISOString(),
          cloudError: null,
          updatedAt: cloudDb.updatedAt,
        };
        applySyncHeaders(res, lastSyncStatus);
        return res.status(200).json({
          success: true,
          cloudSynced: true,
          updatedAt: cloudDb.updatedAt,
          syncStatus: lastSyncStatus,
          recordCount: countCampusRecords(cloudDb),
        });
      }

      if (!scope.canEditCampus) {
        return res.status(403).json({ error: '当前账号仅有只读权限，无法执行上传云端保存操作' });
      }
      const localDb = readLocalCampusDB() || db;
      const writeRes = await writeCampusDB(localDb);
      applySyncHeaders(res, writeRes);
      return res.status(200).json({
        success: writeRes.cloudSynced,
        cloudSynced: writeRes.cloudSynced,
        cloudError: writeRes.cloudError,
        updatedAt: writeRes.updatedAt,
        syncStatus: lastSyncStatus,
        recordCount: countCampusRecords(localDb),
      });
    }

    if (actionQuery === 'cloud-backups' && req.method === 'GET') {
      const token = getBlobToken();
      if (!token) {
        return res.status(200).json({ success: false, blobs: [], message: '未配置云端存储 Token' });
      }
      const { blobs } = await withTimeout(list({ prefix: 'campus_football_db', token }), 7000, 'Campus backups list');
      const sorted = [...blobs].sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
      return res.status(200).json({ success: true, blobs: sorted });
    }

    if (actionQuery === 'cloud-backup' && req.method === 'POST') {
      if (!scope.canEditCampus) {
        return res.status(403).json({ error: '无权创建云端备份快照' });
      }
      const token = getBlobToken();
      if (!token) {
        return res.status(400).json({ error: '未配置云端存储 Token，无法创建云端快照' });
      }
      const sourceDb = readLocalCampusDB() || db;
      const suffix = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPathname = `campus_football_db-backup-${suffix}.json`;
      const result = await withTimeout(
        put(backupPathname, JSON.stringify({ ...sourceDb, updatedAt: new Date().toISOString() }), {
          access: 'public',
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
          token,
        }),
        20000,
        'Campus backup snapshot'
      );
      return res.status(200).json({
        success: true,
        pathname: backupPathname,
        url: result.url,
        message: `校园足球云端快照备份成功：${backupPathname}`,
      });
    }

    if (actionQuery === 'cloud-restore' && req.method === 'POST') {
      if (!scope.isDirector) {
        return res.status(403).json({ error: '仅青训总监/管理员可执行云端快照覆盖恢复' });
      }
      const backupUrl = validateString(req.body?.url, 1000);
      if (!backupUrl) {
        return res.status(400).json({ error: '缺少快照地址' });
      }
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 10000);
      const snapRes = await fetch(cacheBustUrl(backupUrl), { cache: 'no-store', signal: controller.signal });
      clearTimeout(tid);
      if (!snapRes.ok) {
        return res.status(502).json({ error: `下载快照失败 (HTTP ${snapRes.status})` });
      }
      const parsed = await snapRes.json();
      const restored: CampusDatabase = { ...emptyCampusDB(), ...parsed };
      appendAuditLog(restored, scope, 'UPDATE', 'CampusDatabase', 'restore', '从云端历史快照恢复校园足球数据');
      const writeRes = await writeCampusDB(restored);
      applySyncHeaders(res, writeRes);
      return res.status(200).json({
        success: writeRes.localOk,
        cloudSynced: writeRes.cloudSynced,
        cloudError: writeRes.cloudError,
        updatedAt: writeRes.updatedAt,
        syncStatus: lastSyncStatus,
      });
    }

    // 3. Stats snapshot helper for Evaluation Reports (never fabricated)
    if (actionQuery === 'evaluations/snapshot' && req.method === 'GET') {
      const schoolId = validateString(req.query?.schoolId, 100);
      const startDate = validateString(req.query?.startDate, 20);
      const endDate = validateString(req.query?.endDate, 20);
      if (!schoolId || !isSchoolAuthorized(scope, schoolId)) {
        return res.status(403).json({ error: '无权查看该学校的统计数据' });
      }
      return res.status(200).json(computeRealStatsSnapshot(db, schoolId, startDate, endDate));
    }

    // Require edit permission for all mutations below (except authorized player export)
    if (actionQuery === 'players/export' && req.method === 'POST') {
      if (!scope.canExportPlayers) {
        return res.status(403).json({ error: '当前账号无权批量导出未成年校园球员档案' });
      }
      const schoolIdFilter = validateString(req.body?.schoolId, 100);
      const teamIdFilter = validateString(req.body?.teamId, 100);
      if (schoolIdFilter && schoolIdFilter !== 'all' && !isSchoolAuthorized(scope, schoolIdFilter)) {
        return res.status(403).json({ error: '无权跨校导出其他合作学校的球员数据' });
      }
      if (teamIdFilter && teamIdFilter !== 'all' && !isTeamAuthorized(scope, db, teamIdFilter)) {
        return res.status(403).json({ error: '无权导出非本人负责校队的球员数据' });
      }
      const scopedPlayers = db.players.filter((p) => {
        if (!isSchoolAuthorized(scope, p.schoolId)) return false;
        if (schoolIdFilter && schoolIdFilter !== 'all' && p.schoolId !== schoolIdFilter) return false;
        if (teamIdFilter && teamIdFilter !== 'all' && p.teamId !== teamIdFilter) return false;
        return true;
      });
      appendAuditLog(
        db,
        scope,
        'EXPORT',
        'CampusPlayer',
        schoolIdFilter || 'scoped',
        `导出校园球员名单共 ${scopedPlayers.length} 人`
      );
      return commitAndRespond(res, db, 200, { players: scopedPlayers, count: scopedPlayers.length });
    }

    if (!scope.canEditCampus) {
      return res.status(403).json({ error: '当前账号仅有只读查看权限，无法执行修改操作' });
    }

    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];

    // ========================
    // SCHOOLS
    // ========================
    if (actionQuery === 'schools' || actionQuery.startsWith('schools/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        if (!scope.isDirector) {
          return res.status(403).json({ error: '仅青训总监/管理员可新建合作学校档案' });
        }
        const b = req.body || {};
        const name = validateString(b.name, 120);
        if (!name) return res.status(400).json({ error: '学校名称不能为空' });
        const newSchool: CampusSchool = {
          id: `cs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          schoolType: b.schoolType || '小学',
          address: validateString(b.address, 250),
          schoolPrincipal: validateString(b.schoolPrincipal, 80),
          contactName: validateString(b.contactName, 80),
          contactPhone: validateString(b.contactPhone, 40),
          cooperationStartDate: validateString(b.cooperationStartDate, 20) || todayStr,
          cooperationCycle: validateString(b.cooperationCycle, 60) || '1学年',
          clubLeadId: validateString(b.clubLeadId, 80) || scope.user.id,
          clubLeadName: validateString(b.clubLeadName, 80) || scope.user.name,
          coachIds: Array.isArray(b.coachIds) ? b.coachIds : [],
          cooperationType: b.cooperationType || '深度共建合作',
          cooperationContent: validateString(b.cooperationContent, 2000),
          stageGoals: validateString(b.stageGoals, 2000),
          responsibilitiesAndScope: validateString(b.responsibilitiesAndScope, 2000),
          agreements: Array.isArray(b.agreements) ? b.agreements : [],
          communicationLogs: Array.isArray(b.communicationLogs) ? b.communicationLogs : [],
          status: b.status || '正常开展',
          isArchived: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.schools.unshift(newSchool);
        appendAuditLog(db, scope, 'CREATE', 'CampusSchool', newSchool.id, `新增合作学校「${newSchool.name}」`);
        return commitAndRespond(res, db, 201, newSchool);
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.schools.findIndex((s) => s.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '学校不存在' });
        if (!isSchoolAuthorized(scope, idParam)) {
          return res.status(403).json({ error: '无权编辑该合作学校' });
        }
        const existing = db.schools[idx];
        const b = req.body || {};
        // Coaches may only add communicationLogs; directors can edit full school contracts/status/archive
        if (!scope.isDirector) {
          db.schools[idx] = {
            ...existing,
            communicationLogs: Array.isArray(b.communicationLogs) ? b.communicationLogs : existing.communicationLogs,
            updatedAt: nowIso,
          };
          appendAuditLog(db, scope, 'UPDATE', 'CampusSchool', idParam, `更新学校「${existing.name}」沟通记录`);
        } else {
          db.schools[idx] = {
            ...existing,
            ...b,
            id: existing.id,
            name: validateString(b.name, 120) || existing.name,
            updatedAt: nowIso,
          };
          appendAuditLog(
            db,
            scope,
            b.isArchived && !existing.isArchived ? 'ARCHIVE' : 'UPDATE',
            'CampusSchool',
            idParam,
            `${b.isArchived && !existing.isArchived ? '归档' : '更新'}合作学校「${db.schools[idx].name}」`
          );
        }
        return commitAndRespond(res, db, 200, db.schools[idx]);
      }

      if (req.method === 'DELETE' && idParam) {
        if (!scope.isDirector) {
          return res.status(403).json({ error: '仅青训总监/管理员可删除合作学校档案' });
        }
        const existing = db.schools.find((s) => s.id === idParam);
        if (!existing) return res.status(404).json({ error: '学校不存在' });
        db.schools = db.schools.filter((s) => s.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusSchool', idParam, `删除合作学校「${existing.name}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // TEAMS
    // ========================
    if (actionQuery === 'teams' || actionQuery.startsWith('teams/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        const schoolId = validateString(b.schoolId, 100);
        if (!isSchoolAuthorized(scope, schoolId)) {
          return res.status(403).json({ error: '无权为该学校创建校队' });
        }
        const name = validateString(b.name, 120);
        if (!name) return res.status(400).json({ error: '校队名称不能为空' });
        const newTeam: CampusTeam = {
          id: `ct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          schoolId,
          name,
          category: b.category || '男校队',
          ageGroup: validateString(b.ageGroup, 40) || 'U10',
          gender: b.gender || '男',
          coachId: validateString(b.coachId, 80) || scope.user.id,
          coachName: validateString(b.coachName, 80) || scope.user.name,
          assistantCoachIds: Array.isArray(b.assistantCoachIds) ? b.assistantCoachIds : [],
          teamGoals: validateString(b.teamGoals, 1500),
          tacticalModel: validateString(b.tacticalModel, 1500),
          weeklySchedule: Array.isArray(b.weeklySchedule) ? b.weeklySchedule : [],
          stageTrainingFocus: validateString(b.stageTrainingFocus, 1500),
          rosterHistory: [],
          status: 'active',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.teams.unshift(newTeam);
        appendAuditLog(db, scope, 'CREATE', 'CampusTeam', newTeam.id, `创建校队「${newTeam.name}」`);
        return commitAndRespond(res, db, 201, newTeam);
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.teams.findIndex((t) => t.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '校队不存在' });
        const existing = db.teams[idx];
        if (!isSchoolAuthorized(scope, existing.schoolId) || (!scope.isDirector && !isTeamAuthorized(scope, db, idParam))) {
          return res.status(403).json({ error: '无权修改该校队信息' });
        }
        const b = req.body || {};
        db.teams[idx] = {
          ...existing,
          ...b,
          id: existing.id,
          schoolId: existing.schoolId,
          updatedAt: nowIso,
        };
        appendAuditLog(db, scope, 'UPDATE', 'CampusTeam', idParam, `更新校队「${db.teams[idx].name}」`);
        return commitAndRespond(res, db, 200, db.teams[idx]);
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.teams.find((t) => t.id === idParam);
        if (!existing) return res.status(404).json({ error: '校队不存在' });
        if (!scope.isDirector && !isTeamAuthorized(scope, db, idParam)) {
          return res.status(403).json({ error: '无权删除该校队' });
        }
        db.teams = db.teams.filter((t) => t.id !== idParam);
        db.players = db.players.map((p) => (p.teamId === idParam ? { ...p, teamId: undefined, updatedAt: nowIso } : p));
        appendAuditLog(db, scope, 'DELETE', 'CampusTeam', idParam, `删除校队「${existing.name}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // PLAYERS (+ Batch Import & Batch Transfer)
    // ========================
    if (actionQuery === 'players/batch-import' && req.method === 'POST') {
      const { schoolId, teamId, rows, duplicatePolicy } = req.body || {};
      if (!isSchoolAuthorized(scope, schoolId)) {
        return res.status(403).json({ error: '无权向该合作学校导入球员名单' });
      }
      if (teamId && !isTeamAuthorized(scope, db, teamId)) {
        return res.status(403).json({ error: '无权向非本人负责的校队导入名单' });
      }
      if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) {
        return res.status(400).json({ error: '导入名单为空或单次超过500条限制' });
      }

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const targetTeam = db.teams.find((t) => t.id === teamId);

      rows.forEach((raw: any) => {
        const name = validateString(raw.name, 60);
        if (!name) {
          skippedCount++;
          return;
        }
        const rawIdCard = normalizeChineseIdCard(validateString(raw.idCard, 25));
        const studentId = validateString(raw.studentId, 40).replace(/\s+/g, '').toUpperCase();
        const parsedId = parseChineseIdCard(rawIdCard);
        const birthDate = validateString(raw.birthDate, 20) || parsedId.birthDate;
        const resolvedGender: '男' | '女' =
          raw.gender === '女' || raw.gender === '男' ? raw.gender : parsedId.gender || '男';
        const grade = validateString(raw.grade, 30);
        const className = validateString(raw.className, 30);

        const dupIdx = db.players.findIndex(
          (p) =>
            p.schoolId === schoolId &&
            ((rawIdCard && p.idCard === rawIdCard) ||
              (studentId && p.studentId === studentId) ||
              (p.name === name &&
                ((birthDate && p.birthDate === birthDate) || (!birthDate && grade && p.grade === grade && p.className === className))))
        );

        if (dupIdx >= 0) {
          if (duplicatePolicy === 'overwrite') {
            db.players[dupIdx] = {
              ...db.players[dupIdx],
              idCard: rawIdCard || db.players[dupIdx].idCard,
              studentId: studentId || db.players[dupIdx].studentId,
              gender: raw.gender === '女' || raw.gender === '男' ? raw.gender : parsedId.gender || db.players[dupIdx].gender,
              birthDate: birthDate || db.players[dupIdx].birthDate,
              grade: grade || db.players[dupIdx].grade,
              className: className || db.players[dupIdx].className,
              position: validateString(raw.position, 40) || db.players[dupIdx].position,
              secondaryPosition: validateString(raw.secondaryPosition, 40) || db.players[dupIdx].secondaryPosition || '位置待定',
              preferredFoot: raw.preferredFoot === '左脚' || raw.preferredFoot === '双脚' ? raw.preferredFoot : db.players[dupIdx].preferredFoot,
              jerseyNumber: raw.jerseyNumber ?? db.players[dupIdx].jerseyNumber,
              teamId: teamId || db.players[dupIdx].teamId,
              updatedAt: nowIso,
            };
            updatedCount++;
          } else {
            skippedCount++;
          }
          return;
        }

        const newPlayer: CampusPlayer = {
          id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          schoolId,
          teamId: teamId || undefined,
          name,
          idCard: rawIdCard || undefined,
          studentId: studentId || undefined,
          gender: resolvedGender,
          birthDate,
          grade,
          className,
          position: validateString(raw.position, 40) || '位置待定',
          secondaryPosition: validateString(raw.secondaryPosition, 40) || '位置待定',
          preferredFoot: raw.preferredFoot === '左脚' || raw.preferredFoot === '双脚' ? raw.preferredFoot : '右脚',
          jerseyNumber: raw.jerseyNumber !== undefined && raw.jerseyNumber !== '' ? raw.jerseyNumber : '',
          joinDate: validateString(raw.joinDate, 20) || todayStr,
          status: '在训',
          isClubMember: false,
          physicalAbility: '',
          technicalAbility: '',
          tacticalUnderstanding: '',
          matchAbility: '',
          mentalAttitude: '',
          characteristics: validateString(raw.characteristics, 300),
          stageGoal: validateString(raw.stageGoal, 300),
          coachEvaluations: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.players.unshift(newPlayer);
        createdCount++;

        if (targetTeam) {
          targetTeam.rosterHistory = [
            {
              id: `rh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              date: todayStr,
              playerId: newPlayer.id,
              playerName: newPlayer.name,
              action: 'selected',
              toTeamId: targetTeam.id,
              toTeamName: targetTeam.name,
              reason: 'Excel批量导入选拔入队',
              operator: scope.user.name,
            },
            ...(targetTeam.rosterHistory || []),
          ];
        }
      });

      appendAuditLog(
        db,
        scope,
        'IMPORT',
        'CampusPlayer',
        schoolId,
        `批量导入校园球员：新增 ${createdCount}，更新 ${updatedCount}，跳过重复 ${skippedCount}`
      );
      return commitAndRespond(res, db, 200, { createdCount, updatedCount, skippedCount });
    }

    if (actionQuery === 'players/batch-transfer' && req.method === 'POST') {
      const { playerIds, targetTeamId, reason } = req.body || {};
      if (!Array.isArray(playerIds) || playerIds.length === 0) {
        return res.status(400).json({ error: '请选择需要调配的校园球员' });
      }
      const targetTeam = targetTeamId ? db.teams.find((t) => t.id === targetTeamId) : undefined;
      if (targetTeamId && (!targetTeam || !isSchoolAuthorized(scope, targetTeam.schoolId))) {
        return res.status(403).json({ error: '无权调配至目标校队' });
      }

      let movedCount = 0;
      db.players = db.players.map((p) => {
        if (!playerIds.includes(p.id)) return p;
        if (!isSchoolAuthorized(scope, p.schoolId)) return p;
        if (targetTeam && targetTeam.schoolId !== p.schoolId) return p; // 同校调配保障

        const oldTeam = p.teamId ? db.teams.find((t) => t.id === p.teamId) : undefined;
        if (oldTeam && oldTeam.id !== targetTeamId) {
          const outRec: CampusRosterHistoryRecord = {
            id: `rh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: todayStr,
            playerId: p.id,
            playerName: p.name,
            action: targetTeam ? 'transferred_out' : 'removed',
            fromTeamId: oldTeam.id,
            fromTeamName: oldTeam.name,
            toTeamId: targetTeam?.id,
            toTeamName: targetTeam?.name,
            reason: validateString(reason, 200) || '校队名单调配',
            operator: scope.user.name,
          };
          oldTeam.rosterHistory = [outRec, ...(oldTeam.rosterHistory || [])];
        }
        if (targetTeam && oldTeam?.id !== targetTeam.id) {
          const inRec: CampusRosterHistoryRecord = {
            id: `rh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: todayStr,
            playerId: p.id,
            playerName: p.name,
            action: oldTeam ? 'transferred_in' : 'selected',
            fromTeamId: oldTeam?.id,
            fromTeamName: oldTeam?.name,
            toTeamId: targetTeam.id,
            toTeamName: targetTeam.name,
            reason: validateString(reason, 200) || '校队名单调配',
            operator: scope.user.name,
          };
          targetTeam.rosterHistory = [inRec, ...(targetTeam.rosterHistory || [])];
        }
        movedCount++;
        return { ...p, teamId: targetTeamId || undefined, updatedAt: nowIso };
      });

      appendAuditLog(
        db,
        scope,
        'UPDATE',
        'CampusPlayer',
        targetTeamId || 'unassigned',
        `批量调配 ${movedCount} 名校园球员至 ${targetTeam?.name || '未分队待选池'}`
      );
      return commitAndRespond(res, db, 200, { movedCount });
    }

    if (actionQuery === 'players' || actionQuery.startsWith('players/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        const schoolId = validateString(b.schoolId, 100);
        if (!isSchoolAuthorized(scope, schoolId)) {
          return res.status(403).json({ error: '无权为该学校创建校园球员档案' });
        }
        if (b.teamId && !isTeamAuthorized(scope, db, b.teamId)) {
          return res.status(403).json({ error: '无权将球员加入非本人负责的校队' });
        }
        const name = validateString(b.name, 60);
        if (!name) return res.status(400).json({ error: '球员姓名不能为空' });
        const normalizedIdCard = normalizeChineseIdCard(validateString(b.idCard, 25));
        const normalizedStudentId = validateString(b.studentId, 40).replace(/\s+/g, '').toUpperCase();
        const parsedId = parseChineseIdCard(normalizedIdCard);
        const resolvedBirthDate = validateString(b.birthDate, 20) || parsedId.birthDate;
        const resolvedGender: '男' | '女' =
          b.gender === '女' || b.gender === '男' ? b.gender : parsedId.gender || '男';
        const newPlayer: CampusPlayer = {
          id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          schoolId,
          teamId: b.teamId || undefined,
          name,
          avatar: sanitizeAvatar(b.avatar),
          idCard: normalizedIdCard || undefined,
          studentId: normalizedStudentId || undefined,
          gender: resolvedGender,
          birthDate: resolvedBirthDate,
          grade: validateString(b.grade, 30),
          className: validateString(b.className, 30),
          position: validateString(b.position, 40) || '位置待定',
          secondaryPosition: validateString(b.secondaryPosition, 40) || '位置待定',
          preferredFoot: b.preferredFoot || '右脚',
          jerseyNumber: b.jerseyNumber ?? '',
          joinDate: validateString(b.joinDate, 20) || todayStr,
          status: b.status || '在训',
          isClubMember: Boolean(b.isClubMember),
          linkedClubPlayerId: b.isClubMember ? validateString(b.linkedClubPlayerId, 100) : undefined,
          linkedClubPlayerName: b.isClubMember ? validateString(b.linkedClubPlayerName, 60) : undefined,
          linkConfirmedBy: b.isClubMember && b.linkedClubPlayerId ? scope.user.name : undefined,
          linkConfirmedAt: b.isClubMember && b.linkedClubPlayerId ? nowIso : undefined,
          physicalAbility: validateString(b.physicalAbility, 1000),
          physicalScore: Number(b.physicalScore) || undefined,
          technicalAbility: validateString(b.technicalAbility, 1000),
          technicalScore: Number(b.technicalScore) || undefined,
          tacticalUnderstanding: validateString(b.tacticalUnderstanding, 1000),
          tacticalScore: Number(b.tacticalScore) || undefined,
          matchAbility: validateString(b.matchAbility, 1000),
          matchScore: Number(b.matchScore) || undefined,
          mentalAttitude: validateString(b.mentalAttitude, 1000),
          mentalScore: Number(b.mentalScore) || undefined,
          characteristics: validateString(b.characteristics, 1000),
          stageGoal: validateString(b.stageGoal, 1000),
          coachEvaluations: Array.isArray(b.coachEvaluations) ? b.coachEvaluations : [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.players.unshift(newPlayer);
        if (newPlayer.teamId) {
          const team = db.teams.find((t) => t.id === newPlayer.teamId);
          if (team) {
            team.rosterHistory = [
              {
                id: `rh-${Date.now()}`,
                date: todayStr,
                playerId: newPlayer.id,
                playerName: newPlayer.name,
                action: 'selected',
                toTeamId: team.id,
                toTeamName: team.name,
                reason: '新建校园球员并选拔入队',
                operator: scope.user.name,
              },
              ...(team.rosterHistory || []),
            ];
          }
        }
        appendAuditLog(db, scope, 'CREATE', 'CampusPlayer', newPlayer.id, `新增校园球员「${newPlayer.name}」`);
        return commitAndRespond(res, db, 201, newPlayer);
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.players.findIndex((p) => p.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '校园球员不存在' });
        const existing = db.players[idx];
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权编辑该校园球员档案' });
        }
        const b = req.body || {};
        const linkChanged = b.linkedClubPlayerId !== existing.linkedClubPlayerId;
        const normalizedPutIdCard =
          b.idCard !== undefined ? normalizeChineseIdCard(validateString(b.idCard, 25)) : existing.idCard;
        const normalizedPutStudentId =
          b.studentId !== undefined ? validateString(b.studentId, 40).replace(/\s+/g, '').toUpperCase() : existing.studentId;
        const parsedPutId = normalizedPutIdCard ? parseChineseIdCard(normalizedPutIdCard) : null;
        db.players[idx] = {
          ...existing,
          ...b,
          id: existing.id,
          schoolId: existing.schoolId,
          idCard: normalizedPutIdCard || undefined,
          studentId: normalizedPutStudentId || undefined,
          birthDate:
            b.birthDate !== undefined
              ? validateString(b.birthDate, 20) || parsedPutId?.birthDate || ''
              : existing.birthDate || parsedPutId?.birthDate || '',
          avatar: b.avatar !== undefined ? sanitizeAvatar(b.avatar) : existing.avatar,
          linkConfirmedBy: linkChanged && b.linkedClubPlayerId ? scope.user.name : existing.linkConfirmedBy,
          linkConfirmedAt: linkChanged && b.linkedClubPlayerId ? nowIso : existing.linkConfirmedAt,
          updatedAt: nowIso,
        };
        if (linkChanged) {
          appendAuditLog(
            db,
            scope,
            'LINK_CLUB_PLAYER',
            'CampusPlayer',
            idParam,
            b.linkedClubPlayerId
              ? `人工确认关联俱乐部学员「${b.linkedClubPlayerName || b.linkedClubPlayerId}」（双方业务独立）`
              : `解除校园球员「${existing.name}」的俱乐部学员关联`
          );
        } else {
          appendAuditLog(db, scope, 'UPDATE', 'CampusPlayer', idParam, `更新校园球员「${db.players[idx].name}」档案`);
        }
        return commitAndRespond(res, db, 200, db.players[idx]);
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.players.find((p) => p.id === idParam);
        if (!existing) return res.status(404).json({ error: '校园球员不存在' });
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权删除该校园球员' });
        }
        db.players = db.players.filter((p) => p.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusPlayer', idParam, `删除校园球员「${existing.name}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // TRAININGS
    // ========================
    if (actionQuery === 'trainings' || actionQuery.startsWith('trainings/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        const schoolId = validateString(b.schoolId, 100);
        if (!isSchoolAuthorized(scope, schoolId)) {
          return res.status(403).json({ error: '无权为该学校创建训练计划' });
        }
        const session: CampusTrainingSession = {
          id: `ctr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          schoolId,
          teamId: b.teamId || undefined,
          title: validateString(b.title, 120) || '校园足球训练课',
          trainingType: b.trainingType || '校队集训',
          planScope: b.planScope || 'session',
          date: validateString(b.date, 20) || todayStr,
          startTime: validateString(b.startTime, 10) || '16:00',
          endTime: validateString(b.endTime, 10) || '17:30',
          duration: Number(b.duration) || 90,
          theme: validateString(b.theme, 150),
          venue: validateString(b.venue, 120),
          coachId: validateString(b.coachId, 80) || scope.user.id,
          coachName: validateString(b.coachName, 80) || scope.user.name,
          assistantCoachIds: Array.isArray(b.assistantCoachIds) ? b.assistantCoachIds : [],
          lessonPlan: validateString(b.lessonPlan, 4000),
          attendance: Array.isArray(b.attendance) ? b.attendance : [],
          trainingLog: validateString(b.trainingLog, 3000),
          coachSummary: validateString(b.coachSummary, 2000),
          nextAdjustment: validateString(b.nextAdjustment, 2000),
          status: b.status || 'Planned',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.trainings.unshift(session);
        appendAuditLog(db, scope, 'CREATE', 'CampusTraining', session.id, `新增校园训练「${session.title}」`);
        return commitAndRespond(res, db, 201, session);
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.trainings.findIndex((t) => t.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '训练记录不存在' });
        const existing = db.trainings[idx];
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权编辑该学校训练记录' });
        }
        db.trainings[idx] = { ...existing, ...(req.body || {}), id: existing.id, schoolId: existing.schoolId, updatedAt: nowIso };
        appendAuditLog(db, scope, 'UPDATE', 'CampusTraining', idParam, `更新校园训练「${db.trainings[idx].title}」`);
        return commitAndRespond(res, db, 200, db.trainings[idx]);
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.trainings.find((t) => t.id === idParam);
        if (!existing) return res.status(404).json({ error: '训练记录不存在' });
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权删除该学校训练记录' });
        }
        db.trainings = db.trainings.filter((t) => t.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusTraining', idParam, `删除校园训练「${existing.title}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // MATCHES
    // ========================
    if (actionQuery === 'matches' || actionQuery.startsWith('matches/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        const schoolId = validateString(b.schoolId, 100);
        if (!isSchoolAuthorized(scope, schoolId)) {
          return res.status(403).json({ error: '无权为该学校创建校园赛事记录' });
        }
        const match: CampusMatch = {
          id: `cm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          schoolId,
          teamId: validateString(b.teamId, 100),
          competitionName: validateString(b.competitionName, 120) || '校园足球赛',
          competitionType: validateString(b.competitionType, 60) || '校际交流赛',
          title: validateString(b.title, 150) || `${b.competitionName || '校园赛'} vs ${b.opponent || '对手'}`,
          date: validateString(b.date, 20) || todayStr,
          time: validateString(b.time, 20) || '15:00',
          venue: validateString(b.venue, 120),
          opponent: validateString(b.opponent, 100),
          rosterPlayerIds: Array.isArray(b.rosterPlayerIds) ? b.rosterPlayerIds : [],
          startingLineupIds: Array.isArray(b.startingLineupIds) ? b.startingLineupIds : [],
          substituteIds: Array.isArray(b.substituteIds) ? b.substituteIds : [],
          formation: validateString(b.formation, 30) || '1-3-3-1',
          tacticalPlan: validateString(b.tacticalPlan, 2000),
          ourScore: b.ourScore !== undefined && b.ourScore !== '' ? Number(b.ourScore) : undefined,
          opponentScore: b.opponentScore !== undefined && b.opponentScore !== '' ? Number(b.opponentScore) : undefined,
          resultText: validateString(b.resultText, 40),
          status: b.status || 'Upcoming',
          playerPerformances: Array.isArray(b.playerPerformances) ? b.playerPerformances : [],
          inGameAdjustments: Array.isArray(b.inGameAdjustments) ? b.inGameAdjustments : [],
          postMatchReview: validateString(b.postMatchReview, 3000),
          nextStagePlan: validateString(b.nextStagePlan, 2000),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.matches.unshift(match);
        appendAuditLog(db, scope, 'CREATE', 'CampusMatch', match.id, `新增校园比赛「${match.title}」`);
        return commitAndRespond(res, db, 201, match);
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.matches.findIndex((m) => m.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '比赛记录不存在' });
        const existing = db.matches[idx];
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权编辑该学校比赛记录' });
        }
        db.matches[idx] = { ...existing, ...(req.body || {}), id: existing.id, schoolId: existing.schoolId, updatedAt: nowIso };
        appendAuditLog(db, scope, 'UPDATE', 'CampusMatch', idParam, `更新校园比赛「${db.matches[idx].title}」`);
        return commitAndRespond(res, db, 200, db.matches[idx]);
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.matches.find((m) => m.id === idParam);
        if (!existing) return res.status(404).json({ error: '比赛记录不存在' });
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权删除该学校比赛记录' });
        }
        db.matches = db.matches.filter((m) => m.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusMatch', idParam, `删除校园比赛「${existing.title}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // RESOURCES (with strict server-side cost protection)
    // ========================
    if (actionQuery === 'resources' || actionQuery.startsWith('resources/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        const schoolId = validateString(b.schoolId, 100);
        if (!isSchoolAuthorized(scope, schoolId)) {
          return res.status(403).json({ error: '无权为该学校登记教练服务资源' });
        }
        const hasFinancialInput =
          b.coachCost !== undefined ||
          b.transportCost !== undefined ||
          b.otherCost !== undefined ||
          b.schoolRevenue !== undefined;
        if (hasFinancialInput && !scope.canViewCosts) {
          return res.status(403).json({ error: '仅俱乐部授权管理人员可录入成本及收入信息' });
        }
        const resource: CampusResourceLog = {
          id: `cres-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          schoolId,
          teamId: b.teamId || undefined,
          date: validateString(b.date, 20) || todayStr,
          startTime: validateString(b.startTime, 10),
          endTime: validateString(b.endTime, 10),
          coachId: validateString(b.coachId, 80) || scope.user.id,
          coachName: validateString(b.coachName, 80) || scope.user.name,
          serviceCategory: b.serviceCategory === '公益课时' ? '公益课时' : '有偿课时',
          serviceHours: Number(b.serviceHours) || 0,
          durationMinutes: Number(b.durationMinutes) || 90,
          linkedTrainingId: b.linkedTrainingId || undefined,
          clubScheduleAdjustment: validateString(b.clubScheduleAdjustment, 500),
          notes: validateString(b.notes, 500),
          ...(scope.canViewCosts
            ? {
                coachCost: Number(b.coachCost) || 0,
                transportCost: Number(b.transportCost) || 0,
                otherCost: Number(b.otherCost) || 0,
                schoolRevenue: Number(b.schoolRevenue) || 0,
              }
            : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.resources.unshift(resource);
        appendAuditLog(db, scope, 'CREATE', 'CampusResource', resource.id, `记录校园服务课时 ${resource.serviceHours}h (${resource.coachName})`);
        return commitAndRespond(res, db, 201, sanitizeResourceForScope(resource, scope.canViewCosts));
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.resources.findIndex((r) => r.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '资源记录不存在' });
        const existing = db.resources[idx];
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权修改该资源记录' });
        }
        const b = req.body || {};
        const costFieldsTouched =
          b.coachCost !== undefined || b.transportCost !== undefined || b.otherCost !== undefined || b.schoolRevenue !== undefined;
        if (costFieldsTouched && !scope.canViewCosts) {
          return res.status(403).json({ error: '无权修改成本及财务数据' });
        }
        db.resources[idx] = {
          ...existing,
          ...b,
          id: existing.id,
          schoolId: existing.schoolId,
          coachCost: scope.canViewCosts ? (b.coachCost !== undefined ? Number(b.coachCost) : existing.coachCost) : existing.coachCost,
          transportCost: scope.canViewCosts ? (b.transportCost !== undefined ? Number(b.transportCost) : existing.transportCost) : existing.transportCost,
          otherCost: scope.canViewCosts ? (b.otherCost !== undefined ? Number(b.otherCost) : existing.otherCost) : existing.otherCost,
          schoolRevenue: scope.canViewCosts ? (b.schoolRevenue !== undefined ? Number(b.schoolRevenue) : existing.schoolRevenue) : existing.schoolRevenue,
          updatedAt: nowIso,
        };
        appendAuditLog(db, scope, 'UPDATE', 'CampusResource', idParam, `更新校园服务投入记录`);
        return commitAndRespond(res, db, 200, sanitizeResourceForScope(db.resources[idx], scope.canViewCosts));
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.resources.find((r) => r.id === idParam);
        if (!existing) return res.status(404).json({ error: '资源记录不存在' });
        if (!scope.isDirector) {
          return res.status(403).json({ error: '仅青训总监/管理员可删除资源投入记录' });
        }
        db.resources = db.resources.filter((r) => r.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusResource', idParam, `删除校园服务投入记录`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // EVALUATIONS
    // ========================
    if (actionQuery === 'evaluations' || actionQuery.startsWith('evaluations/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        const schoolId = validateString(b.schoolId, 100);
        if (!isSchoolAuthorized(scope, schoolId)) {
          return res.status(403).json({ error: '无权为该学校生成建设评估报告' });
        }
        const startDate = validateString(b.startDate, 20);
        const endDate = validateString(b.endDate, 20);
        const realSnapshot = computeRealStatsSnapshot(db, schoolId, startDate, endDate);
        const report: CampusEvaluationReport = {
          id: `cev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          schoolId,
          periodType: b.periodType || '月度',
          periodLabel: validateString(b.periodLabel, 60) || '阶段汇报',
          startDate,
          endDate,
          title: validateString(b.title, 160) || `${b.periodLabel || '阶段'}校园足球建设工作汇报`,
          statsSnapshot: realSnapshot,
          teamBuildingProgress: validateString(b.teamBuildingProgress, 2000),
          attendanceAndQuality: validateString(b.attendanceAndQuality, 2000),
          technicalDevelopment: validateString(b.technicalDevelopment, 2000),
          tacticalPerformance: validateString(b.tacticalPerformance, 2000),
          matchAchievements: validateString(b.matchAchievements, 2000),
          coachResourceInput: validateString(b.coachResourceInput, 2000),
          existingProblems: validateString(b.existingProblems, 2000),
          nextStageWorkPlan: validateString(b.nextStageWorkPlan, 2000),
          authorId: scope.user.id,
          authorName: scope.user.name,
          status: b.status === 'Finalized' ? 'Finalized' : 'Draft',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.evaluations.unshift(report);
        appendAuditLog(db, scope, 'CREATE', 'CampusEvaluation', report.id, `生成阶段工作汇报「${report.title}」`);
        return commitAndRespond(res, db, 201, report);
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.evaluations.findIndex((e) => e.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '汇报不存在' });
        const existing = db.evaluations[idx];
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权修改该学校评估汇报' });
        }
        const b = req.body || {};
        const startDate = validateString(b.startDate, 20) ?? existing.startDate;
        const endDate = validateString(b.endDate, 20) ?? existing.endDate;
        const realSnapshot = computeRealStatsSnapshot(db, existing.schoolId, startDate, endDate);
        db.evaluations[idx] = {
          ...existing,
          ...b,
          id: existing.id,
          schoolId: existing.schoolId,
          statsSnapshot: realSnapshot,
          updatedAt: nowIso,
        };
        appendAuditLog(db, scope, 'UPDATE', 'CampusEvaluation', idParam, `更新阶段工作汇报「${db.evaluations[idx].title}」`);
        return commitAndRespond(res, db, 200, db.evaluations[idx]);
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.evaluations.find((e) => e.id === idParam);
        if (!existing) return res.status(404).json({ error: '汇报不存在' });
        if (!isSchoolAuthorized(scope, existing.schoolId)) {
          return res.status(403).json({ error: '无权删除该学校评估汇报' });
        }
        db.evaluations = db.evaluations.filter((e) => e.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusEvaluation', idParam, `删除阶段工作汇报「${existing.title}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    // ========================
    // CHARITY & PUBLIC WELFARE
    // ========================
    if (actionQuery === 'charity' || actionQuery.startsWith('charity/')) {
      const idParam = actionQuery.split('/')[1];
      if (req.method === 'POST') {
        const b = req.body || {};
        if (b.schoolId && !isSchoolAuthorized(scope, b.schoolId)) {
          return res.status(403).json({ error: '无权为该学校创建公益活动' });
        }
        if (b.expenseAmount !== undefined && Number(b.expenseAmount) > 0 && !scope.canViewCosts) {
          return res.status(403).json({ error: '仅俱乐部授权管理人员可录入费用金额' });
        }
        const act: CampusCharityActivity = {
          id: `cch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          schoolId: b.schoolId || undefined,
          targetAudience: validateString(b.targetAudience, 150) || '合作校园/社区儿童',
          activityType: b.activityType || '校园公益足球课',
          title: validateString(b.title, 150) || '公益足球活动',
          date: validateString(b.date, 20) || todayStr,
          coachIds: Array.isArray(b.coachIds) ? b.coachIds : [scope.user.id],
          coachNames: Array.isArray(b.coachNames) ? b.coachNames : [scope.user.name],
          beneficiaryCount: Number(b.beneficiaryCount) || 0,
          charityHours: Number(b.charityHours) || 0,
          content: validateString(b.content, 3000),
          outcomeSummary: validateString(b.outcomeSummary, 2000),
          equipmentDonated: validateString(b.equipmentDonated, 500),
          ...(scope.canViewCosts ? { expenseAmount: Number(b.expenseAmount) || 0 } : {}),
          photos: Array.isArray(b.photos) ? b.photos.slice(0, 8) : [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.charityActivities.unshift(act);
        appendAuditLog(db, scope, 'CREATE', 'CampusCharity', act.id, `新增公益足球活动「${act.title}」（受益 ${act.beneficiaryCount} 人）`);
        return commitAndRespond(res, db, 201, sanitizeCharityForScope(act, scope.canViewCosts));
      }

      if (req.method === 'PUT' && idParam) {
        const idx = db.charityActivities.findIndex((c) => c.id === idParam);
        if (idx < 0) return res.status(404).json({ error: '公益活动不存在' });
        const existing = db.charityActivities[idx];
        const canTouch =
          scope.isDirector ||
          (existing.schoolId && scope.authorizedSchoolIds.has(existing.schoolId)) ||
          (existing.coachIds || []).includes(scope.user.id);
        if (!canTouch) {
          return res.status(403).json({ error: '无权编辑该公益活动' });
        }
        const b = req.body || {};
        if (b.expenseAmount !== undefined && Number(b.expenseAmount) !== Number(existing.expenseAmount || 0) && !scope.canViewCosts) {
          return res.status(403).json({ error: '仅授权管理人员可调整费用投入' });
        }
        db.charityActivities[idx] = {
          ...existing,
          ...b,
          id: existing.id,
          expenseAmount: scope.canViewCosts ? (b.expenseAmount !== undefined ? Number(b.expenseAmount) : existing.expenseAmount) : existing.expenseAmount,
          updatedAt: nowIso,
        };
        appendAuditLog(db, scope, 'UPDATE', 'CampusCharity', idParam, `更新公益足球活动「${db.charityActivities[idx].title}」`);
        return commitAndRespond(res, db, 200, sanitizeCharityForScope(db.charityActivities[idx], scope.canViewCosts));
      }

      if (req.method === 'DELETE' && idParam) {
        const existing = db.charityActivities.find((c) => c.id === idParam);
        if (!existing) return res.status(404).json({ error: '公益活动不存在' });
        if (!scope.isDirector) {
          return res.status(403).json({ error: '仅青训总监/管理员可删除公益活动记录' });
        }
        db.charityActivities = db.charityActivities.filter((c) => c.id !== idParam);
        appendAuditLog(db, scope, 'DELETE', 'CampusCharity', idParam, `删除公益活动「${existing.title}」`);
        return commitAndRespond(res, db, 200, { success: true });
      }
    }

    return res.status(404).json({ error: `Unknown campus API endpoint: ${actionQuery}` });
  } catch (err: any) {
    console.error('[Campus API Error]:', err);
    return res.status(500).json({ error: err?.message || 'Campus API Internal Error' });
  }
}
