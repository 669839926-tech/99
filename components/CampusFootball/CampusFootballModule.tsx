import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  School,
  Users,
  Shirt,
  Calendar,
  Trophy,
  Clock,
  ClipboardCheck,
  HeartHandshake,
  ShieldCheck,
  RefreshCw,
  FileSearch,
  Loader2,
  X,
  AlertCircle,
  Cloud,
  CloudUpload,
  CloudOff,
  CheckCircle2,
  Database,
  RotateCcw,
} from 'lucide-react';
import { CampusBootstrapResponse, CampusSyncStatus, User } from '../../types';
import {
  authenticateCampusUser,
  fetchCampusBootstrap,
  subscribeCampusSyncStatus,
  syncCampusToCloud,
  listCampusCloudBackups,
  createCampusCloudBackup,
  restoreCampusCloudBackup,
  CampusCloudBlobItem,
} from '../../services/campusService';
import { CampusDashboard, CampusSubTab } from './CampusDashboard';
import { CampusSchoolsManager } from './CampusSchoolsManager';
import { CampusTeamsManager } from './CampusTeamsManager';
import { CampusPlayersManager } from './CampusPlayersManager';
import { CampusTrainingsManager } from './CampusTrainingsManager';
import { CampusMatchesManager } from './CampusMatchesManager';
import { CampusResourcesManager } from './CampusResourcesManager';
import { CampusEvaluationsManager } from './CampusEvaluationsManager';
import { CampusCharityManager } from './CampusCharityManager';

interface CampusFootballModuleProps {
  currentUser: User;
  campusToken: string | null;
  onTokenAcquired: (token: string) => void;
}

const CAMPUS_NAV_ITEMS: { id: CampusSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: '工作台', icon: LayoutDashboard },
  { id: 'schools', label: '合作学校', icon: School },
  { id: 'teams', label: '校队管理', icon: Users },
  { id: 'players', label: '校园球员', icon: Shirt },
  { id: 'trainings', label: '训练管理', icon: Calendar },
  { id: 'matches', label: '赛事管理', icon: Trophy },
  { id: 'resources', label: '资源投入', icon: Clock },
  { id: 'evaluations', label: '建设评估', icon: ClipboardCheck },
  { id: 'charity', label: '公益足球', icon: HeartHandshake },
];

export const CampusFootballModule: React.FC<CampusFootballModuleProps> = ({
  currentUser,
  campusToken,
  onTokenAcquired,
}) => {
  const [subTab, setSubTab] = useState<CampusSubTab>('dashboard');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [data, setData] = useState<CampusBootstrapResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [syncStatus, setSyncStatus] = useState<CampusSyncStatus | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [cloudBackups, setCloudBackups] = useState<CampusCloudBlobItem[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const autoAuthAttemptedRef = useRef<string | null>(null);

  useEffect(() => {
    return subscribeCampusSyncStatus((patch) => {
      setSyncStatus((prev) => ({
        cloudConfigured: patch.cloudConfigured ?? prev?.cloudConfigured ?? true,
        cloudSynced: patch.cloudSynced ?? prev?.cloudSynced ?? false,
        lastCloudSyncAt: patch.lastCloudSyncAt ?? prev?.lastCloudSyncAt ?? null,
        cloudError: patch.cloudError !== undefined ? patch.cloudError : prev?.cloudError ?? null,
        updatedAt: patch.updatedAt ?? prev?.updatedAt,
      }));
    });
  }, []);

  const ensureSessionAndLoad = useCallback(async () => {
    if (currentUser.role === 'parent') {
      setErrorMsg('家长账号无权访问校园足球共建板块。');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      let activeToken = campusToken;
      if (!activeToken) {
        if (!currentUser.username || !currentUser.password) {
          throw new Error('当前登录状态缺少凭据信息，请退出后重新登录青训系统。');
        }
        const authRes = await authenticateCampusUser(currentUser.username, currentUser.password);
        activeToken = authRes.token;
        onTokenAcquired(activeToken);
      }
      let payload: CampusBootstrapResponse;
      try {
        payload = await fetchCampusBootstrap(activeToken);
      } catch (bootErr: any) {
        if (bootErr?.status === 401 && currentUser.username && currentUser.password) {
          const authRes = await authenticateCampusUser(currentUser.username, currentUser.password);
          activeToken = authRes.token;
          onTokenAcquired(activeToken);
          payload = await fetchCampusBootstrap(activeToken);
        } else {
          throw bootErr;
        }
      }
      setData(payload);
      if (payload.syncStatus) {
        setSyncStatus(payload.syncStatus);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '校园足球共建数据加载失败');
    } finally {
      setLoading(false);
    }
  }, [campusToken, currentUser.password, currentUser.role, currentUser.username, onTokenAcquired]);

  useEffect(() => {
    if (campusToken) {
      ensureSessionAndLoad();
      return;
    }
    // Automatically synchronize session using the already-authenticated club user without prompting again
    const userKey = `${currentUser.id}:${currentUser.username}`;
    if (autoAuthAttemptedRef.current !== userKey) {
      autoAuthAttemptedRef.current = userKey;
      ensureSessionAndLoad();
    }
  }, [campusToken, currentUser.id, currentUser.username, ensureSessionAndLoad]);

  const handleManualCloudSync = async (direction: 'push' | 'pull' = 'push') => {
    if (!campusToken || cloudBusy) return;
    setCloudBusy(true);
    setErrorMsg(null);
    setCloudNotice(null);
    try {
      const res = await syncCampusToCloud(campusToken, direction);
      if (res.syncStatus) setSyncStatus(res.syncStatus);
      if (!res.cloudSynced) {
        setErrorMsg(`校园数据云端保存未成功：${res.cloudError || '未配置云端存储或连接受限'}`);
      } else {
        const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setCloudNotice(
          direction === 'pull'
            ? `已从云端拉取最新校园数据 (${timeStr})`
            : `已上传保存至云端 (${timeStr})`
        );
        await ensureSessionAndLoad();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '校园数据云端同步失败');
    } finally {
      setCloudBusy(false);
    }
  };

  const loadCloudBackups = async () => {
    if (!campusToken) return;
    setLoadingBackups(true);
    try {
      const res = await listCampusCloudBackups(campusToken);
      setCloudBackups(res.blobs || []);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取云端备份列表失败');
    } finally {
      setLoadingBackups(false);
    }
  };

  const handleOpenCloudModal = () => {
    setShowCloudModal(true);
    loadCloudBackups();
  };

  const handleCreateCloudSnapshot = async () => {
    if (!campusToken || cloudBusy) return;
    setCloudBusy(true);
    try {
      const res = await createCampusCloudBackup(campusToken);
      setCloudNotice(res.message);
      await loadCloudBackups();
    } catch (err: any) {
      setErrorMsg(err?.message || '创建校园云端快照失败');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRestoreCloudSnapshot = async (blob: CampusCloudBlobItem) => {
    if (!campusToken || cloudBusy) return;
    const tStr = new Date(blob.uploadedAt).toLocaleString('zh-CN');
    if (!window.confirm(`确认使用 ${tStr} 的云端快照覆盖恢复当前校园足球数据吗？`)) return;
    setCloudBusy(true);
    try {
      const res = await restoreCampusCloudBackup(campusToken, blob.url);
      if (res.syncStatus) setSyncStatus(res.syncStatus);
      setCloudNotice('已从云端快照恢复校园足球数据并重新同步至云端。');
      setShowCloudModal(false);
      await ensureSessionAndLoad();
    } catch (err: any) {
      setErrorMsg(err?.message || '云端快照恢复失败');
    } finally {
      setCloudBusy(false);
    }
  };

  const handlePatchData = useCallback(
    (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => {
      setData((prev) => (prev ? updater(prev) : prev));
    },
    []
  );

  const handleNavigateSubTab = (tab: CampusSubTab, schoolId?: string) => {
    setSelectedSchoolId(schoolId || null);
    setSubTab(tab);
  };

  const roleScopeLabel = data?.canManageAllSchools
    ? '青训总监 / 管理员 · 全局与成本权限'
    : data?.canEditCampus
      ? '负责教练 · 本校队编辑权限'
      : '助教 / 只读 · 授权校队查看权限';

  return (
    <div className="space-y-4">
      {/* Module Top Header */}
      <div className="bg-bvb-black text-white rounded-2xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-bvb-yellow text-bvb-black flex items-center justify-center shrink-0">
            <School className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-black tracking-tight">校园足球共建</h1>
              <span className="px-2 py-0.5 bg-white/10 text-bvb-yellow text-[11px] font-bold rounded">
                独立业务数据域
              </span>
            </div>
            <p className="text-[11px] text-gray-400 mt-0.5">
              合作学校 · 校队培养 · 校园球员 · 专项训赛 · 资源投入 · 评估汇报 · 公益启蒙
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 rounded-lg text-[11px] font-bold text-gray-200">
            <ShieldCheck className="w-3.5 h-3.5 text-bvb-yellow" />
            {roleScopeLabel}
          </div>
          {syncStatus && (
            <button
              type="button"
              onClick={handleOpenCloudModal}
              title={syncStatus.cloudError || '查看校园云端同步与备份快照'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                syncStatus.cloudSynced
                  ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
              }`}
            >
              {syncStatus.cloudSynced ? (
                <Cloud className="w-3.5 h-3.5" />
              ) : (
                <CloudOff className="w-3.5 h-3.5" />
              )}
              <span>{syncStatus.cloudSynced ? '云端已同步' : '云端未同步'}</span>
            </button>
          )}
          {data?.canEditCampus && campusToken && (
            <button
              type="button"
              onClick={() => handleManualCloudSync('push')}
              disabled={cloudBusy || loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/15 hover:bg-white/25 rounded-lg text-xs font-bold text-white disabled:opacity-50"
            >
              <CloudUpload className={`w-3.5 h-3.5 ${cloudBusy ? 'animate-pulse text-bvb-yellow' : 'text-bvb-yellow'}`} />
              {cloudBusy ? '上传中...' : '上传保存云端'}
            </button>
          )}
          {data && data.auditLogs.length > 0 && (
            <button
              onClick={() => setShowAuditModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-bold text-white"
            >
              <FileSearch className="w-3.5 h-3.5" />
              审计日志 ({data.auditLogs.length})
            </button>
          )}
          <button
            onClick={ensureSessionAndLoad}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-bvb-yellow text-bvb-black rounded-lg text-xs font-black hover:bg-yellow-400 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新数据
          </button>
        </div>
      </div>

      {/* Cloud Sync Warning / Success Notice */}
      {syncStatus && !syncStatus.cloudSynced && syncStatus.cloudError && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-800">
          <div className="flex items-center gap-2 font-bold">
            <CloudOff className="w-4 h-4 shrink-0 text-amber-600" />
            <span>校园数据已保存在本地，但云端保存异常：{syncStatus.cloudError}</span>
          </div>
          {data?.canEditCampus && campusToken && (
            <button
              type="button"
              onClick={() => handleManualCloudSync('push')}
              disabled={cloudBusy}
              className="px-3 py-1 bg-amber-600 text-white rounded-lg font-bold hover:bg-amber-700 shrink-0 disabled:opacity-50"
            >
              重试上传云端
            </button>
          )}
        </div>
      )}

      {cloudNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 text-xs text-emerald-800">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{cloudNotice}</span>
          </div>
          <button onClick={() => setCloudNotice(null)} className="text-emerald-500 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Error Toast / Banner */}
      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-3 text-xs text-red-700">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={ensureSessionAndLoad}
              className="px-3 py-1 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700"
            >
              重试
            </button>
            <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Horizontal Sub-Navigation */}
      <div className="lg:hidden bg-white border border-gray-200 rounded-xl p-1.5 flex gap-1 overflow-x-auto no-scrollbar">
        {CAMPUS_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNavigateSubTab(item.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-bvb-black text-bvb-yellow'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main Split: Left Sub-Nav (Desktop) + Content Area */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* Desktop Left Navigation */}
        <aside className="hidden lg:block w-52 shrink-0 bg-white border border-gray-200 rounded-2xl p-2.5 sticky top-4">
          <div className="px-3 py-2 text-[10px] font-black text-gray-400 uppercase tracking-wider">
            共建功能导航
          </div>
          <nav className="space-y-1">
            {CAMPUS_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = subTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigateSubTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                    active
                      ? 'bg-bvb-black text-bvb-yellow shadow-sm'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Sub-module Workspace */}
        <div className="flex-1 min-w-0 w-full">
          {!data && loading ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-16 flex flex-col items-center justify-center text-gray-400 text-xs">
              <Loader2 className="w-8 h-8 text-bvb-yellow animate-spin mb-3" />
              正在加载校园足球共建数据...
            </div>
          ) : !data || !campusToken ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-500 text-xs space-y-3">
              <p>未能读取到校园足球共建数据。</p>
              <button
                onClick={ensureSessionAndLoad}
                className="px-4 py-2 bg-bvb-black text-bvb-yellow font-bold rounded-lg"
              >
                重新加载
              </button>
            </div>
          ) : (
            <>
              {subTab === 'dashboard' && (
                <CampusDashboard
                  schools={data.schools}
                  teams={data.teams}
                  players={data.players}
                  trainings={data.trainings}
                  matches={data.matches}
                  resources={data.resources}
                  charityActivities={data.charityActivities}
                  conflicts={data.conflicts}
                  onNavigateSubTab={handleNavigateSubTab}
                />
              )}
              {subTab === 'schools' && (
                <CampusSchoolsManager
                  key={`schools-${selectedSchoolId || 'list'}`}
                  token={campusToken}
                  schools={data.schools}
                  teams={data.teams}
                  players={data.players}
                  trainings={data.trainings}
                  matches={data.matches}
                  resources={data.resources}
                  evaluations={data.evaluations}
                  coaches={data.coaches}
                  canManageAllSchools={data.canManageAllSchools}
                  canEditCampus={data.canEditCampus}
                  initialSchoolId={selectedSchoolId}
                  currentUserName={currentUser.name}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'teams' && (
                <CampusTeamsManager
                  token={campusToken}
                  schools={data.schools}
                  teams={data.teams}
                  players={data.players}
                  coaches={data.coaches}
                  canEditCampus={data.canEditCampus}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'players' && (
                <CampusPlayersManager
                  token={campusToken}
                  schools={data.schools}
                  teams={data.teams}
                  players={data.players}
                  clubPlayersForLinking={data.clubPlayersForLinking}
                  canEditCampus={data.canEditCampus}
                  canExportPlayers={data.canExportPlayers}
                  currentUserId={currentUser.id}
                  currentUserName={currentUser.name}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'trainings' && (
                <CampusTrainingsManager
                  token={campusToken}
                  schools={data.schools}
                  teams={data.teams}
                  players={data.players}
                  trainings={data.trainings}
                  conflicts={data.conflicts}
                  coaches={data.coaches}
                  canEditCampus={data.canEditCampus}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'matches' && (
                <CampusMatchesManager
                  token={campusToken}
                  schools={data.schools}
                  teams={data.teams}
                  players={data.players}
                  matches={data.matches}
                  canEditCampus={data.canEditCampus}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'resources' && (
                <CampusResourcesManager
                  token={campusToken}
                  schools={data.schools}
                  teams={data.teams}
                  trainings={data.trainings}
                  resources={data.resources}
                  conflicts={data.conflicts}
                  coaches={data.coaches}
                  canViewCosts={data.canViewCosts}
                  canEditCampus={data.canEditCampus}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'evaluations' && (
                <CampusEvaluationsManager
                  token={campusToken}
                  schools={data.schools}
                  evaluations={data.evaluations}
                  canViewCosts={data.canViewCosts}
                  canEditCampus={data.canEditCampus}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
              {subTab === 'charity' && (
                <CampusCharityManager
                  token={campusToken}
                  schools={data.schools}
                  charityActivities={data.charityActivities}
                  coaches={data.coaches}
                  canViewCosts={data.canViewCosts}
                  canEditCampus={data.canEditCampus}
                  onRefresh={ensureSessionAndLoad}
                  onPatchData={handlePatchData}
                  onError={setErrorMsg}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Audit Logs Modal */}
      {showAuditModal && data && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-gray-900">校园足球共建安全审计日志</h3>
                <p className="text-xs text-gray-500">记录建档、归档、批量导入/导出及球员手动关联等敏感操作</p>
              </div>
              <button onClick={() => setShowAuditModal(false)} className="p-1 text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-6">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-500 font-bold border-b border-gray-100">
                  <tr>
                    <th className="py-2.5 px-3">时间</th>
                    <th className="py-2.5 px-3">操作人</th>
                    <th className="py-2.5 px-3">动作</th>
                    <th className="py-2.5 px-3">摘要</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-3 text-[11px] text-gray-400 whitespace-nowrap tabular-nums">
                        {log.timestamp.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-gray-800 whitespace-nowrap">{log.userName}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-bold text-[10px]">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-700">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Cloud Sync & Backups Modal */}
      {showCloudModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Database className="w-5 h-5 text-bvb-yellow" />
                <div>
                  <h3 className="text-base font-black text-gray-900">校园足球共建 · 云端同步与备份</h3>
                  <p className="text-[11px] text-gray-500">独立存储于 campus_football_db.json，与俱乐部主库互不混用</p>
                </div>
              </div>
              <button onClick={() => setShowCloudModal(false)} className="p-1 text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto text-xs">
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-gray-900 flex items-center gap-2">
                    <span>当前云端状态：</span>
                    {syncStatus?.cloudSynced ? (
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 已同步至云端
                      </span>
                    ) : (
                      <span className="text-amber-700 inline-flex items-center gap-1">
                        <CloudOff className="w-3.5 h-3.5" /> 未同步 ({syncStatus?.cloudError || '等待上传'})
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-500">
                    最近数据更新：{syncStatus?.updatedAt ? new Date(syncStatus.updatedAt).toLocaleString('zh-CN') : '暂无'}
                    {syncStatus?.lastCloudSyncAt ? ` · 最近云端同步：${new Date(syncStatus.lastCloudSyncAt).toLocaleString('zh-CN')}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleManualCloudSync('pull')}
                    disabled={cloudBusy}
                    className="px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-bold text-gray-700 hover:bg-gray-100 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> 从云端拉取
                  </button>
                  {data?.canEditCampus && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleManualCloudSync('push')}
                        disabled={cloudBusy}
                        className="px-3 py-1.5 bg-bvb-yellow text-bvb-black rounded-lg font-black hover:brightness-95 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <CloudUpload className="w-3.5 h-3.5" /> 立即上传云端
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateCloudSnapshot}
                        disabled={cloudBusy}
                        className="px-3 py-1.5 bg-bvb-black text-bvb-yellow rounded-lg font-bold hover:opacity-90 disabled:opacity-50"
                      >
                        创建云端快照
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-200 flex items-center justify-between">
                  <span className="font-bold text-gray-700">云端文件与历史快照 ({cloudBackups.length})</span>
                  <button
                    type="button"
                    onClick={loadCloudBackups}
                    disabled={loadingBackups}
                    className="text-gray-600 hover:text-bvb-black font-bold inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingBackups ? 'animate-spin' : ''}`} /> 刷新
                  </button>
                </div>
                {loadingBackups && cloudBackups.length === 0 ? (
                  <div className="p-8 text-center text-gray-400">正在查询云端存储...</div>
                ) : cloudBackups.length === 0 ? (
                  <div className="p-8 text-center text-gray-400">暂无校园足球云端备份文件</div>
                ) : (
                  <div className="divide-y divide-gray-100 max-h-60 overflow-y-auto">
                    {cloudBackups.map((b) => (
                      <div key={b.pathname} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-gray-50">
                        <div className="min-w-0">
                          <div className="font-bold text-gray-800 truncate">{b.pathname}</div>
                          <div className="text-[11px] text-gray-400 font-mono">
                            {new Date(b.uploadedAt).toLocaleString('zh-CN')} · {(b.size / 1024).toFixed(1)} KB
                          </div>
                        </div>
                        {data?.canManageAllSchools && (
                          <button
                            type="button"
                            onClick={() => handleRestoreCloudSnapshot(b)}
                            disabled={cloudBusy}
                            className="px-2.5 py-1 bg-gray-100 hover:bg-bvb-yellow hover:text-bvb-black text-gray-700 font-bold rounded-lg inline-flex items-center gap-1 shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" /> 恢复
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
