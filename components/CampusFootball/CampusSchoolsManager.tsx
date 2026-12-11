import React, { useMemo, useState } from 'react';
import {
  School,
  Plus,
  Search,
  Edit3,
  Archive,
  Trash2,
  ArrowLeft,
  MessageSquarePlus,
  FileText,
  Users,
  Shirt,
  Calendar,
  Trophy,
  Clock,
  ClipboardCheck,
  X,
} from 'lucide-react';
import {
  CampusSchool,
  CampusSchoolType,
  CampusCooperationType,
  CampusProjectStatus,
  CampusTeam,
  CampusPlayer,
  CampusTrainingSession,
  CampusMatch,
  CampusResourceLog,
  CampusEvaluationReport,
  UserRole,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusSchool,
  updateCampusSchool,
  deleteCampusSchool,
} from '../../services/campusService';
import { CampusPlayerAvatar } from './CampusPlayerAvatar';

interface CampusSchoolsManagerProps {
  token: string;
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  trainings: CampusTrainingSession[];
  matches: CampusMatch[];
  resources: CampusResourceLog[];
  evaluations: CampusEvaluationReport[];
  coaches: { id: string; name: string; role: UserRole }[];
  canManageAllSchools: boolean;
  canEditCampus: boolean;
  initialSchoolId?: string | null;
  currentUserName: string;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

const SCHOOL_TYPES: CampusSchoolType[] = ['幼儿园', '小学', '初中', '九年一贯制', '其他'];
const COOP_TYPES: CampusCooperationType[] = [
  '基础技术合作',
  '深度共建合作',
  '战略合作',
  '公益帮扶',
  '足球启蒙',
];
const PROJECT_STATUSES: CampusProjectStatus[] = [
  '意向沟通',
  '筹备中',
  '正常开展',
  '暂停',
  '已结束',
];

const emptySchoolDraft = (): Partial<CampusSchool> => ({
  name: '',
  schoolType: '小学',
  address: '',
  schoolPrincipal: '',
  contactName: '',
  contactPhone: '',
  cooperationStartDate: new Date().toISOString().split('T')[0],
  cooperationCycle: '1学年',
  clubLeadId: '',
  clubLeadName: '',
  coachIds: [],
  cooperationType: '深度共建合作',
  cooperationContent: '',
  stageGoals: '',
  responsibilitiesAndScope: '',
  agreements: [],
  communicationLogs: [],
  status: '正常开展',
});

export const CampusSchoolsManager: React.FC<CampusSchoolsManagerProps> = ({
  token,
  schools,
  teams,
  players,
  trainings,
  matches,
  resources,
  evaluations,
  coaches,
  canManageAllSchools,
  canEditCampus,
  initialSchoolId,
  currentUserName,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(initialSchoolId || null);
  const [detailTab, setDetailTab] = useState<'overview' | 'teams' | 'players' | 'activities' | 'comms'>('overview');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<CampusSchool>>(emptySchoolDraft());
  const [submitting, setSubmitting] = useState(false);
  const [deleteTargetSchool, setDeleteTargetSchool] = useState<CampusSchool | null>(null);

  // Agreement & Comm Log inline inputs
  const [newAgreementName, setNewAgreementName] = useState('');
  const [newAgreementSummary, setNewAgreementSummary] = useState('');
  const [commForm, setCommForm] = useState({ date: new Date().toISOString().split('T')[0], participants: '', summary: '', nextAction: '' });

  const filteredSchools = useMemo(() => {
    return schools.filter((s) => {
      if (!showArchived && s.isArchived) return false;
      if (showArchived && !s.isArchived) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const match =
          s.name.toLowerCase().includes(q) ||
          s.contactName.toLowerCase().includes(q) ||
          s.address.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [schools, showArchived, statusFilter, searchTerm]);

  const activeDetailSchool = useMemo(
    () => (selectedSchoolId ? schools.find((s) => s.id === selectedSchoolId) || null : null),
    [schools, selectedSchoolId]
  );

  const openCreateModal = () => {
    setEditingSchoolId(null);
    const defaultLead = coaches[0];
    setDraft({
      ...emptySchoolDraft(),
      clubLeadId: defaultLead?.id || '',
      clubLeadName: defaultLead?.name || '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (school: CampusSchool) => {
    setEditingSchoolId(school.id);
    setDraft(JSON.parse(JSON.stringify(school)));
    setIsModalOpen(true);
  };

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name?.trim()) {
      onError('请填写合作学校名称');
      return;
    }
    setSubmitting(true);
    try {
      const lead = coaches.find((c) => c.id === draft.clubLeadId);
      const payload = {
        ...draft,
        clubLeadName: lead?.name || draft.clubLeadName || '',
      };
      if (editingSchoolId) {
        await updateCampusSchool(token, editingSchoolId, payload);
      } else {
        await createCampusSchool(token, payload);
      }
      await onRefresh();
      setIsModalOpen(false);
    } catch (err: any) {
      onError(err.message || '保存合作学校失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveToggle = async (school: CampusSchool) => {
    const nextArchived = !school.isArchived;
    if (
      !window.confirm(
        nextArchived
          ? `确定要归档合作学校「${school.name}」吗？归档后历史数据保留，可在归档视图中查看或恢复。`
          : `确定要恢复合作学校「${school.name}」为正常视图吗？`
      )
    ) {
      return;
    }
    try {
      await updateCampusSchool(token, school.id, {
        isArchived: nextArchived,
        archivedAt: nextArchived ? new Date().toISOString() : undefined,
      });
      await onRefresh();
    } catch (err: any) {
      onError(err.message || '归档操作失败');
    }
  };

  const handleDeleteSchool = (school: CampusSchool) => {
    setDeleteTargetSchool(school);
  };

  const handleConfirmDeleteSchool = async () => {
    const target = deleteTargetSchool;
    if (!target) return;
    setDeleteTargetSchool(null);
    if (selectedSchoolId === target.id) setSelectedSchoolId(null);
    onPatchData?.((prev) => ({
      ...prev,
      schools: prev.schools.filter((s) => s.id !== target.id),
    }));
    try {
      await deleteCampusSchool(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err.message || '删除合作学校失败');
    }
  };

  const handleAddCommLog = async () => {
    if (!activeDetailSchool || !commForm.summary.trim()) return;
    const entry = {
      id: `comm-${Date.now()}`,
      date: commForm.date || new Date().toISOString().split('T')[0],
      participants: commForm.participants.trim() || '校方与俱乐部负责人',
      summary: commForm.summary.trim(),
      nextAction: commForm.nextAction.trim(),
      authorName: currentUserName,
    };
    try {
      await updateCampusSchool(token, activeDetailSchool.id, {
        communicationLogs: [entry, ...(activeDetailSchool.communicationLogs || [])],
      });
      setCommForm({ date: new Date().toISOString().split('T')[0], participants: '', summary: '', nextAction: '' });
      await onRefresh();
    } catch (err: any) {
      onError(err.message || '添加沟通记录失败');
    }
  };

  // School Detail View
  if (activeDetailSchool) {
    const sTeams = teams.filter((t) => t.schoolId === activeDetailSchool.id && t.status !== 'archived');
    const sPlayers = players.filter((p) => p.schoolId === activeDetailSchool.id && !p.isArchived);
    const sTrainings = trainings.filter((t) => t.schoolId === activeDetailSchool.id);
    const sMatches = matches.filter((m) => m.schoolId === activeDetailSchool.id);
    const sResources = resources.filter((r) => r.schoolId === activeDetailSchool.id);
    const sEvaluations = evaluations.filter((e) => e.schoolId === activeDetailSchool.id);
    const totalHours = sResources.reduce((sum, r) => sum + (Number(r.serviceHours) || 0), 0);

    return (
      <div className="space-y-5">
        <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedSchoolId(null)}
              className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-gray-900">{activeDetailSchool.name}</h2>
                <span className="text-xs font-semibold text-gray-500">
                  {activeDetailSchool.schoolType} · {activeDetailSchool.cooperationType} · {activeDetailSchool.status}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                {activeDetailSchool.address || '未填写地址'} · 校方负责人: {activeDetailSchool.schoolPrincipal || '未填'} · 联系人: {activeDetailSchool.contactName || '未填'} ({activeDetailSchool.contactPhone || '-'})
              </p>
            </div>
          </div>

          {canManageAllSchools && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditModal(activeDetailSchool)}
                className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" /> 编辑学校档案
              </button>
              <button
                type="button"
                onClick={() => handleArchiveToggle(activeDetailSchool)}
                className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <Archive className="w-3.5 h-3.5" /> {activeDetailSchool.isArchived ? '取消归档' : '归档'}
              </button>
            </div>
          )}
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[
            { label: '校队数量', val: sTeams.length, icon: Users },
            { label: '在册校园球员', val: sPlayers.length, icon: Shirt },
            { label: '校园训练课次', val: sTrainings.length, icon: Calendar },
            { label: '校园赛事场次', val: sMatches.length, icon: Trophy },
            { label: '教练投入课时', val: `${Math.round(totalHours * 10) / 10}h`, icon: Clock },
            { label: '阶段建设报告', val: sEvaluations.length, icon: ClipboardCheck },
          ].map((k) => {
            const Icon = k.icon;
            return (
              <div key={k.label} className="bg-white border border-gray-200 rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-gray-500 font-semibold">
                  <span>{k.label}</span>
                  <Icon className="w-3.5 h-3.5 text-gray-400" />
                </div>
                <div className="text-xl font-black text-gray-900 font-mono tabular-nums mt-1">{k.val}</div>
              </div>
            );
          })}
        </div>

        {/* Detail Sub-tabs */}
        <div className="flex items-center gap-1 bg-white border border-gray-200 p-1 rounded-xl w-fit overflow-x-auto max-w-full">
          {[
            { id: 'overview', label: '合作协议与目标' },
            { id: 'teams', label: `校队 (${sTeams.length})` },
            { id: 'players', label: `校园球员 (${sPlayers.length})` },
            { id: 'activities', label: `训练与赛事 (${sTrainings.length + sMatches.length})` },
            { id: 'comms', label: `沟通记录 (${activeDetailSchool.communicationLogs?.length || 0})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDetailTab(tab.id as any)}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg whitespace-nowrap transition-colors ${
                detailTab === tab.id ? 'bg-bvb-black text-bvb-yellow' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {detailTab === 'overview' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
              <h4 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-2">合作核心内容与目标</h4>
              <div className="space-y-3 text-xs">
                <div>
                  <span className="text-gray-400 font-semibold block">合作周期</span>
                  <p className="font-bold text-gray-800 mt-0.5">
                    {activeDetailSchool.cooperationStartDate} 起 · {activeDetailSchool.cooperationCycle}
                  </p>
                </div>
                <div>
                  <span className="text-gray-400 font-semibold block">俱乐部负责人与派驻教练</span>
                  <p className="font-bold text-gray-800 mt-0.5">
                    负责人：{activeDetailSchool.clubLeadName || '未指定'} · 教练组：
                    {(activeDetailSchool.coachIds || [])
                      .map((id) => coaches.find((c) => c.id === id)?.name || id)
                      .join('、') || '待分配'}
                  </p>
                </div>
                <div>
                  <span className="text-gray-400 font-semibold block">合作内容</span>
                  <p className="text-gray-700 mt-0.5 whitespace-pre-wrap leading-relaxed">
                    {activeDetailSchool.cooperationContent || '暂无描述'}
                  </p>
                </div>
                <div>
                  <span className="text-gray-400 font-semibold block">阶段性建设目标</span>
                  <p className="text-gray-700 mt-0.5 whitespace-pre-wrap leading-relaxed">
                    {activeDetailSchool.stageGoals || '暂无描述'}
                  </p>
                </div>
                <div>
                  <span className="text-gray-400 font-semibold block">双方职责及专业授权范围</span>
                  <p className="text-gray-700 mt-0.5 whitespace-pre-wrap leading-relaxed">
                    {activeDetailSchool.responsibilitiesAndScope || '暂无描述'}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
              <h4 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-2">合作协议及附件清单</h4>
              {(activeDetailSchool.agreements || []).length === 0 ? (
                <p className="text-xs text-gray-400 py-4">暂无已登记的合作协议或附件记录</p>
              ) : (
                <div className="space-y-2.5">
                  {activeDetailSchool.agreements.map((ag) => (
                    <div key={ag.id} className="p-3 bg-gray-50 border border-gray-100 rounded-xl flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <FileText className="w-4 h-4 text-gray-500 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-gray-900">{ag.name}</p>
                          {ag.summary && <p className="text-[11px] text-gray-600 mt-0.5">{ag.summary}</p>}
                          <p className="text-[10px] font-mono text-gray-400 mt-1">{ag.fileType} · {ag.uploadedAt}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <h4 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-2 pt-2">最新阶段建设汇报</h4>
              {sEvaluations.length === 0 ? (
                <p className="text-xs text-gray-400">暂无阶段工作汇报，可在左侧「建设评估」模块中生成。</p>
              ) : (
                <div className="space-y-2">
                  {sEvaluations.slice(0, 3).map((ev) => (
                    <div key={ev.id} className="p-3 bg-gray-50 border border-gray-100 rounded-xl text-xs">
                      <div className="font-bold text-gray-900">{ev.title}</div>
                      <div className="text-[11px] text-gray-500 mt-0.5">
                        {ev.periodType} · {ev.startDate} ~ {ev.endDate} · {ev.authorName}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {detailTab === 'teams' && (
          <div className="bg-white border border-gray-200 rounded-2xl p-5">
            {sTeams.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-8">该校暂未创建校队，请在左侧「校队管理」中建立。</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sTeams.map((t) => {
                  const count = sPlayers.filter((p) => p.teamId === t.id).length;
                  return (
                    <div key={t.id} className="border border-gray-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-gray-900">{t.name}</span>
                        <span className="text-xs font-mono font-bold text-gray-700">{count} 人</span>
                      </div>
                      <div className="text-xs text-gray-500">
                        {t.category} · {t.ageGroup} · 负责教练: {t.coachName}
                      </div>
                      {t.teamGoals && <p className="text-xs text-gray-700">{t.teamGoals}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {detailTab === 'players' && (
          <div className="bg-white border border-gray-200 rounded-2xl p-5 overflow-x-auto">
            {sPlayers.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-8">该校暂无校园球员档案，请在「校园球员」中新增或导入。</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-500">
                    <th className="py-2 pr-3">姓名</th>
                    <th className="py-2 px-2">年级班级</th>
                    <th className="py-2 px-2">校队</th>
                    <th className="py-2 px-2">位置</th>
                    <th className="py-2 px-2">状态</th>
                    <th className="py-2 pl-2">俱乐部关联</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {sPlayers.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-bold text-gray-900">
                        <div className="flex items-center gap-2">
                          <CampusPlayerAvatar
                            avatar={p.avatar}
                            name={p.name}
                            gender={p.gender}
                            sizeClass="w-8 h-8"
                            textClass="text-xs"
                          />
                          <span>{p.name} ({p.gender})</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-gray-600">{p.grade}{p.className}</td>
                      <td className="py-2.5 px-2 text-gray-700">{sTeams.find((t) => t.id === p.teamId)?.name || '待分队'}</td>
                      <td className="py-2.5 px-2 text-gray-600">{p.position}</td>
                      <td className="py-2.5 px-2 text-gray-700">{p.status}</td>
                      <td className="py-2.5 pl-2 text-gray-600">{p.isClubMember ? `已关联(${p.linkedClubPlayerName || '已确认'})` : '纯校园球员'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {detailTab === 'activities' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-gray-200 rounded-2xl p-5">
              <h4 className="text-sm font-bold text-gray-900 mb-3">校内训练记录 ({sTrainings.length})</h4>
              {sTrainings.length === 0 ? (
                <p className="text-xs text-gray-400">暂无训练记录</p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {sTrainings.map((tr) => (
                    <div key={tr.id} className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-xs">
                      <div className="font-bold text-gray-900">{tr.title}</div>
                      <div className="text-gray-500 mt-0.5">{tr.date} · {tr.trainingType} · {tr.coachName} · {tr.status === 'Completed' ? '已完成' : '计划中'}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="bg-white border border-gray-200 rounded-2xl p-5">
              <h4 className="text-sm font-bold text-gray-900 mb-3">校园赛事记录 ({sMatches.length})</h4>
              {sMatches.length === 0 ? (
                <p className="text-xs text-gray-400">暂无赛事记录</p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {sMatches.map((m) => (
                    <div key={m.id} className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-xs">
                      <div className="font-bold text-gray-900">{m.title}</div>
                      <div className="text-gray-500 mt-0.5">{m.date} · {m.competitionName} · {m.resultText || (m.ourScore !== undefined ? `${m.ourScore}:${m.opponentScore}` : '未完赛')}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {detailTab === 'comms' && (
          <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-5">
            {canEditCampus && (
              <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  <MessageSquarePlus className="w-4 h-4" /> 新增校方沟通记录
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="date"
                    value={commForm.date}
                    onChange={(e) => setCommForm((p) => ({ ...p, date: e.target.value }))}
                    className="text-xs bg-white border border-gray-200 rounded-lg px-3 py-2"
                  />
                  <input
                    type="text"
                    placeholder="沟通参与人（如：德育主任、校长、教练）"
                    value={commForm.participants}
                    onChange={(e) => setCommForm((p) => ({ ...p, participants: e.target.value }))}
                    className="text-xs bg-white border border-gray-200 rounded-lg px-3 py-2 md:col-span-2"
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="沟通核心纪要与达成事项..."
                  value={commForm.summary}
                  onChange={(e) => setCommForm((p) => ({ ...p, summary: e.target.value }))}
                  className="w-full text-xs bg-white border border-gray-200 rounded-lg p-3"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    placeholder="后续待办事项（可选）"
                    value={commForm.nextAction}
                    onChange={(e) => setCommForm((p) => ({ ...p, nextAction: e.target.value }))}
                    className="flex-1 min-w-[200px] text-xs bg-white border border-gray-200 rounded-lg px-3 py-2"
                  />
                  <button
                    type="button"
                    onClick={handleAddCommLog}
                    className="px-4 py-2 bg-bvb-black text-bvb-yellow text-xs font-bold rounded-lg hover:opacity-90"
                  >
                    保存沟通记录
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {(activeDetailSchool.communicationLogs || []).length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-6">暂无校方沟通记录</p>
              ) : (
                activeDetailSchool.communicationLogs.map((c) => (
                  <div key={c.id} className="p-4 border border-gray-100 rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-gray-900">{c.participants}</span>
                      <span className="font-mono text-gray-400">{c.date} · {c.authorName}</span>
                    </div>
                    <p className="text-xs text-gray-700 leading-relaxed">{c.summary}</p>
                    {c.nextAction && <p className="text-[11px] text-amber-700 font-semibold">后续跟进：{c.nextAction}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* School Edit Modal (reuse below) */}
        {isModalOpen && renderSchoolModal()}
        {deleteTargetSchool && renderDeleteSchoolModal()}
      </div>
    );
  }

  function renderDeleteSchoolModal() {
    if (!deleteTargetSchool) return null;
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
          <h3 className="text-base font-black text-gray-900">确认删除合作学校档案？</h3>
          <p className="text-xs text-gray-600">
            警告：确定要永久删除合作学校「{deleteTargetSchool.name}」档案吗？建议优先使用“归档”，删除操作将写入审计日志。
          </p>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setDeleteTargetSchool(null)}
              className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirmDeleteSchool}
              className="px-4 py-2 bg-red-600 text-white rounded-lg text-xs font-black hover:bg-red-700"
            >
              确认删除
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderSchoolModal() {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
          <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between shrink-0">
            <h3 className="font-bold text-base">
              {editingSchoolId ? '编辑合作学校档案' : '新建合作学校档案'}
            </h3>
            <button type="button" onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSaveSchool} className="p-6 overflow-y-auto space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block font-bold text-gray-700 mb-1">学校名称 *</label>
                <input
                  required
                  value={draft.name || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如：实验小学 / 阳光实验幼儿园"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">学校类型</label>
                <select
                  value={draft.schoolType || '小学'}
                  onChange={(e) => setDraft((p) => ({ ...p, schoolType: e.target.value as CampusSchoolType }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                >
                  {SCHOOL_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">学校地址</label>
              <input
                value={draft.address || ''}
                onChange={(e) => setDraft((p) => ({ ...p, address: e.target.value }))}
                placeholder="详细办学地址"
                className="w-full border border-gray-200 rounded-lg px-3 py-2"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-bold text-gray-700 mb-1">校方负责人</label>
                <input
                  value={draft.schoolPrincipal || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, schoolPrincipal: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">项目联系人</label>
                <input
                  value={draft.contactName || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, contactName: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">联系电话</label>
                <input
                  value={draft.contactPhone || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, contactPhone: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block font-bold text-gray-700 mb-1">合作开始时间</label>
                <input
                  type="date"
                  value={draft.cooperationStartDate || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, cooperationStartDate: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">合作周期</label>
                <input
                  value={draft.cooperationCycle || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, cooperationCycle: e.target.value }))}
                  placeholder="如：1学年 / 3年"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">合作类型</label>
                <select
                  value={draft.cooperationType || '深度共建合作'}
                  onChange={(e) => setDraft((p) => ({ ...p, cooperationType: e.target.value as CampusCooperationType }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                >
                  {COOP_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">项目状态</label>
                <select
                  value={draft.status || '正常开展'}
                  onChange={(e) => setDraft((p) => ({ ...p, status: e.target.value as CampusProjectStatus }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                >
                  {PROJECT_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-gray-700 mb-1">俱乐部项目负责人</label>
                <select
                  value={draft.clubLeadId || ''}
                  onChange={(e) => {
                    const c = coaches.find((u) => u.id === e.target.value);
                    setDraft((p) => ({ ...p, clubLeadId: e.target.value, clubLeadName: c?.name || '' }));
                  }}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2"
                >
                  <option value="">请选择负责人</option>
                  {coaches.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">派驻负责教练（可多选，决定学校数据访问权限）</label>
                <div className="flex flex-wrap gap-1.5 border border-gray-200 rounded-lg p-2 max-h-24 overflow-y-auto">
                  {coaches.map((c) => {
                    const checked = (draft.coachIds || []).includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          const cur = draft.coachIds || [];
                          setDraft((p) => ({
                            ...p,
                            coachIds: checked ? cur.filter((id) => id !== c.id) : [...cur, c.id],
                          }));
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                          checked ? 'bg-bvb-black text-bvb-yellow' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">合作内容</label>
              <textarea
                rows={2}
                value={draft.cooperationContent || ''}
                onChange={(e) => setDraft((p) => ({ ...p, cooperationContent: e.target.value }))}
                className="w-full border border-gray-200 rounded-lg p-3"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-gray-700 mb-1">阶段性建设目标</label>
                <textarea
                  rows={2}
                  value={draft.stageGoals || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, stageGoals: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg p-3"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">双方职责及专业授权范围</label>
                <textarea
                  rows={2}
                  value={draft.responsibilitiesAndScope || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, responsibilitiesAndScope: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg p-3"
                />
              </div>
            </div>

            {/* Agreements builder */}
            <div className="border border-gray-200 rounded-xl p-3.5 space-y-2.5 bg-gray-50">
              <div className="font-bold text-gray-800">合作协议及附件记录</div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newAgreementName}
                  onChange={(e) => setNewAgreementName(e.target.value)}
                  placeholder="协议/附件名称（如：2026共建协议书）"
                  className="flex-1 min-w-[180px] border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <input
                  value={newAgreementSummary}
                  onChange={(e) => setNewAgreementSummary(e.target.value)}
                  placeholder="备注说明（可选）"
                  className="flex-1 min-w-[160px] border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newAgreementName.trim()) return;
                    const item = {
                      id: `ag-${Date.now()}`,
                      name: newAgreementName.trim(),
                      fileType: '合作协议档案',
                      uploadedAt: new Date().toISOString().split('T')[0],
                      summary: newAgreementSummary.trim(),
                    };
                    setDraft((p) => ({ ...p, agreements: [...(p.agreements || []), item] }));
                    setNewAgreementName('');
                    setNewAgreementSummary('');
                  }}
                  className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg"
                >
                  添加附件记录
                </button>
              </div>
              {(draft.agreements || []).length > 0 && (
                <div className="space-y-1">
                  {draft.agreements!.map((ag) => (
                    <div key={ag.id} className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-gray-100">
                      <span>{ag.name} {ag.summary ? `· ${ag.summary}` : ''}</span>
                      <button
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, agreements: (p.agreements || []).filter((x) => x.id !== ag.id) }))}
                        className="text-red-500 hover:underline"
                      >
                        移除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-xl text-gray-600 font-bold hover:bg-gray-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-bvb-yellow text-bvb-black font-black hover:brightness-95 disabled:opacity-50"
              >
                {submitting ? '保存中...' : '保存学校档案'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="搜索合作学校、联系人、地址..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-bvb-black"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none"
          >
            <option value="all">全部项目状态</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`px-3 py-2 text-xs font-bold rounded-xl border transition-colors ${
              showArchived ? 'bg-bvb-black text-bvb-yellow border-bvb-black' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            {showArchived ? '查看在建学校' : '已归档学校'}
          </button>
        </div>

        {canManageAllSchools && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 bg-bvb-yellow text-bvb-black text-xs font-black rounded-xl hover:brightness-95 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> 新增合作学校
          </button>
        )}
      </div>

      {/* Schools Grid */}
      {filteredSchools.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center space-y-3">
          <School className="w-10 h-10 text-gray-300 mx-auto" />
          <p className="text-sm font-bold text-gray-700">
            {showArchived ? '暂无已归档的合作学校' : '暂无符合条件的合作学校'}
          </p>
          {canManageAllSchools && !showArchived && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 bg-bvb-black text-bvb-yellow text-xs font-bold rounded-xl"
            >
              立即创建第一所合作学校
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredSchools.map((s) => {
            const teamCnt = teams.filter((t) => t.schoolId === s.id && t.status !== 'archived').length;
            const playerCnt = players.filter((p) => p.schoolId === s.id && !p.isArchived).length;
            return (
              <div
                key={s.id}
                className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col justify-between hover:border-bvb-black transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div
                      onClick={() => setSelectedSchoolId(s.id)}
                      className="cursor-pointer group"
                    >
                      <h3 className="text-base font-black text-gray-900 group-hover:underline">
                        {s.name}
                      </h3>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {s.schoolType} · {s.cooperationType}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                        s.status === '正常开展'
                          ? 'bg-green-50 text-green-700'
                          : s.status === '暂停' || s.status === '已结束'
                          ? 'bg-gray-100 text-gray-600'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>

                  <div className="text-xs text-gray-600 space-y-1">
                    <div>校方负责人：{s.schoolPrincipal || '未填'} · 联系人：{s.contactName || '未填'}</div>
                    <div>俱乐部负责人：{s.clubLeadName || '未指定'} · 起始：{s.cooperationStartDate} ({s.cooperationCycle})</div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                  <div className="font-mono text-gray-700 font-semibold">
                    校队 {teamCnt} · 球员 {playerCnt}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedSchoolId(s.id)}
                      className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg hover:opacity-90"
                    >
                      进入详情
                    </button>
                    {canManageAllSchools && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          title="编辑"
                          className="p-1.5 text-gray-500 hover:text-gray-900 rounded-lg hover:bg-gray-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(s)}
                          title={s.isArchived ? '恢复' : '归档'}
                          className="p-1.5 text-gray-500 hover:text-amber-600 rounded-lg hover:bg-gray-100"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSchool(s)}
                          title="删除"
                          className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isModalOpen && renderSchoolModal()}
      {deleteTargetSchool && renderDeleteSchoolModal()}
    </div>
  );
};
