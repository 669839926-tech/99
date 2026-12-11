import React, { useMemo, useState } from 'react';
import {
  Users,
  Plus,
  Edit3,
  Trash2,
  ArrowLeftRight,
  History,
  X,
  Clock,
  Check,
} from 'lucide-react';
import {
  CampusSchool,
  CampusTeam,
  CampusTeamCategory,
  CampusPlayer,
  CampusTrainingType,
  CampusTeamWeeklySlot,
  UserRole,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusTeam,
  updateCampusTeam,
  deleteCampusTeam,
  batchTransferCampusPlayers,
} from '../../services/campusService';
import { CampusPlayerAvatar } from './CampusPlayerAvatar';

interface CampusTeamsManagerProps {
  token: string;
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  coaches: { id: string; name: string; role: UserRole }[];
  canEditCampus: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

const TEAM_CATEGORIES: CampusTeamCategory[] = [
  '男校队',
  '女校队',
  '混合校队',
  '预备队',
  '年级梯队',
  '社团兴趣队',
];

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const TRAINING_TYPES: CampusTrainingType[] = ['社团课', '校队集训', '赛前集训', '教师培训', '公益体验课'];

export const CampusTeamsManager: React.FC<CampusTeamsManagerProps> = ({
  token,
  schools,
  teams,
  players,
  coaches,
  canEditCampus,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTargetTeam, setDeleteTargetTeam] = useState<CampusTeam | null>(null);

  // Team Form State
  const [draft, setDraft] = useState<Partial<CampusTeam>>({
    schoolId: '',
    name: '',
    category: '男校队',
    ageGroup: 'U10',
    gender: '男',
    coachId: '',
    coachName: '',
    teamGoals: '',
    tacticalModel: '',
    stageTrainingFocus: '',
    weeklySchedule: [],
  });

  // Roster adjustment & selection modal
  const [rosterTeam, setRosterTeam] = useState<CampusTeam | null>(null);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [transferTargetTeamId, setTransferTargetTeamId] = useState<string>('');
  const [transferReason, setTransferReason] = useState<string>('');
  const [historyTeam, setHistoryTeam] = useState<CampusTeam | null>(null);

  const visibleTeams = useMemo(() => {
    return teams.filter((t) => {
      if (t.status === 'archived') return false;
      if (schoolFilter !== 'all' && t.schoolId !== schoolFilter) return false;
      return true;
    });
  }, [teams, schoolFilter]);

  const openCreateModal = () => {
    const firstSchool = activeSchools[0];
    const firstCoach = coaches[0];
    setEditingTeamId(null);
    setDraft({
      schoolId: schoolFilter !== 'all' ? schoolFilter : firstSchool?.id || '',
      name: '',
      category: '男校队',
      ageGroup: 'U10',
      gender: '男',
      coachId: firstCoach?.id || '',
      coachName: firstCoach?.name || '',
      teamGoals: '',
      tacticalModel: '',
      stageTrainingFocus: '',
      weeklySchedule: [],
    });
    setIsModalOpen(true);
  };

  const openEditModal = (team: CampusTeam) => {
    setEditingTeamId(team.id);
    setDraft(JSON.parse(JSON.stringify(team)));
    setIsModalOpen(true);
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.schoolId || !draft.name?.trim()) {
      onError('请选择所属学校并填写校队名称');
      return;
    }
    setSubmitting(true);
    try {
      const coach = coaches.find((c) => c.id === draft.coachId);
      const payload = {
        ...draft,
        coachName: coach?.name || draft.coachName || '待定',
      };
      if (editingTeamId) {
        await updateCampusTeam(token, editingTeamId, payload);
      } else {
        await createCampusTeam(token, payload);
      }
      await onRefresh();
      setIsModalOpen(false);
    } catch (err: any) {
      onError(err.message || '保存校队信息失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTeam = (team: CampusTeam) => {
    setDeleteTargetTeam(team);
  };

  const handleConfirmDeleteTeam = async () => {
    const target = deleteTargetTeam;
    if (!target) return;
    setDeleteTargetTeam(null);
    if (selectedTeamId === target.id) setSelectedTeamId(null);
    if (rosterTeam?.id === target.id) setRosterTeam(null);
    if (historyTeam?.id === target.id) setHistoryTeam(null);
    onPatchData?.((prev) => ({
      ...prev,
      teams: prev.teams.filter((t) => t.id !== target.id),
      players: prev.players.map((p) => (p.teamId === target.id ? { ...p, teamId: undefined } : p)),
    }));
    try {
      await deleteCampusTeam(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err.message || '删除校队失败');
    }
  };

  const addWeeklySlot = () => {
    const slot: CampusTeamWeeklySlot = {
      id: `slot-${Date.now()}`,
      dayOfWeek: '周三',
      startTime: '16:00',
      endTime: '17:30',
      location: '学校足球场',
      type: '校队集训',
    };
    setDraft((p) => ({ ...p, weeklySchedule: [...(p.weeklySchedule || []), slot] }));
  };

  const handleRosterTransfer = async () => {
    if (!rosterTeam || selectedCandidateIds.length === 0) return;
    if (
      !window.confirm(
        `确认将选中的 ${selectedCandidateIds.length} 名球员调整至「${
          transferTargetTeamId
            ? teams.find((t) => t.id === transferTargetTeamId)?.name || '目标校队'
            : '学校未分队待选池'
        }」吗？调配记录将记入历史名单。`
      )
    ) {
      return;
    }
    try {
      await batchTransferCampusPlayers(token, {
        playerIds: selectedCandidateIds,
        targetTeamId: transferTargetTeamId || undefined,
        reason: transferReason.trim() || '校队选拔/名单调配',
      });
      setSelectedCandidateIds([]);
      setTransferReason('');
      await onRefresh();
    } catch (err: any) {
      onError(err.message || '球员调配失败');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={schoolFilter}
            onChange={(e) => setSchoolFilter(e.target.value)}
            className="text-xs font-semibold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none"
          >
            <option value="all">全部合作学校</option>
            {activeSchools.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <span className="text-xs text-gray-500 font-mono">共 {visibleTeams.length} 支校队</span>
        </div>

        {canEditCampus && (
          <button
            type="button"
            onClick={openCreateModal}
            disabled={activeSchools.length === 0}
            className="px-4 py-2 bg-bvb-yellow text-bvb-black text-xs font-black rounded-xl hover:brightness-95 flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> 新建校队
          </button>
        )}
      </div>

      {/* Team Cards */}
      {visibleTeams.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center space-y-2">
          <Users className="w-10 h-10 text-gray-300 mx-auto" />
          <p className="text-sm font-bold text-gray-700">暂无校队</p>
          <p className="text-xs text-gray-400">可为每所合作学校独立创建男校队、女校队、预备队或年级梯队。</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleTeams.map((team) => {
            const school = schools.find((s) => s.id === team.schoolId);
            const rosterPlayers = players.filter((p) => p.teamId === team.id && !p.isArchived);
            return (
              <div
                key={team.id}
                className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-black text-gray-900">{team.name}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {school?.name || '合作学校'} · {team.category} · {team.ageGroup} ({team.gender})
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-lg font-black text-bvb-black tabular-nums">{rosterPlayers.length}</div>
                      <div className="text-[10px] text-gray-400">在册人数</div>
                    </div>
                  </div>

                  <div className="text-xs text-gray-600 space-y-1">
                    <div>负责教练：<span className="font-bold text-gray-900">{team.coachName || '未分配'}</span></div>
                    {team.teamGoals && <div>建设目标：{team.teamGoals}</div>}
                    {team.tacticalModel && <div>技战术模型：{team.tacticalModel}</div>}
                    {team.stageTrainingFocus && <div>阶段重点：{team.stageTrainingFocus}</div>}
                  </div>

                  {(team.weeklySchedule || []).length > 0 && (
                    <div className="bg-gray-50 rounded-xl p-3 space-y-1">
                      <div className="text-[11px] font-bold text-gray-700 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-gray-400" /> 每周常规训练安排
                      </div>
                      <div className="space-y-1 text-[11px] text-gray-600">
                        {team.weeklySchedule.map((sl) => (
                          <div key={sl.id}>
                            {sl.dayOfWeek} {sl.startTime}-{sl.endTime} · {sl.type} · {sl.location}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRosterTeam(team);
                        setSelectedCandidateIds([]);
                        setTransferTargetTeamId(team.id);
                      }}
                      className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg flex items-center gap-1 hover:opacity-90"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" /> 选拔与调配
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryTeam(team)}
                      className="px-3 py-1.5 bg-gray-100 text-gray-700 font-bold rounded-lg flex items-center gap-1 hover:bg-gray-200"
                    >
                      <History className="w-3.5 h-3.5" /> 历史名单 ({team.rosterHistory?.length || 0})
                    </button>
                  </div>

                  {canEditCampus && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(team)}
                        className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTeam(team)}
                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Team Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">{editingTeamId ? '编辑校队档案' : '新建校队'}</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTeam} className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">所属学校 *</label>
                  <select
                    required
                    disabled={Boolean(editingTeamId)}
                    value={draft.schoolId || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, schoolId: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2"
                  >
                    <option value="">请选择学校</option>
                    {activeSchools.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">球队名称 *</label>
                  <input
                    required
                    value={draft.name || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="如：男子U10校队 / 三年级预备队"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">球队类别</label>
                  <select
                    value={draft.category || '男校队'}
                    onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value as CampusTeamCategory }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    {TEAM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">年龄组/年级</label>
                  <input
                    value={draft.ageGroup || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, ageGroup: e.target.value }))}
                    placeholder="如 U10 / 五年级"
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">性别组别</label>
                  <select
                    value={draft.gender || '男'}
                    onChange={(e) => setDraft((p) => ({ ...p, gender: e.target.value as any }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="男">男</option>
                    <option value="女">女</option>
                    <option value="混合">混合</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">负责教练</label>
                  <select
                    value={draft.coachId || ''}
                    onChange={(e) => {
                      const c = coaches.find((u) => u.id === e.target.value);
                      setDraft((p) => ({ ...p, coachId: e.target.value, coachName: c?.name || '' }));
                    }}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="">待定</option>
                    {coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">球队建设目标</label>
                <textarea
                  rows={2}
                  value={draft.teamGoals || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, teamGoals: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg p-2.5"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">技战术模型</label>
                  <textarea
                    rows={2}
                    value={draft.tacticalModel || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, tacticalModel: e.target.value }))}
                    placeholder="如：1-3-3-1 控球推进与高位压迫"
                    className="w-full border border-gray-200 rounded-lg p-2.5"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">阶段性训练重点</label>
                  <textarea
                    rows={2}
                    value={draft.stageTrainingFocus || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, stageTrainingFocus: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg p-2.5"
                  />
                </div>
              </div>

              {/* Weekly Schedule */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-gray-800">每周训练安排</span>
                  <button type="button" onClick={addWeeklySlot} className="px-2.5 py-1 bg-bvb-black text-bvb-yellow font-bold rounded-lg">
                    + 添加时段
                  </button>
                </div>
                {(draft.weeklySchedule || []).map((slot, idx) => (
                  <div key={slot.id} className="grid grid-cols-2 md:grid-cols-6 gap-2 items-center bg-white p-2 rounded-lg border border-gray-100">
                    <select
                      value={slot.dayOfWeek}
                      onChange={(e) => {
                        const next = [...(draft.weeklySchedule || [])];
                        next[idx] = { ...next[idx], dayOfWeek: e.target.value };
                        setDraft((p) => ({ ...p, weeklySchedule: next }));
                      }}
                      className="border border-gray-200 rounded px-2 py-1"
                    >
                      {WEEKDAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <input
                      type="time"
                      value={slot.startTime}
                      onChange={(e) => {
                        const next = [...(draft.weeklySchedule || [])];
                        next[idx] = { ...next[idx], startTime: e.target.value };
                        setDraft((p) => ({ ...p, weeklySchedule: next }));
                      }}
                      className="border border-gray-200 rounded px-2 py-1"
                    />
                    <input
                      type="time"
                      value={slot.endTime}
                      onChange={(e) => {
                        const next = [...(draft.weeklySchedule || [])];
                        next[idx] = { ...next[idx], endTime: e.target.value };
                        setDraft((p) => ({ ...p, weeklySchedule: next }));
                      }}
                      className="border border-gray-200 rounded px-2 py-1"
                    />
                    <select
                      value={slot.type}
                      onChange={(e) => {
                        const next = [...(draft.weeklySchedule || [])];
                        next[idx] = { ...next[idx], type: e.target.value as CampusTrainingType };
                        setDraft((p) => ({ ...p, weeklySchedule: next }));
                      }}
                      className="border border-gray-200 rounded px-2 py-1"
                    >
                      {TRAINING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <input
                      value={slot.location}
                      onChange={(e) => {
                        const next = [...(draft.weeklySchedule || [])];
                        next[idx] = { ...next[idx], location: e.target.value };
                        setDraft((p) => ({ ...p, weeklySchedule: next }));
                      }}
                      placeholder="场地"
                      className="border border-gray-200 rounded px-2 py-1"
                    />
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, weeklySchedule: (p.weeklySchedule || []).filter((x) => x.id !== slot.id) }))}
                      className="text-red-500 font-bold"
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600 font-bold rounded-xl hover:bg-gray-100">
                  取消
                </button>
                <button type="submit" disabled={submitting} className="px-5 py-2 bg-bvb-yellow text-bvb-black font-black rounded-xl hover:brightness-95">
                  {submitting ? '保存中...' : '保存校队'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Roster Selection & Transfer Modal */}
      {rosterTeam && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">{rosterTeam.name} · 球员选拔与球队调配</h3>
                <p className="text-[11px] text-gray-400">支持同校校队之间人员调配、选拔入队及移出至待选池</p>
              </div>
              <button type="button" onClick={() => setRosterTeam(null)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              {canEditCampus && (
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 flex flex-wrap items-center gap-2.5">
                  <span className="font-bold text-gray-700">将勾选的 {selectedCandidateIds.length} 名本校球员调配至：</span>
                  <select
                    value={transferTargetTeamId}
                    onChange={(e) => setTransferTargetTeamId(e.target.value)}
                    className="border border-gray-200 rounded-lg px-3 py-1.5 bg-white font-semibold"
                  >
                    <option value="">（移出校队 / 放回待选池）</option>
                    {teams
                      .filter((t) => t.schoolId === rosterTeam.schoolId && t.status !== 'archived')
                      .map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                  </select>
                  <input
                    type="text"
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                    placeholder="调配原因（如：选拔晋升主力队）"
                    className="flex-1 min-w-[160px] border border-gray-200 rounded-lg px-3 py-1.5 bg-white"
                  />
                  <button
                    type="button"
                    disabled={selectedCandidateIds.length === 0}
                    onClick={handleRosterTransfer}
                    className="px-4 py-1.5 bg-bvb-yellow text-bvb-black font-black rounded-lg disabled:opacity-40"
                  >
                    确认调配
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                {players
                  .filter((p) => p.schoolId === rosterTeam.schoolId && !p.isArchived)
                  .map((p) => {
                    const checked = selectedCandidateIds.includes(p.id);
                    const curTeam = teams.find((t) => t.id === p.teamId);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition-colors ${
                          checked ? 'border-bvb-black bg-amber-50/40' : 'border-gray-100 hover:bg-gray-50'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedCandidateIds((prev) =>
                                checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                              )
                            }
                            className="rounded"
                          />
                          <CampusPlayerAvatar
                            avatar={p.avatar}
                            name={p.name}
                            gender={p.gender}
                            sizeClass="w-8 h-8"
                            textClass="text-xs"
                          />
                          <div>
                            <span className="font-bold text-gray-900">{p.name}</span>
                            <span className="text-gray-500 ml-2">{p.gender} · {p.grade}{p.className} · {p.position}</span>
                          </div>
                        </div>
                        <span className={`font-semibold ${p.teamId === rosterTeam.id ? 'text-green-700' : 'text-gray-500'}`}>
                          {p.teamId === rosterTeam.id ? (
                            <span className="inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" /> 本队成员</span>
                          ) : (
                            curTeam?.name || '未分队待选'
                          )}
                        </span>
                      </label>
                    );
                  })}
                {players.filter((p) => p.schoolId === rosterTeam.schoolId && !p.isArchived).length === 0 && (
                  <p className="text-center text-gray-400 py-8">该学校暂无在册校园球员，请先在「校园球员」中添加或导入。</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Historical Roster Modal */}
      {historyTeam && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">{historyTeam.name} · 历史名单与调配记录</h3>
              <button type="button" onClick={() => setHistoryTeam(null)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-2.5 text-xs">
              {(historyTeam.rosterHistory || []).length === 0 ? (
                <p className="text-center text-gray-400 py-8">暂无历史人员调配记录</p>
              ) : (
                historyTeam.rosterHistory.map((h) => (
                  <div key={h.id} className="p-3 bg-gray-50 border border-gray-100 rounded-xl flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-gray-900">
                        {h.playerName} ·{' '}
                        {h.action === 'selected'
                          ? '选拔入队'
                          : h.action === 'transferred_in'
                          ? `从「${h.fromTeamName || '原球队'}」调入`
                          : h.action === 'transferred_out'
                          ? `调出至「${h.toTeamName || '新球队'}」`
                          : '移出名单'}
                      </div>
                      {h.reason && <div className="text-gray-500 mt-0.5">原因：{h.reason}</div>}
                    </div>
                    <div className="text-right font-mono text-[11px] text-gray-400 shrink-0">
                      <div>{h.date}</div>
                      <div>{h.operator}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Delete Team Confirmation Modal */}
      {deleteTargetTeam && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除校队？</h3>
            <p className="text-xs text-gray-600">
              确定要删除校队「{deleteTargetTeam.name}」吗？队内球员将自动移入学校未分队待选池，操作将写入审计日志。
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTargetTeam(null)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTeam}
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
