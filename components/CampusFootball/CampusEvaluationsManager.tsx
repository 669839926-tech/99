import React, { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Plus,
  Edit3,
  Trash2,
  Printer,
  Download,
  RefreshCw,
  Eye,
  X,
  CheckCircle2,
} from 'lucide-react';
import {
  CampusSchool,
  CampusEvaluationReport,
  CampusEvaluationStatsSnapshot,
  CampusBootstrapResponse,
} from '../../types';
import {
  fetchEvaluationSnapshot,
  createCampusEvaluation,
  updateCampusEvaluation,
  deleteCampusEvaluation,
} from '../../services/campusService';
import { exportToPDF } from '../../services/pdfService';

interface CampusEvaluationsManagerProps {
  token: string;
  schools: CampusSchool[];
  evaluations: CampusEvaluationReport[];
  canViewCosts: boolean;
  canEditCampus: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

const EMPTY_SNAPSHOT: CampusEvaluationStatsSnapshot = {
  teamCount: 0,
  playerCount: 0,
  trainingCount: 0,
  completedTrainings: 0,
  avgAttendanceRate: 0,
  matchCount: 0,
  completedMatches: 0,
  charityCount: 0,
  totalServiceHours: 0,
};

export const CampusEvaluationsManager: React.FC<CampusEvaluationsManagerProps> = ({
  token,
  schools,
  evaluations,
  canViewCosts,
  canEditCampus,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const schoolNameMap = useMemo(() => new Map(schools.map((s) => [s.id, s.name])), [schools]);

  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<CampusEvaluationReport>>({});
  const [snapshotLoading, setSnapshotLoading] = useState(false);

  const [previewReport, setPreviewReport] = useState<CampusEvaluationReport | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CampusEvaluationReport | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredEvaluations = useMemo(() => {
    return evaluations
      .filter((e) => {
        if (schoolFilter !== 'all' && e.schoolId !== schoolFilter) return false;
        if (periodFilter !== 'all' && e.periodType !== periodFilter) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [evaluations, schoolFilter, periodFilter]);

  const loadLiveSnapshot = async (schoolId: string, startDate: string, endDate: string) => {
    if (!schoolId) return;
    setSnapshotLoading(true);
    try {
      const snap = await fetchEvaluationSnapshot(token, schoolId, startDate, endDate);
      setDraft((prev) => ({ ...prev, statsSnapshot: snap }));
    } catch (err: any) {
      onError(err?.message || '拉取真实业务统计失败');
    } finally {
      setSnapshotLoading(false);
    }
  };

  const openCreateModal = async () => {
    const firstSchoolId =
      schoolFilter !== 'all' ? schoolFilter : activeSchools[0]?.id || '';
    const today = new Date();
    const startOfMonth = `${today.toISOString().slice(0, 7)}-01`;
    const todayStr = today.toISOString().split('T')[0];
    const schoolName = schoolNameMap.get(firstSchoolId) || '';

    setEditingId(null);
    setDraft({
      schoolId: firstSchoolId,
      periodType: '月度',
      periodLabel: `${today.getFullYear()}年${today.getMonth() + 1}月`,
      startDate: startOfMonth,
      endDate: todayStr,
      title: schoolName ? `${schoolName} · 校园足球阶段建设评估汇报` : '校园足球阶段建设评估汇报',
      statsSnapshot: EMPTY_SNAPSHOT,
      teamBuildingProgress: '',
      attendanceAndQuality: '',
      technicalDevelopment: '',
      tacticalPerformance: '',
      matchAchievements: '',
      coachResourceInput: '',
      existingProblems: '',
      nextStageWorkPlan: '',
      status: 'Draft',
    });
    setIsModalOpen(true);

    if (firstSchoolId) {
      await loadLiveSnapshot(firstSchoolId, startOfMonth, todayStr);
    }
  };

  const openEditModal = (ev: CampusEvaluationReport) => {
    setEditingId(ev.id);
    setDraft(JSON.parse(JSON.stringify(ev)));
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.schoolId || !draft.title) {
      onError('请选择合作学校并填写汇报标题');
      return;
    }
    setSubmitting(true);
    try {
      if (editingId) {
        await updateCampusEvaluation(token, editingId, draft);
      } else {
        await createCampusEvaluation(token, draft);
      }
      setIsModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || '保存阶段评估汇报失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleteTarget(null);
    if (previewReport?.id === target.id) {
      setPreviewReport(null);
    }
    onPatchData?.((prev) => ({
      ...prev,
      evaluations: prev.evaluations.filter((item) => item.id !== target.id),
    }));
    try {
      await deleteCampusEvaluation(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err?.message || '删除评估汇报失败');
    }
  };

  const handleExportPdf = async () => {
    if (!previewReport) return;
    setExportingPdf(true);
    try {
      const safeName = `${schoolNameMap.get(previewReport.schoolId) || '校园足球'}_${previewReport.periodLabel}_工作汇报`;
      await exportToPDF('campus-eval-print-area', safeName);
    } catch (err: any) {
      onError(err?.message || 'PDF导出失败');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-gray-900 tracking-tight">阶段性评估及工作汇报</h2>
          <p className="text-xs text-gray-500 mt-1">
            基于真实档案数据生成月度、季度、学期工作汇报，支持在线编辑、打印与 PDF 导出
          </p>
        </div>
        {canEditCampus && (
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-bvb-black text-bvb-yellow text-xs font-black rounded-lg hover:bg-gray-900 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            生成阶段工作汇报
          </button>
        )}
      </div>

      {/* Anti-fabrication / Multi-dimensional principle banner */}
      <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl flex items-start gap-3">
        <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 leading-relaxed">
          <span className="font-black">多维育人评估规范：</span>
          工作汇报统计基数均由后端实时汇总校队、出勤、比赛及课时真实记录（不虚构未录入数据），且严禁以比赛胜负作为评价校园建设成果的唯一指标。
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          <label className="block text-[11px] font-bold text-gray-500 mb-1">评估周期</label>
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold bg-white"
          >
            <option value="all">全部周期</option>
            <option value="月度">月度评估</option>
            <option value="季度">季度评估</option>
            <option value="学期">学期评估</option>
          </select>
        </div>
      </div>

      {/* Evaluation Cards */}
      {filteredEvaluations.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center text-gray-400 text-xs">
          <ClipboardCheck className="w-10 h-10 mx-auto mb-3 opacity-40" />
          暂无阶段性建设评估报告，点击上方「生成阶段工作汇报」即可根据真实数据生成。
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredEvaluations.map((ev) => (
            <div key={ev.id} className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-gray-300 transition-colors">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[11px] font-bold text-gray-500 mb-1">
                      <span className="px-2 py-0.5 bg-bvb-black text-bvb-yellow rounded">{ev.periodType}</span>
                      <span>{ev.periodLabel}</span>
                      <span>·</span>
                      <span>{schoolNameMap.get(ev.schoolId) || '合作学校'}</span>
                    </div>
                    <h3 className="text-base font-black text-gray-900">{ev.title}</h3>
                    <div className="text-[11px] text-gray-400 mt-1 tabular-nums">
                      统计区间：{ev.startDate} 至 {ev.endDate} · 编写人：{ev.authorName}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                      ev.status === 'Finalized'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {ev.status === 'Finalized' ? '已定稿' : '草稿'}
                  </span>
                </div>

                {/* Real stats snapshot strip */}
                <div className="grid grid-cols-4 gap-2 mt-4 p-3 bg-gray-50 rounded-lg text-center">
                  <div>
                    <div className="text-[10px] text-gray-500 font-bold">校队 / 球员</div>
                    <div className="text-xs font-black text-gray-900 mt-0.5 tabular-nums">
                      {ev.statsSnapshot?.teamCount || 0} 队 / {ev.statsSnapshot?.playerCount || 0} 人
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 font-bold">完成训练 / 出勤</div>
                    <div className="text-xs font-black text-gray-900 mt-0.5 tabular-nums">
                      {ev.statsSnapshot?.completedTrainings || 0} 节 · {ev.statsSnapshot?.avgAttendanceRate || 0}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 font-bold">服务课时</div>
                    <div className="text-xs font-black text-gray-900 mt-0.5 tabular-nums">
                      {ev.statsSnapshot?.totalServiceHours || 0} h
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 font-bold">赛事 / 公益</div>
                    <div className="text-xs font-black text-gray-900 mt-0.5 tabular-nums">
                      {ev.statsSnapshot?.completedMatches || 0} 场 / {ev.statsSnapshot?.charityCount || 0} 次
                    </div>
                  </div>
                </div>

                {ev.nextStageWorkPlan && (
                  <p className="text-xs text-gray-600 mt-3 line-clamp-2">
                    <span className="font-bold text-gray-800">下阶段计划：</span>
                    {ev.nextStageWorkPlan}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                <button
                  onClick={() => setPreviewReport(ev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-bold rounded-lg hover:bg-black"
                >
                  <Eye className="w-3.5 h-3.5" />
                  预览 / 打印 / 导出PDF
                </button>
                {canEditCampus && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditModal(ev)}
                      className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg"
                      title="编辑"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(ev)}
                      className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      title="删除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h3 className="text-base font-black text-gray-900">
                {editingId ? '编辑阶段评估与工作汇报' : '创建阶段评估与工作汇报'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">合作学校 *</label>
                  <select
                    required
                    disabled={Boolean(editingId)}
                    value={draft.schoolId || ''}
                    onChange={(e) => {
                      const sid = e.target.value;
                      setDraft({ ...draft, schoolId: sid });
                      if (sid) loadLiveSnapshot(sid, draft.startDate || '', draft.endDate || '');
                    }}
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
                  <label className="block font-bold text-gray-700 mb-1">评估类型</label>
                  <select
                    value={draft.periodType || '月度'}
                    onChange={(e) =>
                      setDraft({ ...draft, periodType: e.target.value as '月度' | '季度' | '学期' })
                    }
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    <option value="月度">月度评估</option>
                    <option value="季度">季度评估</option>
                    <option value="学期">学期评估</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">周期名称 *</label>
                  <input
                    type="text"
                    required
                    placeholder="如：2026年春季学期"
                    value={draft.periodLabel || ''}
                    onChange={(e) => setDraft({ ...draft, periodLabel: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">开始日期</label>
                  <input
                    type="date"
                    value={draft.startDate || ''}
                    onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">结束日期</label>
                  <input
                    type="date"
                    value={draft.endDate || ''}
                    onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">报告状态</label>
                  <select
                    value={draft.status || 'Draft'}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value as 'Draft' | 'Finalized' })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    <option value="Draft">草稿</option>
                    <option value="Finalized">正式定稿</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">汇报标题 *</label>
                <input
                  type="text"
                  required
                  value={draft.title || ''}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                />
              </div>

              {/* Real Database Stats Snapshot */}
              <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-black text-gray-900">真实业务数据核验快照（系统实时汇总）</div>
                    <div className="text-[11px] text-gray-500">提交保存时后端亦会重新校验真实统计，确保报告内容真实可信</div>
                  </div>
                  <button
                    type="button"
                    disabled={snapshotLoading || !draft.schoolId}
                    onClick={() =>
                      draft.schoolId &&
                      loadLiveSnapshot(draft.schoolId, draft.startDate || '', draft.endDate || '')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-300 rounded-lg font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${snapshotLoading ? 'animate-spin' : ''}`} />
                    刷新统计数据
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {[
                    { label: '在建校队', val: `${draft.statsSnapshot?.teamCount ?? 0} 支` },
                    { label: '在籍校园球员', val: `${draft.statsSnapshot?.playerCount ?? 0} 人` },
                    {
                      label: '训练完成/计划',
                      val: `${draft.statsSnapshot?.completedTrainings ?? 0} / ${draft.statsSnapshot?.trainingCount ?? 0}`,
                    },
                    { label: '平均出勤率', val: `${draft.statsSnapshot?.avgAttendanceRate ?? 0}%` },
                    {
                      label: '赛事 / 公益 / 课时',
                      val: `${draft.statsSnapshot?.completedMatches ?? 0}赛 · ${draft.statsSnapshot?.charityCount ?? 0}公益 · ${draft.statsSnapshot?.totalServiceHours ?? 0}h`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="bg-white border border-gray-200 rounded-lg p-2.5 text-center">
                      <div className="text-[10px] font-bold text-gray-400">{item.label}</div>
                      <div className="text-xs font-black text-gray-900 mt-0.5 tabular-nums">{item.val}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 8 Dimensions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">1. 校队组建及建设进度</label>
                  <textarea
                    rows={3}
                    value={draft.teamBuildingProgress || ''}
                    onChange={(e) => setDraft({ ...draft, teamBuildingProgress: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">2. 球员出勤及训练质量</label>
                  <textarea
                    rows={3}
                    value={draft.attendanceAndQuality || ''}
                    onChange={(e) => setDraft({ ...draft, attendanceAndQuality: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">3. 球员技术能力发展</label>
                  <textarea
                    rows={3}
                    value={draft.technicalDevelopment || ''}
                    onChange={(e) => setDraft({ ...draft, technicalDevelopment: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">4. 球队技战术表现</label>
                  <textarea
                    rows={3}
                    value={draft.tacticalPerformance || ''}
                    onChange={(e) => setDraft({ ...draft, tacticalPerformance: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">5. 阶段性比赛成果（综合育人与赛事表现）</label>
                  <textarea
                    rows={3}
                    value={draft.matchAchievements || ''}
                    onChange={(e) => setDraft({ ...draft, matchAchievements: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    6. 教练员服务及资源投入 {!canViewCosts ? '（仅描述课时与排班）' : ''}
                  </label>
                  <textarea
                    rows={3}
                    value={draft.coachResourceInput || ''}
                    onChange={(e) => setDraft({ ...draft, coachResourceInput: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">7. 项目存在的问题</label>
                  <textarea
                    rows={3}
                    value={draft.existingProblems || ''}
                    onChange={(e) => setDraft({ ...draft, existingProblems: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">8. 下一阶段工作计划</label>
                  <textarea
                    rows={3}
                    value={draft.nextStageWorkPlan || ''}
                    onChange={(e) => setDraft({ ...draft, nextStageWorkPlan: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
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
                  {submitting ? '保存中...' : '保存工作汇报'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Preview / Print / Export PDF Modal */}
      {previewReport && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-gray-100 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Toolbar */}
            <div className="px-6 py-3.5 bg-bvb-black text-white flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
              <div className="text-sm font-black text-bvb-yellow">汇报预览与导出</div>
              <div className="flex items-center gap-2">
                {canEditCampus && (
                  <button
                    onClick={() => {
                      const target = previewReport;
                      setPreviewReport(null);
                      openEditModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-bold"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> 编辑内容
                  </button>
                )}
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-bold"
                >
                  <Printer className="w-3.5 h-3.5" /> 打印
                </button>
                <button
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-bvb-yellow text-bvb-black rounded-lg text-xs font-black hover:bg-yellow-400 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingPdf ? '生成PDF中...' : '导出 PDF'}
                </button>
                <button
                  onClick={() => setPreviewReport(null)}
                  className="p-1.5 text-gray-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Area */}
            <div className="overflow-y-auto p-6">
              <div id="campus-eval-print-area" className="bg-white p-8 rounded-xl shadow-sm space-y-6 text-gray-900">
                <div className="border-b-2 border-bvb-black pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <div className="text-[11px] font-black tracking-widest uppercase text-amber-600">
                      顽石之光足球俱乐部 · 校园足球共建专项汇报
                    </div>
                    <h1 className="text-2xl font-black text-gray-900 mt-1">{previewReport.title}</h1>
                    <div className="text-xs text-gray-600 mt-2 space-x-3">
                      <span>合作学校：{schoolNameMap.get(previewReport.schoolId) || '合作学校'}</span>
                      <span>·</span>
                      <span>周期：{previewReport.periodType} ({previewReport.periodLabel})</span>
                      <span>·</span>
                      <span>统计时段：{previewReport.startDate} ~ {previewReport.endDate}</span>
                    </div>
                  </div>
                  <div className="text-right text-xs text-gray-500">
                    <div>汇报人：{previewReport.authorName}</div>
                    <div>状态：{previewReport.status === 'Finalized' ? '正式定稿' : '阶段草稿'}</div>
                  </div>
                </div>

                {/* Snapshot table */}
                <div>
                  <h2 className="text-sm font-black text-gray-900 mb-3">一、阶段客观建设数据汇总（系统实录）</h2>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {[
                      { label: '在建校队', value: `${previewReport.statsSnapshot?.teamCount || 0} 支` },
                      { label: '校队球员', value: `${previewReport.statsSnapshot?.playerCount || 0} 人` },
                      { label: '计划/完成训练', value: `${previewReport.statsSnapshot?.completedTrainings || 0}/${previewReport.statsSnapshot?.trainingCount || 0}` },
                      { label: '平均出勤率', value: `${previewReport.statsSnapshot?.avgAttendanceRate || 0}%` },
                      { label: '完成比赛场次', value: `${previewReport.statsSnapshot?.completedMatches || 0} 场` },
                      { label: '服务课时', value: `${previewReport.statsSnapshot?.totalServiceHours || 0} h` },
                    ].map((s) => (
                      <div key={s.label} className="border border-gray-200 rounded-lg p-3 text-center">
                        <div className="text-[10px] font-bold text-gray-500">{s.label}</div>
                        <div className="text-sm font-black text-gray-900 mt-1 tabular-nums">{s.value}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Qualitative sections */}
                <div>
                  <h2 className="text-sm font-black text-gray-900 mb-3">二、多维建设评估与工作复盘</h2>
                  <div className="grid grid-cols-1 gap-3 text-xs">
                    {[
                      { title: '1. 校队组建及建设进度', text: previewReport.teamBuildingProgress },
                      { title: '2. 球员出勤及训练质量', text: previewReport.attendanceAndQuality },
                      { title: '3. 球员技术能力发展', text: previewReport.technicalDevelopment },
                      { title: '4. 球队技战术表现', text: previewReport.tacticalPerformance },
                      { title: '5. 阶段性比赛成果', text: previewReport.matchAchievements },
                      { title: '6. 教练员服务及资源投入', text: previewReport.coachResourceInput },
                      { title: '7. 项目存在的问题', text: previewReport.existingProblems },
                      { title: '8. 下一阶段工作计划', text: previewReport.nextStageWorkPlan },
                    ].map((sec) => (
                      <div key={sec.title} className="border border-gray-200 rounded-lg p-3.5">
                        <div className="font-black text-gray-900 mb-1">{sec.title}</div>
                        <div className="text-gray-700 whitespace-pre-wrap leading-relaxed">
                          {sec.text || '（本周期暂未补充文字记录）'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除阶段工作汇报？</h3>
            <p className="text-xs text-gray-600">
              将永久删除「{deleteTarget.title}」，操作会记入审计日志。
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
