import React, { useMemo, useState } from 'react';
import {
  Clock,
  Plus,
  Edit3,
  Trash2,
  AlertTriangle,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  CampusSchool,
  CampusTeam,
  CampusTrainingSession,
  CampusResourceLog,
  CampusClubConflict,
  UserRole,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusResource,
  updateCampusResource,
  deleteCampusResource,
} from '../../services/campusService';

interface CampusResourcesManagerProps {
  token: string;
  schools: CampusSchool[];
  teams: CampusTeam[];
  trainings: CampusTrainingSession[];
  resources: CampusResourceLog[];
  conflicts: CampusClubConflict[];
  coaches: { id: string; name: string; role: UserRole }[];
  canViewCosts: boolean;
  canEditCampus: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

export const CampusResourcesManager: React.FC<CampusResourcesManagerProps> = ({
  token,
  schools,
  teams,
  trainings,
  resources,
  conflicts,
  coaches,
  canViewCosts,
  canEditCampus,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [coachFilter, setCoachFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<CampusResourceLog>>({});
  const [deleteTarget, setDeleteTarget] = useState<CampusResourceLog | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const schoolNameMap = useMemo(() => new Map(schools.map((s) => [s.id, s.name])), [schools]);
  const teamNameMap = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);

  const filteredResources = useMemo(() => {
    return resources
      .filter((r) => {
        if (schoolFilter !== 'all' && r.schoolId !== schoolFilter) return false;
        if (coachFilter !== 'all' && r.coachId !== coachFilter) return false;
        if (monthFilter && !r.date.startsWith(monthFilter)) return false;
        if (categoryFilter !== 'all' && r.serviceCategory !== categoryFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [resources, schoolFilter, coachFilter, monthFilter, categoryFilter]);

  const summary = useMemo(() => {
    let totalHours = 0;
    let paidHours = 0;
    let charityHours = 0;
    let coachCost = 0;
    let transportCost = 0;
    let otherCost = 0;
    let schoolRevenue = 0;
    let adjustmentCount = 0;

    filteredResources.forEach((r) => {
      const h = Number(r.serviceHours) || 0;
      totalHours += h;
      if (r.serviceCategory === '公益课时') charityHours += h;
      else paidHours += h;
      if (r.clubScheduleAdjustment && r.clubScheduleAdjustment.trim()) {
        adjustmentCount += 1;
      }
      if (canViewCosts) {
        coachCost += Number(r.coachCost) || 0;
        transportCost += Number(r.transportCost) || 0;
        otherCost += Number(r.otherCost) || 0;
        schoolRevenue += Number(r.schoolRevenue) || 0;
      }
    });

    const totalCost = coachCost + transportCost + otherCost;
    return {
      totalHours: Math.round(totalHours * 10) / 10,
      paidHours: Math.round(paidHours * 10) / 10,
      charityHours: Math.round(charityHours * 10) / 10,
      adjustmentCount,
      totalCost,
      schoolRevenue,
      netBalance: schoolRevenue - totalCost,
    };
  }, [filteredResources, canViewCosts]);

  const schoolSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        schoolId: string;
        schoolName: string;
        coaches: Set<string>;
        paidHours: number;
        charityHours: number;
        totalCost: number;
        schoolRevenue: number;
      }
    >();

    filteredResources.forEach((r) => {
      const row = map.get(r.schoolId) || {
        schoolId: r.schoolId,
        schoolName: schoolNameMap.get(r.schoolId) || '未知学校',
        coaches: new Set<string>(),
        paidHours: 0,
        charityHours: 0,
        totalCost: 0,
        schoolRevenue: 0,
      };
      if (r.coachName) row.coaches.add(r.coachName);
      const h = Number(r.serviceHours) || 0;
      if (r.serviceCategory === '公益课时') row.charityHours += h;
      else row.paidHours += h;
      if (canViewCosts) {
        row.totalCost += (Number(r.coachCost) || 0) + (Number(r.transportCost) || 0) + (Number(r.otherCost) || 0);
        row.schoolRevenue += Number(r.schoolRevenue) || 0;
      }
      map.set(r.schoolId, row);
    });

    return Array.from(map.values()).sort(
      (a, b) => b.paidHours + b.charityHours - (a.paidHours + a.charityHours)
    );
  }, [filteredResources, schoolNameMap, canViewCosts]);

  const openCreateModal = (prefill?: Partial<CampusResourceLog>) => {
    const defaultSchoolId =
      prefill?.schoolId || (schoolFilter !== 'all' ? schoolFilter : activeSchools[0]?.id || '');
    const defaultCoach =
      coaches.find((c) => c.id === prefill?.coachId) || coaches[0];

    setEditingId(null);
    setDraft({
      schoolId: defaultSchoolId,
      teamId: prefill?.teamId || '',
      date: prefill?.date || new Date().toISOString().split('T')[0],
      startTime: prefill?.startTime || '16:00',
      endTime: prefill?.endTime || '17:30',
      coachId: prefill?.coachId || defaultCoach?.id || '',
      coachName: prefill?.coachName || defaultCoach?.name || '',
      serviceCategory: prefill?.serviceCategory || '有偿课时',
      serviceHours: prefill?.serviceHours ?? 1.5,
      durationMinutes: prefill?.durationMinutes ?? 90,
      linkedTrainingId: prefill?.linkedTrainingId || '',
      clubScheduleAdjustment: prefill?.clubScheduleAdjustment || '',
      notes: prefill?.notes || '',
      ...(canViewCosts
        ? {
            coachCost: 0,
            transportCost: 0,
            otherCost: 0,
            schoolRevenue: 0,
          }
        : {}),
    });
    setIsModalOpen(true);
  };

  const openEditModal = (r: CampusResourceLog) => {
    setEditingId(r.id);
    setDraft({
      ...r,
      ...(canViewCosts
        ? {
            coachCost: r.coachCost ?? 0,
            transportCost: r.transportCost ?? 0,
            otherCost: r.otherCost ?? 0,
            schoolRevenue: r.schoolRevenue ?? 0,
          }
        : {}),
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.schoolId) {
      onError('请选择所属合作学校');
      return;
    }
    setSubmitting(true);
    try {
      const selectedCoach = coaches.find((c) => c.id === draft.coachId);
      const payload: Partial<CampusResourceLog> = {
        schoolId: draft.schoolId,
        teamId: draft.teamId || undefined,
        date: draft.date,
        startTime: draft.startTime,
        endTime: draft.endTime,
        coachId: draft.coachId,
        coachName: selectedCoach?.name || draft.coachName || '教练员',
        serviceCategory: draft.serviceCategory === '公益课时' ? '公益课时' : '有偿课时',
        serviceHours: Number(draft.serviceHours) || 0,
        durationMinutes: Number(draft.durationMinutes) || 90,
        linkedTrainingId: draft.linkedTrainingId || undefined,
        clubScheduleAdjustment: draft.clubScheduleAdjustment || '',
        notes: draft.notes || '',
      };

      // Strictly only include cost/revenue fields if authorized
      if (canViewCosts) {
        payload.coachCost = Number(draft.coachCost) || 0;
        payload.transportCost = Number(draft.transportCost) || 0;
        payload.otherCost = Number(draft.otherCost) || 0;
        payload.schoolRevenue = Number(draft.schoolRevenue) || 0;
      }

      if (editingId) {
        await updateCampusResource(token, editingId, payload);
      } else {
        await createCampusResource(token, payload);
      }
      setIsModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || '保存资源投入记录失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleteTarget(null);
    onPatchData?.((prev) => ({
      ...prev,
      resources: prev.resources.filter((item) => item.id !== target.id),
    }));
    try {
      await deleteCampusResource(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err?.message || '删除资源记录失败');
    }
  };

  const scopedTeams = useMemo(
    () => teams.filter((t) => !draft.schoolId || t.schoolId === draft.schoolId),
    [teams, draft.schoolId]
  );

  const scopedTrainings = useMemo(
    () => trainings.filter((t) => !draft.schoolId || t.schoolId === draft.schoolId),
    [trainings, draft.schoolId]
  );

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-gray-900 tracking-tight">教练员资源及项目投入</h2>
          <p className="text-xs text-gray-500 mt-1">
            统计校园服务课时、俱乐部调课与教练跨模块排课冲突检测
          </p>
        </div>
        {canEditCampus && (
          <button
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-bvb-black text-bvb-yellow text-xs font-black rounded-lg hover:bg-gray-900 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            登记服务课时 / 投入
          </button>
        )}
      </div>

      {/* Cost Permissions Notice */}
      {!canViewCosts && (
        <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl flex items-center gap-3 text-xs text-gray-600">
          <ShieldCheck className="w-4 h-4 text-gray-500 shrink-0" />
          <span>
            成本及学校合作收入明细受分级权限保护，仅向俱乐部青训总监/授权管理人员开放；当前视图展示服务课时、时间与调课记录。
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-gray-500 mb-1">合作学校</label>
          <select
            value={schoolFilter}
            onChange={(e) => setSchoolFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold bg-white"
          >
            <option value="all">全部合作学校</option>
            {activeSchools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-gray-500 mb-1">负责教练</label>
          <select
            value={coachFilter}
            onChange={(e) => setCoachFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold bg-white"
          >
            <option value="all">全部教练员</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-gray-500 mb-1">课时属性</label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold bg-white"
          >
            <option value="all">全部类别</option>
            <option value="有偿课时">有偿课时</option>
            <option value="公益课时">公益课时</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-gray-500 mb-1">月份筛选</label>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold bg-white"
          />
        </div>
      </div>

      {/* KPI Row */}
      <div className={`grid grid-cols-2 ${canViewCosts ? 'lg:grid-cols-6' : 'lg:grid-cols-4'} gap-4`}>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500">累计服务总课时</div>
          <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">{summary.totalHours} h</div>
          <div className="text-[11px] text-gray-400 mt-1">有偿 {summary.paidHours}h · 公益 {summary.charityHours}h</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500">有偿 / 公益占比</div>
          <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">
            {summary.totalHours > 0 ? Math.round((summary.paidHours / summary.totalHours) * 100) : 0}%
          </div>
          <div className="text-[11px] text-gray-400 mt-1">有偿课时占比</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500">俱乐部调课记录</div>
          <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">{summary.adjustmentCount} 次</div>
          <div className="text-[11px] text-gray-400 mt-1">因校园任务调整梯队课</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500">排课冲突预警</div>
          <div className={`text-2xl font-black mt-1 tabular-nums ${conflicts.length > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
            {conflicts.length} 条
          </div>
          <div className="text-[11px] text-gray-400 mt-1">对比俱乐部常规梯队课表</div>
        </div>

        {canViewCosts && (
          <>
            <div className="bg-bvb-black text-white rounded-xl p-4">
              <div className="text-[11px] font-bold text-gray-400 flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5 text-bvb-yellow" /> 项目累计支出
              </div>
              <div className="text-2xl font-black text-bvb-yellow mt-1 tabular-nums">
                ¥{summary.totalCost.toLocaleString()}
              </div>
              <div className="text-[11px] text-gray-400 mt-1">教练+交通+其他费用</div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-[11px] font-bold text-gray-500">合作收入 / 净投入</div>
              <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">
                ¥{summary.schoolRevenue.toLocaleString()}
              </div>
              <div className={`text-[11px] font-bold mt-1 ${summary.netBalance >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                净结余：{summary.netBalance >= 0 ? '+' : ''}¥{summary.netBalance.toLocaleString()}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Conflict Detection Panel */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className={`w-4 h-4 ${conflicts.length > 0 ? 'text-amber-500' : 'text-emerald-600'}`} />
            <h3 className="text-sm font-black text-gray-900">校园足球任务与俱乐部训练时间冲突检测</h3>
          </div>
          <span className="text-[11px] font-bold text-gray-400">
            只读校验俱乐部常规课表，不修改梯队排课
          </span>
        </div>
        {conflicts.length === 0 ? (
          <div className="p-5 text-xs text-gray-500">
            当前暂无同日跨模块带队冲突记录。
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {conflicts.map((c) => {
              const linkedTraining = trainings.find((t) => t.id === c.campusSessionId);
              return (
                <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50/40">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-black text-gray-900">
                      <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded">{c.date}</span>
                      <span>{c.coachName}</span>
                    </div>
                    <p className="text-xs text-gray-700">
                      校园任务：<span className="font-bold">{c.campusTitle}</span> ({c.campusTime || '全天'})
                      <span className="mx-2 text-gray-300">|</span>
                      俱乐部训练：<span className="font-bold">{c.clubTeamName} · {c.clubTitle}</span>
                    </p>
                  </div>
                  {canEditCampus && linkedTraining && (
                    <button
                      onClick={() =>
                        openCreateModal({
                          schoolId: linkedTraining.schoolId,
                          teamId: linkedTraining.teamId,
                          date: c.date,
                          coachId: c.coachId,
                          coachName: c.coachName,
                          linkedTrainingId: linkedTraining.id,
                          clubScheduleAdjustment: `协调 ${c.clubTeamName} (${c.clubTitle}) 调课/代课安排`,
                        })
                      }
                      className="px-3 py-1.5 bg-white border border-amber-300 text-amber-800 text-xs font-bold rounded-lg hover:bg-amber-50 shrink-0"
                    >
                      登记俱乐部调课处理
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* School Rollup */}
      {schoolSummaryRows.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-100">
            <h3 className="text-sm font-black text-gray-900">各学校教练资源投入汇总</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-500 font-bold border-b border-gray-100">
                <tr>
                  <th className="py-3 px-4">合作学校</th>
                  <th className="py-3 px-4">参与教练</th>
                  <th className="py-3 px-4 text-right">有偿课时</th>
                  <th className="py-3 px-4 text-right">公益课时</th>
                  <th className="py-3 px-4 text-right">合计课时</th>
                  {canViewCosts && (
                    <>
                      <th className="py-3 px-4 text-right">累计成本支出</th>
                      <th className="py-3 px-4 text-right">学校合作收入</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {schoolSummaryRows.map((row) => (
                  <tr key={row.schoolId} className="hover:bg-gray-50/70">
                    <td className="py-3 px-4 font-bold text-gray-900">{row.schoolName}</td>
                    <td className="py-3 px-4 text-gray-600">{Array.from(row.coaches).join('、') || '-'}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold">{Math.round(row.paidHours * 10) / 10} h</td>
                    <td className="py-3 px-4 text-right tabular-nums text-emerald-700 font-bold">{Math.round(row.charityHours * 10) / 10} h</td>
                    <td className="py-3 px-4 text-right tabular-nums font-black">{Math.round((row.paidHours + row.charityHours) * 10) / 10} h</td>
                    {canViewCosts && (
                      <>
                        <td className="py-3 px-4 text-right tabular-nums text-rose-700 font-bold">¥{row.totalCost.toLocaleString()}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-emerald-700 font-bold">¥{row.schoolRevenue.toLocaleString()}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Resource Logs Table */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
          <h3 className="text-sm font-black text-gray-900">服务课时与调课明细 ({filteredResources.length})</h3>
        </div>
        {filteredResources.length === 0 ? (
          <div className="p-10 text-center text-gray-400 text-xs">
            <Clock className="w-8 h-8 mx-auto mb-2 opacity-40" />
            暂无符合条件的服务投入记录
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-500 font-bold border-b border-gray-100">
                <tr>
                  <th className="py-3 px-4">日期 / 时段</th>
                  <th className="py-3 px-4">学校 / 校队</th>
                  <th className="py-3 px-4">教练员</th>
                  <th className="py-3 px-4">性质 / 课时</th>
                  <th className="py-3 px-4">俱乐部调课及备注</th>
                  {canViewCosts && <th className="py-3 px-4 text-right">成本 / 收入</th>}
                  {canEditCampus && <th className="py-3 px-4 text-right">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredResources.map((r) => {
                  const rowCost =
                    (Number(r.coachCost) || 0) +
                    (Number(r.transportCost) || 0) +
                    (Number(r.otherCost) || 0);
                  return (
                    <tr key={r.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-gray-900 tabular-nums">{r.date}</div>
                        <div className="text-[11px] text-gray-400 tabular-nums">
                          {r.startTime || '--'} - {r.endTime || '--'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-gray-900">{schoolNameMap.get(r.schoolId) || '未知学校'}</div>
                        {r.teamId && (
                          <div className="text-[11px] text-gray-500">{teamNameMap.get(r.teamId) || ''}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-bold text-gray-800">{r.coachName}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold mr-1.5 ${
                            r.serviceCategory === '公益课时'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-gray-100 text-gray-800'
                          }`}
                        >
                          {r.serviceCategory}
                        </span>
                        <span className="font-black text-gray-900 tabular-nums">{r.serviceHours} h</span>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        {r.clubScheduleAdjustment && (
                          <div className="text-amber-700 font-bold mb-0.5">调课：{r.clubScheduleAdjustment}</div>
                        )}
                        <div className="text-gray-500 line-clamp-2">{r.notes || '-'}</div>
                      </td>
                      {canViewCosts && (
                        <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                          <div className="text-rose-700 font-bold">支出 ¥{rowCost.toLocaleString()}</div>
                          <div className="text-emerald-700 text-[11px]">收入 ¥{(Number(r.schoolRevenue) || 0).toLocaleString()}</div>
                        </td>
                      )}
                      {canEditCampus && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openEditModal(r)}
                              className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg"
                              title="编辑"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canViewCosts && (
                              <button
                                onClick={() => setDeleteTarget(r)}
                                className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                                title="删除"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h3 className="text-base font-black text-gray-900">
                {editingId ? '编辑服务课时与资源投入' : '新增校园服务课时记录'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">合作学校 *</label>
                  <select
                    required
                    disabled={Boolean(editingId)}
                    value={draft.schoolId || ''}
                    onChange={(e) => setDraft({ ...draft, schoolId: e.target.value, teamId: '' })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white disabled:bg-gray-50"
                  >
                    <option value="">请选择学校</option>
                    {activeSchools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">关联校队（可选）</label>
                  <select
                    value={draft.teamId || ''}
                    onChange={(e) => setDraft({ ...draft, teamId: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    <option value="">不限具体校队 / 整体项目</option>
                    {scopedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">负责教练 *</label>
                  <select
                    required
                    value={draft.coachId || ''}
                    onChange={(e) => {
                      const c = coaches.find((u) => u.id === e.target.value);
                      setDraft({ ...draft, coachId: e.target.value, coachName: c?.name || '' });
                    }}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    {coaches.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">关联训练计划（可选）</label>
                  <select
                    value={draft.linkedTrainingId || ''}
                    onChange={(e) => setDraft({ ...draft, linkedTrainingId: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    <option value="">不关联</option>
                    {scopedTrainings.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.date} · {t.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">服务日期 *</label>
                  <input
                    type="date"
                    required
                    value={draft.date || ''}
                    onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">开始时间</label>
                    <input
                      type="time"
                      value={draft.startTime || ''}
                      onChange={(e) => setDraft({ ...draft, startTime: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">结束时间</label>
                    <input
                      type="time"
                      value={draft.endTime || ''}
                      onChange={(e) => setDraft({ ...draft, endTime: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">课时性质</label>
                  <select
                    value={draft.serviceCategory || '有偿课时'}
                    onChange={(e) =>
                      setDraft({ ...draft, serviceCategory: e.target.value as '有偿课时' | '公益课时' })
                    }
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    <option value="有偿课时">有偿课时</option>
                    <option value="公益课时">公益课时</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">折算课时 (小时)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      required
                      value={draft.serviceHours ?? 1.5}
                      onChange={(e) => setDraft({ ...draft, serviceHours: Number(e.target.value) })}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">时长 (分钟)</label>
                    <input
                      type="number"
                      min="0"
                      value={draft.durationMinutes ?? 90}
                      onChange={(e) => setDraft({ ...draft, durationMinutes: Number(e.target.value) })}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">因校园任务产生的俱乐部调课记录</label>
                <input
                  type="text"
                  placeholder="例：原俱乐部U10常规训练由李教练代课，或调至周日补课"
                  value={draft.clubScheduleAdjustment || ''}
                  onChange={(e) => setDraft({ ...draft, clubScheduleAdjustment: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              {canViewCosts && (
                <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                  <div className="font-black text-gray-900">成本与合作收入（仅总监可见）</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">教练课时成本 (元)</label>
                      <input
                        type="number"
                        min="0"
                        value={draft.coachCost ?? 0}
                        onChange={(e) => setDraft({ ...draft, coachCost: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">交通费 (元)</label>
                      <input
                        type="number"
                        min="0"
                        value={draft.transportCost ?? 0}
                        onChange={(e) => setDraft({ ...draft, transportCost: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">其他费用 (元)</label>
                      <input
                        type="number"
                        min="0"
                        value={draft.otherCost ?? 0}
                        onChange={(e) => setDraft({ ...draft, otherCost: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">合作收入 (元)</label>
                      <input
                        type="number"
                        min="0"
                        value={draft.schoolRevenue ?? 0}
                        onChange={(e) => setDraft({ ...draft, schoolRevenue: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-gray-700 mb-1">工作备注</label>
                <textarea
                  rows={2}
                  value={draft.notes || ''}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-gray-200 rounded-lg font-bold text-gray-600 hover:bg-gray-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-bvb-black text-bvb-yellow rounded-lg font-black hover:bg-gray-900 disabled:opacity-50"
                >
                  {submitting ? '保存中...' : '确认保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除资源投入记录？</h3>
            <p className="text-xs text-gray-600">
              将永久删除 {deleteTarget.date} · {deleteTarget.coachName} ({deleteTarget.serviceHours}h) 的记录，操作将写入审计日志。
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600"
              >
                取消
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={submitting}
                className="px-4 py-2 bg-red-600 text-white rounded-lg text-xs font-black hover:bg-red-700 disabled:opacity-50"
              >
                {submitting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
