import React, { useMemo, useState } from 'react';
import {
  School,
  Users,
  Shirt,
  Calendar,
  Trophy,
  Clock,
  HeartHandshake,
  Briefcase,
  ArrowRight,
  AlertTriangle,
  Filter,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  CampusTrainingSession,
  CampusMatch,
  CampusResourceLog,
  CampusCharityActivity,
  CampusClubConflict,
  CampusCooperationType,
} from '../../types';

export type CampusSubTab =
  | 'dashboard'
  | 'schools'
  | 'teams'
  | 'players'
  | 'trainings'
  | 'matches'
  | 'resources'
  | 'evaluations'
  | 'charity';

interface CampusDashboardProps {
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  trainings: CampusTrainingSession[];
  matches: CampusMatch[];
  resources: CampusResourceLog[];
  charityActivities: CampusCharityActivity[];
  conflicts: CampusClubConflict[];
  onNavigateSubTab: (tab: CampusSubTab, schoolId?: string) => void;
}

const COOP_TYPES: CampusCooperationType[] = [
  '基础技术合作',
  '深度共建合作',
  '战略合作',
  '公益帮扶',
  '足球启蒙',
];

export const CampusDashboard: React.FC<CampusDashboardProps> = ({
  schools,
  teams,
  players,
  trainings,
  matches,
  resources,
  charityActivities,
  conflicts,
  onNavigateSubTab,
}) => {
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [coopTypeFilter, setCoopTypeFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>(new Date().toISOString().slice(0, 7));

  const activeSchools = useMemo(
    () =>
      schools.filter((s) => {
        if (s.isArchived) return false;
        if (schoolFilter !== 'all' && s.id !== schoolFilter) return false;
        if (coopTypeFilter !== 'all' && s.cooperationType !== coopTypeFilter) return false;
        return true;
      }),
    [schools, schoolFilter, coopTypeFilter]
  );

  const visibleSchoolIds = useMemo(() => new Set(activeSchools.map((s) => s.id)), [activeSchools]);

  const scopedTeams = useMemo(
    () => teams.filter((t) => t.status !== 'archived' && visibleSchoolIds.has(t.schoolId)),
    [teams, visibleSchoolIds]
  );

  const scopedPlayers = useMemo(
    () => players.filter((p) => !p.isArchived && visibleSchoolIds.has(p.schoolId)),
    [players, visibleSchoolIds]
  );

  const scopedTrainings = useMemo(
    () =>
      trainings.filter(
        (t) =>
          visibleSchoolIds.has(t.schoolId) &&
          (!monthFilter || t.date.startsWith(monthFilter))
      ),
    [trainings, visibleSchoolIds, monthFilter]
  );

  const scopedResources = useMemo(
    () =>
      resources.filter(
        (r) =>
          visibleSchoolIds.has(r.schoolId) &&
          (!monthFilter || r.date.startsWith(monthFilter))
      ),
    [resources, visibleSchoolIds, monthFilter]
  );

  const scopedCharity = useMemo(
    () =>
      charityActivities.filter((c) => {
        if (schoolFilter !== 'all' && c.schoolId !== schoolFilter) return false;
        if (monthFilter && !c.date.startsWith(monthFilter)) return false;
        return true;
      }),
    [charityActivities, schoolFilter, monthFilter]
  );

  const activeCoachesCount = useMemo(() => {
    const ids = new Set<string>();
    activeSchools.forEach((s) => {
      if (s.clubLeadId) ids.add(s.clubLeadId);
      (s.coachIds || []).forEach((id) => ids.add(id));
    });
    scopedTeams.forEach((t) => {
      if (t.coachId) ids.add(t.coachId);
    });
    scopedTrainings.forEach((tr) => {
      if (tr.coachId) ids.add(tr.coachId);
    });
    return ids.size;
  }, [activeSchools, scopedTeams, scopedTrainings]);

  const monthlyServiceHours = useMemo(() => {
    const resourceHours = scopedResources.reduce((sum, r) => sum + (Number(r.serviceHours) || 0), 0);
    if (resourceHours > 0) return Math.round(resourceHours * 10) / 10;
    const trainingHours = scopedTrainings
      .filter((t) => t.status !== 'Cancelled')
      .reduce((sum, t) => sum + (Number(t.duration) || 90) / 60, 0);
    return Math.round(trainingHours * 10) / 10;
  }, [scopedResources, scopedTrainings]);

  const totalCharityBeneficiaries = useMemo(
    () => scopedCharity.reduce((sum, c) => sum + (Number(c.beneficiaryCount) || 0), 0),
    [scopedCharity]
  );

  const upcomingItems = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const tList = trainings
      .filter((t) => visibleSchoolIds.has(t.schoolId) && t.date >= today && t.status !== 'Cancelled')
      .map((t) => ({
        id: t.id,
        kind: 'training' as const,
        date: t.date,
        time: t.startTime || '待定',
        title: t.title || t.theme,
        schoolName: schools.find((s) => s.id === t.schoolId)?.name || '合作学校',
        sub: `${t.trainingType} · ${t.coachName}`,
      }));

    const mList = matches
      .filter((m) => visibleSchoolIds.has(m.schoolId) && m.date >= today && m.status !== 'Cancelled')
      .map((m) => ({
        id: m.id,
        kind: 'match' as const,
        date: m.date,
        time: m.time || '待定',
        title: m.title || `${m.competitionName} vs ${m.opponent}`,
        schoolName: schools.find((s) => s.id === m.schoolId)?.name || '合作学校',
        sub: `对手: ${m.opponent || '待定'}`,
      }));

    return [...tList, ...mList].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  }, [trainings, matches, visibleSchoolIds, schools]);

  const coachInvestmentData = useMemo(() => {
    const map = new Map<string, { name: string; hours: number; sessions: number }>();
    scopedTrainings.forEach((tr) => {
      if (tr.status === 'Cancelled') return;
      const key = tr.coachId || tr.coachName || '未指定';
      const cur = map.get(key) || { name: tr.coachName || '教练', hours: 0, sessions: 0 };
      cur.sessions += 1;
      cur.hours += Math.round(((Number(tr.duration) || 90) / 60) * 10) / 10;
      map.set(key, cur);
    });
    return Array.from(map.values()).slice(0, 8);
  }, [scopedTrainings]);

  const schoolProgressRows = useMemo(() => {
    return activeSchools.map((s) => {
      const sTeams = teams.filter((t) => t.schoolId === s.id && t.status !== 'archived');
      const sPlayers = players.filter((p) => p.schoolId === s.id && !p.isArchived);
      const sTrainings = trainings.filter((t) => t.schoolId === s.id);
      const completed = sTrainings.filter((t) => t.status === 'Completed').length;
      const sMatches = matches.filter((m) => m.schoolId === s.id);
      return {
        school: s,
        teamCount: sTeams.length,
        playerCount: sPlayers.length,
        trainingTotal: sTrainings.length,
        trainingCompleted: completed,
        matchCount: sMatches.length,
      };
    });
  }, [activeSchools, teams, players, trainings, matches]);

  const kpis: {
    label: string;
    value: string | number;
    sub: string;
    icon: React.ComponentType<any>;
    target: CampusSubTab;
    highlight?: boolean;
  }[] = [
    {
      label: '合作学校',
      value: activeSchools.length,
      sub: `正常开展 ${activeSchools.filter((s) => s.status === '正常开展').length} 所`,
      icon: School,
      target: 'schools',
    },
    {
      label: '校队总数',
      value: scopedTeams.length,
      sub: '校园独立梯队体系',
      icon: Users,
      target: 'teams',
    },
    {
      label: '校园球员',
      value: scopedPlayers.length,
      sub: `含俱乐部关联 ${scopedPlayers.filter((p) => p.isClubMember).length} 人`,
      icon: Shirt,
      target: 'players',
    },
    {
      label: '服务教练',
      value: activeCoachesCount,
      sub: conflicts.length > 0 ? `日程冲突提醒 ${conflicts.length} 条` : '无俱乐部日程冲突',
      icon: Briefcase,
      target: 'resources',
      highlight: conflicts.length > 0,
    },
    {
      label: '本月服务课时',
      value: `${monthlyServiceHours}h`,
      sub: `本月课次 ${scopedTrainings.length} 节`,
      icon: Clock,
      target: 'trainings',
    },
    {
      label: '公益受益人数',
      value: totalCharityBeneficiaries,
      sub: `公益活动 ${scopedCharity.length} 场`,
      icon: HeartHandshake,
      target: 'charity',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-bold text-gray-700">
          <Filter className="w-4 h-4 text-gray-500" />
          <span>工作台筛选条件</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={schoolFilter}
            onChange={(e) => setSchoolFilter(e.target.value)}
            className="text-xs font-medium bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-gray-800 outline-none focus:border-bvb-black"
          >
            <option value="all">全部合作学校</option>
            {schools
              .filter((s) => !s.isArchived)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>

          <select
            value={coopTypeFilter}
            onChange={(e) => setCoopTypeFilter(e.target.value)}
            className="text-xs font-medium bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-gray-800 outline-none focus:border-bvb-black"
          >
            <option value="all">全部合作类型</option>
            {COOP_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="text-xs font-mono bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-gray-800 outline-none focus:border-bvb-black"
          />

          {(schoolFilter !== 'all' || coopTypeFilter !== 'all' || monthFilter) && (
            <button
              type="button"
              onClick={() => {
                setSchoolFilter('all');
                setCoopTypeFilter('all');
                setMonthFilter('');
              }}
              className="text-xs font-semibold text-gray-600 hover:text-bvb-black px-2.5 py-1.5 rounded-lg hover:bg-gray-100 transition-colors"
            >
              重置
            </button>
          )}
        </div>
      </div>

      {/* Conflict Alert Banner (if any real conflict detected between campus & club schedules) */}
      {conflicts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-900">
                检测到 {conflicts.length} 条校园任务与俱乐部正常训练同日日程冲突
              </p>
              <p className="text-xs text-amber-700 mt-0.5">
                {conflicts[0].coachName} 在 {conflicts[0].date} 同时安排了「{conflicts[0].campusTitle}」与俱乐部「{conflicts[0].clubTeamName} · {conflicts[0].clubTitle}」
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubTab('resources')}
            className="px-3.5 py-2 bg-bvb-black text-bvb-yellow text-xs font-bold rounded-xl hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            前往调课与冲突核查
          </button>
        </div>
      )}

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigateSubTab(item.target, schoolFilter !== 'all' ? schoolFilter : undefined)}
              className={`text-left bg-white border rounded-2xl p-4 transition-colors hover:border-bvb-black group cursor-pointer ${
                item.highlight ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200'
              }`}
            >
              <div className="flex items-center justify-between text-gray-500 mb-3">
                <span className="text-xs font-semibold">{item.label}</span>
                <Icon className="w-4 h-4 text-gray-400 group-hover:text-bvb-black transition-colors" />
              </div>
              <div className="text-2xl font-black text-bvb-black tabular-nums font-mono">
                {item.value}
              </div>
              <div className="text-[11px] text-gray-500 mt-1.5 flex items-center justify-between gap-1">
                <span className="truncate">{item.sub}</span>
                <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Content Grid: School Progress + Coach Investment + Upcoming Schedule */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* School Project Construction Progress */}
        <div className="xl:col-span-2 bg-white border border-gray-200 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
            <div>
              <h3 className="text-base font-bold text-gray-900">合作学校项目建设进度</h3>
              <p className="text-xs text-gray-500 mt-0.5">点击学校名称可直达学校独立档案详情页</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSubTab('schools')}
              className="text-xs font-bold text-gray-700 hover:text-bvb-black flex items-center gap-1"
            >
              全部学校 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {schoolProgressRows.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <School className="w-10 h-10 text-gray-300 mx-auto" />
              <p className="text-sm font-semibold text-gray-600">暂无合作学校档案</p>
              <p className="text-xs text-gray-400">
                请先在「合作学校」中录入合作学校，校园足球数据将与俱乐部学员体系完全隔离存储。
              </p>
              <button
                type="button"
                onClick={() => onNavigateSubTab('schools')}
                className="px-4 py-2 bg-bvb-yellow text-bvb-black text-xs font-bold rounded-xl hover:brightness-95 transition-all"
              >
                新建合作学校
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100 text-[11px] text-gray-500 font-semibold">
                    <th className="py-2.5 pr-3">学校 / 合作类型</th>
                    <th className="py-2.5 px-2">状态</th>
                    <th className="py-2.5 px-2 text-right">校队</th>
                    <th className="py-2.5 px-2 text-right">球员</th>
                    <th className="py-2.5 px-2 text-right">训练完成</th>
                    <th className="py-2.5 pl-2 text-right">比赛</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {schoolProgressRows.map(({ school, teamCount, playerCount, trainingTotal, trainingCompleted, matchCount }) => (
                    <tr
                      key={school.id}
                      onClick={() => onNavigateSubTab('schools', school.id)}
                      className="hover:bg-gray-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 pr-3">
                        <div className="font-bold text-gray-900">{school.name}</div>
                        <div className="text-[11px] text-gray-500 mt-0.5">
                          {school.schoolType} · {school.cooperationType} · 负责人 {school.clubLeadName || '未指定'}
                        </div>
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold ${
                            school.status === '正常开展'
                              ? 'text-green-700'
                              : school.status === '暂停' || school.status === '已结束'
                              ? 'text-gray-500'
                              : 'text-amber-700'
                          }`}
                        >
                          {school.status}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-gray-800">
                        {teamCount}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-gray-800">
                        {playerCount}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums text-gray-700">
                        {trainingCompleted} / {trainingTotal}
                      </td>
                      <td className="py-3 pl-2 text-right font-mono tabular-nums font-semibold text-gray-800">
                        {matchCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Upcoming Schedule */}
        <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
            <h3 className="text-base font-bold text-gray-900">近期训练与比赛安排</h3>
            <button
              type="button"
              onClick={() => onNavigateSubTab('trainings')}
              className="text-xs font-bold text-gray-700 hover:text-bvb-black"
            >
              日程管理
            </button>
          </div>

          {upcomingItems.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
              <Calendar className="w-8 h-8 text-gray-300 mb-2" />
              <p className="text-xs font-semibold text-gray-500">暂无近期已排期的校园训练或比赛</p>
              <div className="flex gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => onNavigateSubTab('trainings')}
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold rounded-lg"
                >
                  排训练课
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateSubTab('matches')}
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold rounded-lg"
                >
                  建校园赛
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingItems.map((item) => (
                <button
                  key={`${item.kind}-${item.id}`}
                  type="button"
                  onClick={() => onNavigateSubTab(item.kind === 'training' ? 'trainings' : 'matches')}
                  className="w-full text-left p-3 rounded-xl border border-gray-100 hover:border-gray-300 bg-gray-50/70 transition-colors flex items-start gap-3"
                >
                  <div className="p-2 rounded-lg bg-bvb-black text-bvb-yellow shrink-0">
                    {item.kind === 'training' ? <Calendar className="w-4 h-4" /> : <Trophy className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-gray-900 truncate">{item.title}</div>
                    <div className="text-[11px] text-gray-500 mt-0.5 truncate">
                      {item.schoolName} · {item.sub}
                    </div>
                    <div className="text-[11px] font-mono text-gray-600 mt-1">
                      {item.date} {item.time}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Coach Investment Chart */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100 mb-4">
          <div>
            <h3 className="text-base font-bold text-gray-900">教练员服务投入统计</h3>
            <p className="text-xs text-gray-500 mt-0.5">按实际录入校园训练课时汇总各教练员投入时长（小时）</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubTab('resources')}
            className="text-xs font-bold text-gray-700 hover:text-bvb-black flex items-center gap-1"
          >
            查看资源与调课明细 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {coachInvestmentData.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-400">
            所选周期内暂无教练校园训练记录，录入校园训练后将自动统计教练服务投入。
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={coachInvestmentData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#374151' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} />
                <Tooltip />
                <Bar dataKey="hours" name="服务时长(小时)" fill="#FDE100" stroke="#000000" strokeWidth={1} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
