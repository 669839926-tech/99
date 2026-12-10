import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  Clock,
  MapPin,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  CampusTrainingSession,
  CampusTrainingType,
  CampusPlanScope,
  CampusAttendanceRecord,
  CampusClubConflict,
  UserRole,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusTraining,
  updateCampusTraining,
  deleteCampusTraining,
} from '../../services/campusService';

interface CampusTrainingsManagerProps {
  token: string;
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  trainings: CampusTrainingSession[];
  conflicts: CampusClubConflict[];
  coaches: { id: string; name: string; role: UserRole }[];
  canEditCampus: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

const TRAINING_TYPES: CampusTrainingType[] = [
  '社团课',
  '校队集训',
  '赛前集训',
  '教师培训',
  '公益体验课',
];

const PLAN_SCOPES: { id: CampusPlanScope; label: string }[] = [
  { id: 'session', label: '单节训练课' },
  { id: 'weekly', label: '每周训练计划' },
  { id: 'stage', label: '阶段性训练计划' },
  { id: 'annual', label: '年度训练大纲' },
];

export const CampusTrainingsManager: React.FC<CampusTrainingsManagerProps> = ({
  token,
  schools,
  teams,
  players,
  trainings,
  conflicts,
  coaches,
  canEditCampus,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [calendarMonth, setCalendarMonth] = useState<string>(new Date().toISOString().slice(0, 7));

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<'plan' | 'attendance' | 'log'>('plan');
  const [draft, setDraft] = useState<Partial<CampusTrainingSession>>({});
  const [submitting, setSubmitting] = useState(false);
  const [deleteTargetTraining, setDeleteTargetTraining] = useState<CampusTrainingSession | null>(null);

  const filteredTrainings = useMemo(() => {
    return trainings
      .filter((t) => {
        if (schoolFilter !== 'all' && t.schoolId !== schoolFilter) return false;
        if (teamFilter !== 'all' && t.teamId !== teamFilter) return false;
        if (typeFilter !== 'all' && t.trainingType !== typeFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [trainings, schoolFilter, teamFilter, typeFilter]);

  const conflictSessionIds = useMemo(
    () => new Set(conflicts.map((c) => c.campusSessionId)),
    [conflicts]
  );

  const openCreateModal = () => {
    const firstSchool = schoolFilter !== 'all' ? activeSchools.find((s) => s.id === schoolFilter) : activeSchools[0];
    const firstCoach = coaches[0];
    setEditingId(null);
    setModalTab('plan');
    setDraft({
      schoolId: firstSchool?.id || '',
      teamId: teamFilter !== 'all' ? teamFilter : '',
      title: '',
      trainingType: '校队集训',
      planScope: 'session',
      date: new Date().toISOString().split('T')[0],
      startTime: '16:00',
      endTime: '17:30',
      duration: 90,
      theme: '',
      venue: '学校足球场',
      coachId: firstCoach?.id || '',
      coachName: firstCoach?.name || '',
      lessonPlan: '',
      attendance: [],
      trainingLog: '',
      coachSummary: '',
      nextAdjustment: '',
      status: 'Planned',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (t: CampusTrainingSession, tab: 'plan' | 'attendance' | 'log' = 'plan') => {
    setEditingId(t.id);
    setModalTab(tab);
    setDraft(JSON.parse(JSON.stringify(t)));
    setIsModalOpen(true);
  };

  const modalRosterPlayers = useMemo(() => {
    if (!draft.schoolId) return [];
    return players.filter((p) => {
      if (p.isArchived || p.schoolId !== draft.schoolId) return false;
      if (draft.teamId && p.teamId !== draft.teamId) return false;
      return true;
    });
  }, [players, draft.schoolId, draft.teamId]);

  const setPlayerAttendance = (playerId: string, status: CampusAttendanceRecord['status']) => {
    setDraft((prev) => {
      const list = [...(prev.attendance || [])];
      const idx = list.findIndex((a) => a.playerId === playerId);
      if (idx >= 0) {
        list[idx] = { ...list[idx], status };
      } else {
        list.push({ playerId, status });
      }
      return { ...prev, attendance: list };
    });
  };

  const handleMarkAllPresent = () => {
    setDraft((prev) => ({
      ...prev,
      attendance: modalRosterPlayers.map((p) => ({ playerId: p.id, status: 'Present' as const })),
    }));
  };

  const handleSaveTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.schoolId || !draft.title?.trim()) {
      onError('请选择合作学校并填写训练课标题');
      return;
    }
    setSubmitting(true);
    try {
      const coach = coaches.find((c) => c.id === draft.coachId);
      const payload = {
        ...draft,
        coachName: coach?.name || draft.coachName || '教练员',
      };
      if (editingId) {
        await updateCampusTraining(token, editingId, payload);
      } else {
        await createCampusTraining(token, payload);
      }
      await onRefresh();
      setIsModalOpen(false);
    } catch (err: any) {
      onError(err.message || '保存训练记录失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (t: CampusTrainingSession) => {
    setDeleteTargetTraining(t);
  };

  const handleConfirmDeleteTraining = async () => {
    const target = deleteTargetTraining;
    if (!target) return;
    setDeleteTargetTraining(null);
    if (editingId === target.id) {
      setIsModalOpen(false);
      setEditingId(null);
    }
    onPatchData?.((prev) => ({
      ...prev,
      trainings: prev.trainings.filter((item) => item.id !== target.id),
    }));
    try {
      await deleteCampusTraining(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err.message || '删除训练记录失败');
    }
  };

  const calendarDays = useMemo(() => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (!year || !month) return [];
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const cells: { day: number | null; dateStr: string }[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push({ day: null, dateStr: '' });
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, dateStr: `${calendarMonth}-${dd}` });
    }
    return cells;
  }, [calendarMonth]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={schoolFilter}
            onChange={(e) => {
              setSchoolFilter(e.target.value);
              setTeamFilter('all');
            }}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none"
          >
            <option value="all">全部学校</option>
            {activeSchools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>

          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none"
          >
            <option value="all">全部校队</option>
            {teams
              .filter((t) => t.status !== 'archived' && (schoolFilter === 'all' || t.schoolId === schoolFilter))
              .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none"
          >
            <option value="all">全部训练类型</option>
            {TRAINING_TYPES.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
          </select>

          <div className="flex items-center bg-gray-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1 text-xs font-bold rounded-lg ${viewMode === 'list' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500'}`}
            >
              历史列表
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1 text-xs font-bold rounded-lg ${viewMode === 'calendar' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500'}`}
            >
              训练日历
            </button>
          </div>
        </div>

        {canEditCampus && (
          <button
            type="button"
            onClick={openCreateModal}
            disabled={activeSchools.length === 0}
            className="px-4 py-2 bg-bvb-yellow text-bvb-black text-xs font-black rounded-xl hover:brightness-95 flex items-center gap-1.5 disabled:opacity-40"
          >
            <Plus className="w-4 h-4" /> 新建训练计划/记录
          </button>
        )}
      </div>

      {/* Calendar View */}
      {viewMode === 'calendar' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-gray-900">校园训练月历视图</h3>
            <input
              type="month"
              value={calendarMonth}
              onChange={(e) => setCalendarMonth(e.target.value)}
              className="text-xs font-mono border border-gray-200 rounded-lg px-3 py-1.5"
            />
          </div>
          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-bold text-gray-500">
            {['日', '一', '二', '三', '四', '五', '六'].map((d) => <div key={d}>周{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {calendarDays.map((cell, idx) => {
              if (!cell.day) return <div key={`empty-${idx}`} className="h-24 bg-gray-50/40 rounded-xl" />;
              const dayItems = filteredTrainings.filter((t) => t.date === cell.dateStr);
              return (
                <div key={cell.dateStr} className="min-h-24 border border-gray-100 rounded-xl p-1.5 flex flex-col gap-1 bg-white">
                  <div className="text-[11px] font-mono font-bold text-gray-500 px-1">{cell.day}</div>
                  {dayItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openEditModal(item, 'plan')}
                      className="text-left text-[10px] font-semibold px-1.5 py-1 rounded bg-bvb-yellow/30 hover:bg-bvb-yellow text-gray-900 truncate"
                    >
                      {item.startTime} {item.title}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* List View */}
      {viewMode === 'list' && (
        filteredTrainings.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center space-y-2">
            <CalendarIcon className="w-10 h-10 text-gray-300 mx-auto" />
            <p className="text-sm font-bold text-gray-700">暂无校园训练计划或日志记录</p>
            <p className="text-xs text-gray-400">支持社团课、校队集训、赛前集训、教师培训及公益体验课管理。</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTrainings.map((t) => {
              const school = schools.find((s) => s.id === t.schoolId);
              const team = teams.find((x) => x.id === t.teamId);
              const presentCount = (t.attendance || []).filter((a) => a.status === 'Present').length;
              const hasConflict = conflictSessionIds.has(t.id);
              return (
                <div key={t.id} className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-gray-900">{t.title}</span>
                      <span className="text-[11px] font-semibold text-gray-500">
                        {t.trainingType} · {PLAN_SCOPES.find((p) => p.id === t.planScope)?.label || '单节课'}
                      </span>
                      {hasConflict && (
                        <span className="text-[11px] font-bold text-amber-700 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> 同日与俱乐部训练冲突
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
                      <span>{school?.name || '学校'}{team ? ` · ${team.name}` : ''}</span>
                      <span className="font-mono">{t.date} {t.startTime}-{t.endTime}</span>
                      <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {t.duration} 分钟</span>
                      {t.venue && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {t.venue}</span>}
                      <span>主讲：{t.coachName}</span>
                    </div>
                    {(t.theme || t.coachSummary) && (
                      <div className="text-xs text-gray-500 truncate">
                        {t.theme ? `主题：${t.theme}` : ''} {t.coachSummary ? ` | 总结：${t.coachSummary}` : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                    <button
                      type="button"
                      onClick={() => openEditModal(t, 'attendance')}
                      className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-lg"
                    >
                      出勤 ({presentCount}/{(t.attendance || []).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(t, 'log')}
                      className={`px-3 py-1.5 font-bold rounded-lg flex items-center gap-1 ${
                        t.status === 'Completed' ? 'bg-green-50 text-green-700' : 'bg-bvb-black text-bvb-yellow'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> {t.status === 'Completed' ? '已结课/日志' : '填写日志'}
                    </button>
                    {canEditCampus && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(t, 'plan')}
                          className="p-1.5 text-gray-500 hover:text-gray-900 rounded-lg hover:bg-gray-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(t)}
                          className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Training Detail / Editor Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">{editingId ? '校园训练详情与日志' : '新建校园训练计划'}</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 pt-3 border-b border-gray-200 flex gap-2 bg-gray-50">
              {[
                { id: 'plan', label: '训练计划与教案' },
                { id: 'attendance', label: `球员出勤 (${(draft.attendance || []).filter((a) => a.status === 'Present').length})` },
                { id: 'log', label: '训练日志与调整建议' },
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setModalTab(tb.id as any)}
                  className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors ${
                    modalTab === tb.id ? 'border-bvb-black text-bvb-black' : 'border-transparent text-gray-500'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveTraining} className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              {modalTab === 'plan' && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">合作学校 *</label>
                      <select
                        required
                        disabled={Boolean(editingId)}
                        value={draft.schoolId || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, schoolId: e.target.value, teamId: '' }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      >
                        <option value="">请选择学校</option>
                        {activeSchools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">对应校队（社团/全校可留空）</label>
                      <select
                        value={draft.teamId || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, teamId: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      >
                        <option value="">全校社团/教师/公开课</option>
                        {teams
                          .filter((t) => t.schoolId === draft.schoolId && t.status !== 'archived')
                          .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">计划层级</label>
                      <select
                        value={draft.planScope || 'session'}
                        onChange={(e) => setDraft((p) => ({ ...p, planScope: e.target.value as CampusPlanScope }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      >
                        {PLAN_SCOPES.map((sc) => <option key={sc.id} value={sc.id}>{sc.label}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="md:col-span-2">
                      <label className="block font-bold text-gray-700 mb-1">训练名称 / 课程标题 *</label>
                      <input
                        required
                        value={draft.title || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                        placeholder="如：三年级校园社团第6课：传接球基础"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">训练类型</label>
                      <select
                        value={draft.trainingType || '校队集训'}
                        onChange={(e) => setDraft((p) => ({ ...p, trainingType: e.target.value as CampusTrainingType }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      >
                        {TRAINING_TYPES.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">日期</label>
                      <input
                        type="date"
                        value={draft.date || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, date: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">开始</label>
                      <input
                        type="time"
                        value={draft.startTime || '16:00'}
                        onChange={(e) => setDraft((p) => ({ ...p, startTime: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">结束</label>
                      <input
                        type="time"
                        value={draft.endTime || '17:30'}
                        onChange={(e) => setDraft((p) => ({ ...p, endTime: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">时长(分)</label>
                      <input
                        type="number"
                        value={draft.duration ?? 90}
                        onChange={(e) => setDraft((p) => ({ ...p, duration: Number(e.target.value) }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">负责教练</label>
                      <select
                        value={draft.coachId || ''}
                        onChange={(e) => {
                          const c = coaches.find((u) => u.id === e.target.value);
                          setDraft((p) => ({ ...p, coachId: e.target.value, coachName: c?.name || '' }));
                        }}
                        className="w-full border border-gray-200 rounded-lg px-2 py-2"
                      >
                        <option value="">待定</option>
                        {coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">训练主题</label>
                      <input
                        value={draft.theme || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, theme: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">训练场地</label>
                      <input
                        value={draft.venue || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, venue: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">训练教案设计</label>
                    <textarea
                      rows={4}
                      value={draft.lessonPlan || ''}
                      onChange={(e) => setDraft((p) => ({ ...p, lessonPlan: e.target.value }))}
                      placeholder="分阶段写明热身、技术演练、对抗游戏与组织要点..."
                      className="w-full border border-gray-200 rounded-lg p-3"
                    />
                  </div>
                </>
              )}

              {modalTab === 'attendance' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-800">校园球员出勤打卡（共 {modalRosterPlayers.length} 名可选球员）</span>
                    {canEditCampus && modalRosterPlayers.length > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllPresent}
                        className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg"
                      >
                        全部标记实到
                      </button>
                    )}
                  </div>
                  {modalRosterPlayers.length === 0 ? (
                    <p className="text-center text-gray-400 py-8">所选学校/校队暂无球员档案</p>
                  ) : (
                    <div className="space-y-1.5">
                      {modalRosterPlayers.map((p) => {
                        const rec = (draft.attendance || []).find((a) => a.playerId === p.id);
                        const status = rec?.status || 'Absent';
                        return (
                          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 border border-gray-100 rounded-xl">
                            <div>
                              <span className="font-bold text-gray-900">{p.name}</span>
                              <span className="text-gray-500 ml-2">{p.grade}{p.className} · {p.position}</span>
                            </div>
                            <div className="flex gap-1">
                              {[
                                { s: 'Present', label: '实到' },
                                { s: 'Leave', label: '请假' },
                                { s: 'Injury', label: '伤停' },
                                { s: 'Absent', label: '缺席' },
                              ].map((opt) => (
                                <button
                                  key={opt.s}
                                  type="button"
                                  disabled={!canEditCampus}
                                  onClick={() => setPlayerAttendance(p.id, opt.s as any)}
                                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                                    status === opt.s
                                      ? opt.s === 'Present'
                                        ? 'bg-green-600 text-white'
                                        : opt.s === 'Leave'
                                        ? 'bg-amber-500 text-white'
                                        : opt.s === 'Injury'
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-gray-700 text-white'
                                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {modalTab === 'log' && (
                <div className="space-y-3">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">执行状态</label>
                    <select
                      value={draft.status || 'Planned'}
                      onChange={(e) => setDraft((p) => ({ ...p, status: e.target.value as any }))}
                      className="border border-gray-200 rounded-lg px-3 py-2"
                    >
                      <option value="Planned">计划中</option>
                      <option value="Completed">已完成</option>
                      <option value="Cancelled">已取消</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">训练执行日志</label>
                    <textarea
                      rows={3}
                      value={draft.trainingLog || ''}
                      onChange={(e) => setDraft((p) => ({ ...p, trainingLog: e.target.value }))}
                      placeholder="记录课堂实施情况、分组表现、场地衔接情况..."
                      className="w-full border border-gray-200 rounded-lg p-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">教练总结</label>
                    <textarea
                      rows={2}
                      value={draft.coachSummary || ''}
                      onChange={(e) => setDraft((p) => ({ ...p, coachSummary: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg p-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">后续训练调整建议</label>
                    <textarea
                      rows={2}
                      value={draft.nextAdjustment || ''}
                      onChange={(e) => setDraft((p) => ({ ...p, nextAdjustment: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg p-3"
                    />
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600 font-bold rounded-xl hover:bg-gray-100">
                  取消
                </button>
                {canEditCampus && (
                  <button type="submit" disabled={submitting} className="px-5 py-2 bg-bvb-yellow text-bvb-black font-black rounded-xl hover:brightness-95">
                    {submitting ? '保存中...' : '保存训练记录'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Training Confirmation Modal */}
      {deleteTargetTraining && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除校园训练记录？</h3>
            <p className="text-xs text-gray-600">
              确定要永久删除「{deleteTargetTraining.title}」（{deleteTargetTraining.date}）吗？操作将写入审计日志。
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTargetTraining(null)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTraining}
                className="px-4 py-2 bg-red-600 text-white rounded-lg text-xs font-black hover:bg-red-700"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
