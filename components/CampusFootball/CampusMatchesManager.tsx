import React, { useMemo, useState } from 'react';
import {
  Trophy,
  Plus,
  Edit3,
  Trash2,
  X,
  Calendar,
  MapPin,
} from 'lucide-react';
import {
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  CampusMatch,
  CampusMatchPlayerPerf,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusMatch,
  updateCampusMatch,
  deleteCampusMatch,
} from '../../services/campusService';

interface CampusMatchesManagerProps {
  token: string;
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  matches: CampusMatch[];
  canEditCampus: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

export const CampusMatchesManager: React.FC<CampusMatchesManagerProps> = ({
  token,
  schools,
  teams,
  players,
  matches,
  canEditCampus,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [teamFilter, setTeamFilter] = useState<string>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<'basic' | 'lineup' | 'review'>('basic');
  const [draft, setDraft] = useState<Partial<CampusMatch>>({});
  const [adjMinute, setAdjMinute] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleteTargetMatch, setDeleteTargetMatch] = useState<CampusMatch | null>(null);

  const filteredMatches = useMemo(() => {
    return matches
      .filter((m) => {
        if (schoolFilter !== 'all' && m.schoolId !== schoolFilter) return false;
        if (teamFilter !== 'all' && m.teamId !== teamFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [matches, schoolFilter, teamFilter]);

  const statsSummary = useMemo(() => {
    const completed = filteredMatches.filter((m) => m.status === 'Completed');
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let goalsFor = 0;
    let goalsAgainst = 0;
    completed.forEach((m) => {
      const gf = Number(m.ourScore);
      const ga = Number(m.opponentScore);
      if (!isNaN(gf) && !isNaN(ga)) {
        goalsFor += gf;
        goalsAgainst += ga;
        if (gf > ga) wins++;
        else if (gf === ga) draws++;
        else losses++;
      }
    });
    return { total: filteredMatches.length, completed: completed.length, wins, draws, losses, goalsFor, goalsAgainst };
  }, [filteredMatches]);

  const openCreateModal = () => {
    const firstSchool = schoolFilter !== 'all' ? activeSchools.find((s) => s.id === schoolFilter) : activeSchools[0];
    const firstTeam = teams.find((t) => t.schoolId === firstSchool?.id && t.status !== 'archived');
    setEditingId(null);
    setModalTab('basic');
    setDraft({
      schoolId: firstSchool?.id || '',
      teamId: firstTeam?.id || '',
      competitionName: '',
      competitionType: '校际交流赛',
      title: '',
      date: new Date().toISOString().split('T')[0],
      time: '15:00',
      venue: '',
      opponent: '',
      rosterPlayerIds: [],
      startingLineupIds: [],
      substituteIds: [],
      formation: '1-3-3-1',
      tacticalPlan: '',
      status: 'Upcoming',
      playerPerformances: [],
      inGameAdjustments: [],
      postMatchReview: '',
      nextStagePlan: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (m: CampusMatch) => {
    setEditingId(m.id);
    setModalTab('basic');
    setDraft(JSON.parse(JSON.stringify(m)));
    setIsModalOpen(true);
  };

  const teamRoster = useMemo(() => {
    if (!draft.schoolId) return [];
    return players.filter((p) => !p.isArchived && p.schoolId === draft.schoolId && (!draft.teamId || p.teamId === draft.teamId));
  }, [players, draft.schoolId, draft.teamId]);

  const toggleLineupRole = (playerId: string, role: 'starter' | 'sub' | 'none') => {
    setDraft((prev) => {
      const starters = new Set(prev.startingLineupIds || []);
      const subs = new Set(prev.substituteIds || []);
      const roster = new Set(prev.rosterPlayerIds || []);
      starters.delete(playerId);
      subs.delete(playerId);
      if (role === 'starter') {
        starters.add(playerId);
        roster.add(playerId);
      } else if (role === 'sub') {
        subs.add(playerId);
        roster.add(playerId);
      } else {
        roster.delete(playerId);
      }
      return {
        ...prev,
        rosterPlayerIds: Array.from(roster),
        startingLineupIds: Array.from(starters),
        substituteIds: Array.from(subs),
      };
    });
  };

  const upsertPerf = (playerId: string, patch: Partial<CampusMatchPlayerPerf>) => {
    setDraft((prev) => {
      const perfs = [...(prev.playerPerformances || [])];
      const idx = perfs.findIndex((x) => x.playerId === playerId);
      if (idx >= 0) {
        perfs[idx] = { ...perfs[idx], ...patch };
      } else {
        perfs.push({ playerId, minutesPlayed: 40, goals: 0, assists: 0, rating: 7, comment: '', ...patch });
      }
      return { ...prev, playerPerformances: perfs };
    });
  };

  const handleSaveMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.schoolId || !draft.opponent?.trim()) {
      onError('请选择合作学校并填写对手名称');
      return;
    }
    setSubmitting(true);
    try {
      const computedResult =
        draft.ourScore !== undefined && draft.opponentScore !== undefined && String(draft.ourScore) !== '' && String(draft.opponentScore) !== ''
          ? `${draft.ourScore}:${draft.opponentScore}`
          : draft.resultText;
      const payload = {
        ...draft,
        title: draft.title?.trim() || `${draft.competitionName || '校园比赛'} vs ${draft.opponent}`,
        resultText: computedResult,
      };
      if (editingId) {
        await updateCampusMatch(token, editingId, payload);
      } else {
        await createCampusMatch(token, payload);
      }
      await onRefresh();
      setIsModalOpen(false);
    } catch (err: any) {
      onError(err.message || '保存校园比赛失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMatch = (m: CampusMatch) => {
    setDeleteTargetMatch(m);
  };

  const handleConfirmDeleteMatch = async () => {
    const target = deleteTargetMatch;
    if (!target) return;
    setDeleteTargetMatch(null);
    if (editingId === target.id) {
      setIsModalOpen(false);
      setEditingId(null);
    }
    onPatchData?.((prev) => ({
      ...prev,
      matches: prev.matches.filter((item) => item.id !== target.id),
    }));
    try {
      await deleteCampusMatch(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err.message || '删除校园比赛失败');
    }
  };

  return (
    <div className="space-y-5">
      {/* Independent Stats Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: '校园比赛总场次', val: statsSummary.total },
          { label: '已完赛场次', val: statsSummary.completed },
          { label: '胜 / 平 / 负', val: `${statsSummary.wins} / ${statsSummary.draws} / ${statsSummary.losses}` },
          { label: '总进球 / 失球', val: `${statsSummary.goalsFor} / ${statsSummary.goalsAgainst}` },
          { label: '数据口径', val: '独立校园赛事库' },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-gray-200 rounded-xl p-3.5">
            <div className="text-[11px] font-semibold text-gray-500">{k.label}</div>
            <div className="text-base font-black text-gray-900 font-mono tabular-nums mt-1">{k.val}</div>
          </div>
        ))}
      </div>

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
        </div>

        {canEditCampus && (
          <button
            type="button"
            onClick={openCreateModal}
            disabled={activeSchools.length === 0}
            className="px-4 py-2 bg-bvb-yellow text-bvb-black text-xs font-black rounded-xl hover:brightness-95 flex items-center gap-1.5 disabled:opacity-40"
          >
            <Plus className="w-4 h-4" /> 新增校园比赛
          </button>
        )}
      </div>

      {/* Matches List */}
      {filteredMatches.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center space-y-2">
          <Trophy className="w-10 h-10 text-gray-300 mx-auto" />
          <p className="text-sm font-bold text-gray-700">暂无校园赛事与比赛记录</p>
          <p className="text-xs text-gray-400">校园赛事统计完全独立于俱乐部赛事档案。</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMatches.map((m) => {
            const school = schools.find((s) => s.id === m.schoolId);
            const team = teams.find((t) => t.id === m.teamId);
            return (
              <div key={m.id} className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-gray-900">{m.title}</span>
                    <span className="text-[11px] font-semibold text-gray-500">
                      {m.competitionName} ({m.competitionType})
                    </span>
                    <span className={`text-[11px] font-bold ${m.status === 'Completed' ? 'text-green-700' : 'text-amber-700'}`}>
                      {m.status === 'Completed' ? '已完赛' : m.status === 'Cancelled' ? '已取消' : '待开赛'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
                    <span>{school?.name}{team ? ` · ${team.name}` : ''}</span>
                    <span className="inline-flex items-center gap-1 font-mono"><Calendar className="w-3 h-3" /> {m.date} {m.time}</span>
                    {m.venue && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {m.venue}</span>}
                    <span>阵型：{m.formation}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {m.ourScore !== undefined && m.opponentScore !== undefined && (
                    <div className="text-lg font-black font-mono tabular-nums text-bvb-black bg-bvb-yellow/30 px-3 py-1 rounded-xl">
                      {m.ourScore} : {m.opponentScore}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(m)}
                    className="px-3.5 py-1.5 bg-bvb-black text-bvb-yellow text-xs font-bold rounded-lg flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> 阵容与复盘
                  </button>
                  {canEditCampus && (
                    <button
                      type="button"
                      onClick={() => handleDeleteMatch(m)}
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Match Detail / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">{editingId ? '校园比赛详情与赛后复盘' : '新建校园比赛记录'}</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 pt-3 border-b border-gray-200 flex gap-2 bg-gray-50">
              {[
                { id: 'basic', label: '赛事信息与战术' },
                { id: 'lineup', label: '大名单/首发/出场表现' },
                { id: 'review', label: '临场调整与赛后复盘' },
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

            <form onSubmit={handleSaveMatch} className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              {modalTab === 'basic' && (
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
                      <label className="block font-bold text-gray-700 mb-1">参赛校队</label>
                      <select
                        value={draft.teamId || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, teamId: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      >
                        <option value="">请选择校队</option>
                        {teams
                          .filter((t) => t.schoolId === draft.schoolId && t.status !== 'archived')
                          .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">赛事类型</label>
                      <input
                        value={draft.competitionType || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, competitionType: e.target.value }))}
                        placeholder="如：区级校园联赛 / 校际交流赛"
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">赛事名称</label>
                      <input
                        value={draft.competitionName || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, competitionName: e.target.value }))}
                        placeholder="如：2026区长杯校园联赛"
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">对手名称 *</label>
                      <input
                        required
                        value={draft.opponent || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, opponent: e.target.value }))}
                        placeholder="如：第二实验小学男队"
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">比赛场次标题</label>
                      <input
                        value={draft.title || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                        placeholder="留空自动生成"
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">日期</label>
                      <input type="date" value={draft.date || ''} onChange={(e) => setDraft((p) => ({ ...p, date: e.target.value }))} className="w-full border border-gray-200 rounded-lg px-2 py-2" />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">时间</label>
                      <input type="time" value={draft.time || ''} onChange={(e) => setDraft((p) => ({ ...p, time: e.target.value }))} className="w-full border border-gray-200 rounded-lg px-2 py-2" />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">场地</label>
                      <input value={draft.venue || ''} onChange={(e) => setDraft((p) => ({ ...p, venue: e.target.value }))} className="w-full border border-gray-200 rounded-lg px-2 py-2" />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">阵型</label>
                      <input value={draft.formation || ''} onChange={(e) => setDraft((p) => ({ ...p, formation: e.target.value }))} className="w-full border border-gray-200 rounded-lg px-2 py-2" />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">我方进球</label>
                      <input type="number" min={0} value={draft.ourScore ?? ''} onChange={(e) => setDraft((p) => ({ ...p, ourScore: e.target.value === '' ? undefined : Number(e.target.value) }))} className="w-full border border-gray-200 rounded-lg px-2 py-2" />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">对手进球</label>
                      <input type="number" min={0} value={draft.opponentScore ?? ''} onChange={(e) => setDraft((p) => ({ ...p, opponentScore: e.target.value === '' ? undefined : Number(e.target.value) }))} className="w-full border border-gray-200 rounded-lg px-2 py-2" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">比赛状态</label>
                      <select value={draft.status || 'Upcoming'} onChange={(e) => setDraft((p) => ({ ...p, status: e.target.value as any }))} className="w-full border border-gray-200 rounded-lg px-2.5 py-2">
                        <option value="Upcoming">待开赛</option>
                        <option value="Completed">已完赛</option>
                        <option value="Cancelled">已取消</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-bold text-gray-700 mb-1">赛前战术安排</label>
                      <input value={draft.tacticalPlan || ''} onChange={(e) => setDraft((p) => ({ ...p, tacticalPlan: e.target.value }))} placeholder="如：开场中前场紧逼，边路快速套边" className="w-full border border-gray-200 rounded-lg px-2.5 py-2" />
                    </div>
                  </div>
                </>
              )}

              {modalTab === 'lineup' && (
                <div className="space-y-3">
                  <div className="text-gray-600">
                    首发 <span className="font-mono font-bold text-gray-900">{(draft.startingLineupIds || []).length}</span> 人 ·
                    替补 <span className="font-mono font-bold text-gray-900">{(draft.substituteIds || []).length}</span> 人
                  </div>
                  {teamRoster.length === 0 ? (
                    <p className="text-center text-gray-400 py-8">该校队暂无球员，请先在「校园球员」中录入或分队。</p>
                  ) : (
                    <div className="space-y-2">
                      {teamRoster.map((p) => {
                        const isStarter = (draft.startingLineupIds || []).includes(p.id);
                        const isSub = (draft.substituteIds || []).includes(p.id);
                        const perf = (draft.playerPerformances || []).find((x) => x.playerId === p.id);
                        return (
                          <div key={p.id} className="border border-gray-100 rounded-xl p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-bold text-gray-900">{p.name}</span>
                                <span className="text-gray-500 ml-2">{p.position} · #{p.jerseyNumber || '-'}</span>
                              </div>
                              <div className="flex gap-1">
                                <button type="button" onClick={() => toggleLineupRole(p.id, 'starter')} className={`px-2.5 py-1 rounded-lg font-bold ${isStarter ? 'bg-bvb-black text-bvb-yellow' : 'bg-gray-100 text-gray-600'}`}>首发</button>
                                <button type="button" onClick={() => toggleLineupRole(p.id, 'sub')} className={`px-2.5 py-1 rounded-lg font-bold ${isSub ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-600'}`}>替补</button>
                                <button type="button" onClick={() => toggleLineupRole(p.id, 'none')} className={`px-2.5 py-1 rounded-lg font-bold ${!isStarter && !isSub ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-600'}`}>未入选</button>
                              </div>
                            </div>
                            {(isStarter || isSub) && (
                              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 bg-gray-50 p-2 rounded-lg">
                                <input type="number" placeholder="分钟" value={perf?.minutesPlayed ?? ''} onChange={(e) => upsertPerf(p.id, { minutesPlayed: Number(e.target.value) })} className="border border-gray-200 rounded px-2 py-1 bg-white" title="出场分钟" />
                                <input type="number" placeholder="进球" value={perf?.goals ?? ''} onChange={(e) => upsertPerf(p.id, { goals: Number(e.target.value) })} className="border border-gray-200 rounded px-2 py-1 bg-white" title="进球" />
                                <input type="number" placeholder="助攻" value={perf?.assists ?? ''} onChange={(e) => upsertPerf(p.id, { assists: Number(e.target.value) })} className="border border-gray-200 rounded px-2 py-1 bg-white" title="助攻" />
                                <input type="number" min={1} max={10} placeholder="评分" value={perf?.rating ?? ''} onChange={(e) => upsertPerf(p.id, { rating: Number(e.target.value) })} className="border border-gray-200 rounded px-2 py-1 bg-white" title="表现评分1-10" />
                                <input placeholder="本场球员表现评价" value={perf?.comment || ''} onChange={(e) => upsertPerf(p.id, { comment: e.target.value })} className="col-span-2 border border-gray-200 rounded px-2 py-1 bg-white" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {modalTab === 'review' && (
                <div className="space-y-4">
                  <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2">
                    <div className="font-bold text-gray-800">教练临场调整记录</div>
                    <div className="flex gap-2">
                      <input value={adjMinute} onChange={(e) => setAdjMinute(e.target.value)} placeholder="时间点(如 25')" className="w-24 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5" />
                      <input value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="调整内容（如 改打3-2-1加强中场拦截）" className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5" />
                      <button
                        type="button"
                        onClick={() => {
                          if (!adjNote.trim()) return;
                          setDraft((p) => ({
                            ...p,
                            inGameAdjustments: [...(p.inGameAdjustments || []), { id: `adj-${Date.now()}`, minute: adjMinute || '-', note: adjNote.trim() }],
                          }));
                          setAdjMinute('');
                          setAdjNote('');
                        }}
                        className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg"
                      >
                        添加
                      </button>
                    </div>
                    {(draft.inGameAdjustments || []).map((a) => (
                      <div key={a.id} className="bg-white px-3 py-1.5 rounded-lg border border-gray-100 flex justify-between">
                        <span><strong className="font-mono">{a.minute}</strong> · {a.note}</span>
                        <button type="button" onClick={() => setDraft((p) => ({ ...p, inGameAdjustments: (p.inGameAdjustments || []).filter((x) => x.id !== a.id) }))} className="text-red-500">移除</button>
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">赛后复盘</label>
                    <textarea rows={3} value={draft.postMatchReview || ''} onChange={(e) => setDraft((p) => ({ ...p, postMatchReview: e.target.value }))} className="w-full border border-gray-200 rounded-lg p-3" />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">下一阶段改进计划</label>
                    <textarea rows={2} value={draft.nextStagePlan || ''} onChange={(e) => setDraft((p) => ({ ...p, nextStagePlan: e.target.value }))} className="w-full border border-gray-200 rounded-lg p-3" />
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600 font-bold rounded-xl hover:bg-gray-100">取消</button>
                {canEditCampus && (
                  <button type="submit" disabled={submitting} className="px-5 py-2 bg-bvb-yellow text-bvb-black font-black rounded-xl hover:brightness-95">
                    {submitting ? '保存中...' : '保存比赛记录'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Match Confirmation Modal */}
      {deleteTargetMatch && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除校园比赛记录？</h3>
            <p className="text-xs text-gray-600">
              确定要永久删除「{deleteTargetMatch.title}」（{deleteTargetMatch.date}）吗？操作将写入审计日志。
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTargetMatch(null)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteMatch}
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
