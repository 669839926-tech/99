import React, { useCallback, useEffect, useState } from 'react';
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
  Lock,
  Loader2,
  X,
  AlertCircle,
} from 'lucide-react';
import { CampusBootstrapResponse, User } from '../../types';
import { authenticateCampusUser, fetchCampusBootstrap } from '../../services/campusService';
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

  // Fallback inline session unlock state (only shown if token was not obtained at login)
  const [unlockUsername, setUnlockUsername] = useState(currentUser.username || '');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const loadBootstrap = useCallback(async () => {
    if (!campusToken) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const payload = await fetchCampusBootstrap(campusToken);
      setData(payload);
    } catch (err: any) {
      setErrorMsg(err?.message || '校园足球共建数据加载失败');
    } finally {
      setLoading(false);
    }
  }, [campusToken]);

  useEffect(() => {
    if (campusToken) {
      loadBootstrap();
    }
  }, [campusToken, loadBootstrap]);

  const handleUnlockSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    setErrorMsg(null);
    try {
      const res = await authenticateCampusUser(unlockUsername.trim(), unlockPassword);
      onTokenAcquired(res.token);
      setUnlockPassword('');
    } catch (err: any) {
      setErrorMsg(err?.message || '身份核验失败，请确认账号密码后重试');
    } finally {
      setUnlocking(false);
    }
  };

  const handleNavigateSubTab = (tab: CampusSubTab, schoolId?: string) => {
    setSelectedSchoolId(schoolId || null);
    setSubTab(tab);
  };

  if (!campusToken) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-bvb-black text-bvb-yellow flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-gray-900">校园足球共建安全会话核验</h2>
            <p className="text-xs text-gray-500">验证当前教练/管理员身份以签发服务端作用域令牌</p>
          </div>
        </div>
        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-bold">
            {errorMsg}
          </div>
        )}
        <form onSubmit={handleUnlockSession} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-gray-700 mb-1">系统用户名</label>
            <input
              type="text"
              required
              value={unlockUsername}
              onChange={(e) => setUnlockUsername(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">登录密码</label>
            <input
              type="password"
              required
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
              placeholder="请输入账号密码"
            />
          </div>
          <button
            type="submit"
            disabled={unlocking}
            className="w-full py-2.5 bg-bvb-black text-bvb-yellow font-black rounded-lg hover:bg-gray-900 disabled:opacity-50"
          >
            {unlocking ? '正在核验...' : '核验并进入校园足球共建'}
          </button>
        </form>
      </div>
    );
  }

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
            onClick={loadBootstrap}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-bvb-yellow text-bvb-black rounded-lg text-xs font-black hover:bg-yellow-400 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新数据
          </button>
        </div>
      </div>

      {/* Error Toast / Banner */}
      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-3 text-xs text-red-700">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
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
          ) : !data ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-500 text-xs space-y-3">
              <p>未能读取到校园足球共建数据。</p>
              <button
                onClick={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
                  onRefresh={loadBootstrap}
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
    </div>
  );
};
