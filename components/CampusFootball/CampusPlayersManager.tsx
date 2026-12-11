import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Shirt,
  Plus,
  Search,
  Upload,
  Download,
  Edit3,
  Trash2,
  Link2,
  ArrowLeftRight,
  CheckCircle2,
  AlertTriangle,
  X,
  FileSpreadsheet,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Camera,
  CreditCard,
} from 'lucide-react';
import {
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  CampusPlayerStatus,
  Position,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusPlayer,
  updateCampusPlayer,
  deleteCampusPlayer,
  batchImportCampusPlayers,
  batchTransferCampusPlayers,
  exportCampusPlayersAuthorized,
} from '../../services/campusService';
import { compressImageFile } from '../../utils/imageCompression';
import { formatBirthYearMonth, parseChineseIdCard } from '../../utils/idCardParser';
import { CampusPlayerAvatar } from './CampusPlayerAvatar';

interface CampusPlayersManagerProps {
  token: string;
  schools: CampusSchool[];
  teams: CampusTeam[];
  players: CampusPlayer[];
  clubPlayersForLinking: { id: string; name: string; teamId: string; teamName: string; birthDate: string }[];
  canEditCampus: boolean;
  canExportPlayers: boolean;
  currentUserId: string;
  currentUserName: string;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

const PLAYER_STATUSES: CampusPlayerStatus[] = ['在训', '伤停', '休学/请假', '离队', '毕业'];

const SYSTEM_FIELDS: { key: string; label: string; required?: boolean; aliases: string[] }[] = [
  { key: 'name', label: '姓名', required: true, aliases: ['姓名', '球员姓名', 'name', '学生姓名'] },
  { key: 'idCard', label: '身份证号', aliases: ['身份证号', '身份证', '身份证号码', '证件号码', 'idCard', 'id_card'] },
  { key: 'studentId', label: '学籍号码', aliases: ['学籍号码', '学籍号', '学籍', 'studentId', 'student_id'] },
  { key: 'gender', label: '性别', aliases: ['性别', 'gender', '男/女'] },
  { key: 'birthDate', label: '出生日期', aliases: ['出生日期', '生日', 'birthDate', '出生年月'] },
  { key: 'grade', label: '年级', aliases: ['年级', 'grade'] },
  { key: 'className', label: '班级', aliases: ['班级', 'class', 'className'] },
  { key: 'position', label: '主位置', aliases: ['主位置', '场上位置', '位置', 'position'] },
  { key: 'secondaryPosition', label: '副位置', aliases: ['副位置', '第二位置', 'secondaryPosition'] },
  { key: 'preferredFoot', label: '惯用脚', aliases: ['惯用脚', 'preferredFoot'] },
  { key: 'jerseyNumber', label: '球衣号码', aliases: ['球衣号码', '号码', '背号', 'jerseyNumber', 'number'] },
  { key: 'joinDate', label: '入队时间', aliases: ['入队时间', 'joinDate'] },
  { key: 'characteristics', label: '球员特点', aliases: ['球员特点', '特点', '备注'] },
];

type PlayerSortField = 'default' | 'name' | 'schoolGradeClass' | 'team' | 'position' | 'avgScore' | 'status';
type SortDirection = 'asc' | 'desc';

const CLUB_POSITIONS: string[] = Object.values(Position);
const POSITION_GROUPS = ['守门员', '后卫', '中场', '前锋', '边锋', '边后卫'];

const CampusPositionSelect: React.FC<{
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const normalized = value || Position.TBD;
  const isLegacyCustom = Boolean(normalized) && !CLUB_POSITIONS.includes(normalized);
  return (
    <select
      disabled={disabled}
      value={normalized}
      onChange={(e) => onChange(e.target.value)}
      className="w-full border border-gray-200 rounded-lg px-2.5 py-2 bg-white text-xs font-medium text-gray-800 outline-none focus:border-bvb-black"
    >
      {isLegacyCustom && (
        <optgroup label="原导入记录">
          <option value={normalized}>{normalized}</option>
        </optgroup>
      )}
      <optgroup label="守门员">
        <option value={Position.GK_ATT}>{Position.GK_ATT}</option>
        <option value={Position.GK_DEF}>{Position.GK_DEF}</option>
      </optgroup>
      <optgroup label="后卫">
        <option value={Position.CB}>{Position.CB}</option>
        <option value={Position.LB}>{Position.LB}</option>
        <option value={Position.RB}>{Position.RB}</option>
        <option value={Position.LWB}>{Position.LWB}</option>
        <option value={Position.RWB}>{Position.RWB}</option>
      </optgroup>
      <optgroup label="中场">
        <option value={Position.CAM}>{Position.CAM}</option>
        <option value={Position.CM}>{Position.CM}</option>
        <option value={Position.CDM}>{Position.CDM}</option>
      </optgroup>
      <optgroup label="前锋">
        <option value={Position.F9}>{Position.F9}</option>
        <option value={Position.ST}>{Position.ST}</option>
        <option value={Position.LW}>{Position.LW}</option>
        <option value={Position.RW}>{Position.RW}</option>
      </optgroup>
      <optgroup label="其他">
        <option value={Position.TBD}>{Position.TBD}</option>
      </optgroup>
    </select>
  );
};

const getPlayerAvgScore = (p: CampusPlayer): number => {
  const scores = [p.physicalScore, p.technicalScore, p.tacticalScore, p.matchScore, p.mentalScore].filter(
    (n): n is number => typeof n === 'number' && n > 0
  );
  return scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : -1;
};

export const CampusPlayersManager: React.FC<CampusPlayersManagerProps> = ({
  token,
  schools,
  teams,
  players,
  clubPlayersForLinking,
  canEditCampus,
  canExportPlayers,
  currentUserId,
  currentUserName,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [gradeClassFilter, setGradeClassFilter] = useState<string>('all');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [positionFilter, setPositionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState<PlayerSortField>('default');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // Batch Selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchTransferTargetId, setBatchTransferTargetId] = useState<string>('');
  const [isBatchTransferOpen, setIsBatchTransferOpen] = useState(false);

  // Player Edit/Create Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<CampusPlayer>>({});
  const [newEvalText, setNewEvalText] = useState('');
  const [newEvalStage, setNewEvalStage] = useState('阶段评估');
  const [submitting, setSubmitting] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [deleteTargetPlayer, setDeleteTargetPlayer] = useState<CampusPlayer | null>(null);

  // Excel Import Wizard State
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importSchoolId, setImportSchoolId] = useState('');
  const [importTeamId, setImportTeamId] = useState('');
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [duplicatePolicy, setDuplicatePolicy] = useState<'skip' | 'overwrite'>('skip');
  const [importing, setImporting] = useState(false);

  const schoolNameMap = useMemo(() => new Map(schools.map((s) => [s.id, s.name])), [schools]);
  const teamNameMap = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);

  const gradeClassOptions = useMemo(() => {
    const set = new Set<string>();
    players.forEach((p) => {
      if (p.isArchived) return;
      if (schoolFilter !== 'all' && p.schoolId !== schoolFilter) return;
      const gc = `${p.grade || ''}${p.className || ''}`.trim();
      if (gc) set.add(gc);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  }, [players, schoolFilter]);

  const legacyPositionOptions = useMemo(() => {
    const customSet = new Set<string>();
    players.forEach((p) => {
      if (p.isArchived) return;
      if (schoolFilter !== 'all' && p.schoolId !== schoolFilter) return;
      [p.position, p.secondaryPosition].forEach((raw) => {
        const pos = (raw || '').trim();
        if (pos && !CLUB_POSITIONS.includes(pos)) customSet.add(pos);
      });
    });
    return Array.from(customSet).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [players, schoolFilter]);

  const filteredPlayers = useMemo(() => {
    const list = players.filter((p) => {
      if (p.isArchived) return false;
      if (schoolFilter !== 'all' && p.schoolId !== schoolFilter) return false;
      if (gradeClassFilter !== 'all') {
        const gc = `${p.grade || ''}${p.className || ''}`.trim();
        if (gc !== gradeClassFilter) return false;
      }
      if (teamFilter !== 'all') {
        if (teamFilter === 'unassigned' && p.teamId) return false;
        if (teamFilter !== 'unassigned' && p.teamId !== teamFilter) return false;
      }
      if (positionFilter !== 'all') {
        const pos = (p.position || '').trim();
        const secPos = (p.secondaryPosition || '').trim();
        if (positionFilter.startsWith('group:')) {
          const kw = positionFilter.slice(6);
          if (!pos.includes(kw) && !secPos.includes(kw)) return false;
        } else if (pos !== positionFilter && secPos !== positionFilter) {
          return false;
        }
      }
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const sName = (schoolNameMap.get(p.schoolId) || '').toLowerCase();
        const tName = (teamNameMap.get(p.teamId || '') || '').toLowerCase();
        const match =
          p.name.toLowerCase().includes(q) ||
          sName.includes(q) ||
          tName.includes(q) ||
          `${p.grade || ''}${p.className || ''}`.toLowerCase().includes(q) ||
          (p.position || '').toLowerCase().includes(q) ||
          (p.secondaryPosition || '').toLowerCase().includes(q) ||
          (p.idCard || '').toLowerCase().includes(q) ||
          (p.studentId || '').toLowerCase().includes(q) ||
          String(p.jerseyNumber || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    if (sortField === 'default') return list;

    const dir = sortDirection === 'asc' ? 1 : -1;
    const cmpText = (a: string, b: string) => a.localeCompare(b, 'zh-CN', { numeric: true });

    return [...list].sort((a, b) => {
      let res = 0;
      switch (sortField) {
        case 'name':
          res = cmpText(a.name || '', b.name || '');
          break;
        case 'schoolGradeClass': {
          const sa = schoolNameMap.get(a.schoolId) || '';
          const sb = schoolNameMap.get(b.schoolId) || '';
          res = cmpText(sa, sb);
          if (res === 0) {
            const gca = `${a.grade || ''}${a.className || ''}`.trim();
            const gcb = `${b.grade || ''}${b.className || ''}`.trim();
            res = cmpText(gca, gcb);
          }
          if (res === 0) res = cmpText(a.name || '', b.name || '');
          break;
        }
        case 'team': {
          const ta = a.teamId ? teamNameMap.get(a.teamId) || '' : '未分队';
          const tb = b.teamId ? teamNameMap.get(b.teamId) || '' : '未分队';
          res = cmpText(ta, tb);
          if (res === 0) res = cmpText(a.name || '', b.name || '');
          break;
        }
        case 'position': {
          res = cmpText(a.position || Position.TBD, b.position || Position.TBD);
          if (res === 0) {
            res = cmpText(a.secondaryPosition || Position.TBD, b.secondaryPosition || Position.TBD);
          }
          if (res === 0) {
            const ja = Number(a.jerseyNumber) || 999;
            const jb = Number(b.jerseyNumber) || 999;
            res = ja - jb;
          }
          if (res === 0) res = cmpText(a.name || '', b.name || '');
          break;
        }
        case 'avgScore':
          res = getPlayerAvgScore(a) - getPlayerAvgScore(b);
          break;
        case 'status':
          res = cmpText(a.status || '', b.status || '');
          break;
        default:
          res = 0;
      }
      return res * dir;
    });
  }, [
    players,
    schoolFilter,
    gradeClassFilter,
    teamFilter,
    positionFilter,
    statusFilter,
    searchTerm,
    sortField,
    sortDirection,
    schoolNameMap,
    teamNameMap,
  ]);

  const handleToggleSort = (field: Exclude<PlayerSortField, 'default'>) => {
    if (sortField === field) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortField('default');
        setSortDirection('asc');
      }
    } else {
      setSortField(field);
      setSortDirection(field === 'avgScore' ? 'desc' : 'asc');
    }
  };

  const hasActiveFilters =
    schoolFilter !== 'all' ||
    gradeClassFilter !== 'all' ||
    teamFilter !== 'all' ||
    positionFilter !== 'all' ||
    statusFilter !== 'all' ||
    searchTerm.trim() !== '' ||
    sortField !== 'default';

  const handleResetFilters = () => {
    setSchoolFilter('all');
    setGradeClassFilter('all');
    setTeamFilter('all');
    setPositionFilter('all');
    setStatusFilter('all');
    setSearchTerm('');
    setSortField('default');
    setSortDirection('asc');
  };

  const renderSortIcon = (field: Exclude<PlayerSortField, 'default'>) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-gray-400 opacity-60 group-hover:opacity-100" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-bvb-black" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-bvb-black" />
    );
  };

  const openCreateModal = () => {
    setEditingPlayerId(null);
    setDraft({
      schoolId: schoolFilter !== 'all' ? schoolFilter : activeSchools[0]?.id || '',
      teamId: teamFilter !== 'all' && teamFilter !== 'unassigned' ? teamFilter : '',
      name: '',
      avatar: '',
      idCard: '',
      studentId: '',
      gender: '男',
      birthDate: '',
      grade: '',
      className: '',
      position: Position.TBD,
      secondaryPosition: Position.TBD,
      preferredFoot: '右脚',
      jerseyNumber: '',
      joinDate: new Date().toISOString().split('T')[0],
      status: '在训',
      isClubMember: false,
      linkedClubPlayerId: '',
      linkedClubPlayerName: '',
      physicalAbility: '',
      physicalScore: 6,
      technicalAbility: '',
      technicalScore: 6,
      tacticalUnderstanding: '',
      tacticalScore: 6,
      matchAbility: '',
      matchScore: 6,
      mentalAttitude: '',
      mentalScore: 6,
      characteristics: '',
      stageGoal: '',
      coachEvaluations: [],
    });
    setIsModalOpen(true);
  };

  const openEditModal = (p: CampusPlayer) => {
    setEditingPlayerId(p.id);
    const cloned = JSON.parse(JSON.stringify(p)) as CampusPlayer;
    setDraft({
      ...cloned,
      avatar: cloned.avatar || '',
      idCard: cloned.idCard || '',
      studentId: cloned.studentId || '',
      position: cloned.position || Position.TBD,
      secondaryPosition: cloned.secondaryPosition || Position.TBD,
    });
    setIsModalOpen(true);
  };

  const handleIdCardChange = (rawVal: string) => {
    const parsed = parseChineseIdCard(rawVal);
    setDraft((prev) => ({
      ...prev,
      idCard: parsed.normalized,
      ...(parsed.status === 'valid'
        ? {
            birthDate: parsed.birthDate,
            gender: parsed.gender || prev.gender,
          }
        : {}),
    }));
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError('请选择图片文件（支持 JPG、PNG、WebP）');
      return;
    }
    setUploadingAvatar(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 400,
        maxHeight: 400,
        quality: 0.82,
        mimeType: 'image/jpeg',
      });
      setDraft((prev) => ({ ...prev, avatar: compressed }));
    } catch {
      onError('头像图片读取或压缩失败，请更换图片后重试');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.schoolId || !draft.name?.trim()) {
      onError('请选择所属学校并填写球员姓名');
      return;
    }
    setSubmitting(true);
    try {
      if (editingPlayerId) {
        await updateCampusPlayer(token, editingPlayerId, draft);
      } else {
        await createCampusPlayer(token, draft);
      }
      await onRefresh();
      setIsModalOpen(false);
    } catch (err: any) {
      onError(err.message || '保存校园球员失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePlayer = (p: CampusPlayer) => {
    setDeleteTargetPlayer(p);
  };

  const handleConfirmDeletePlayer = async () => {
    const target = deleteTargetPlayer;
    if (!target) return;
    setDeleteTargetPlayer(null);
    setSelectedIds((prev) => prev.filter((id) => id !== target.id));
    if (editingPlayerId === target.id) {
      setIsModalOpen(false);
      setEditingPlayerId(null);
    }
    onPatchData?.((prev) => ({
      ...prev,
      players: prev.players.filter((item) => item.id !== target.id),
    }));
    try {
      await deleteCampusPlayer(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err.message || '删除校园球员失败');
    }
  };

  const handleDownloadTemplate = () => {
    const sample = [
      {
        姓名: '张小宇',
        身份证号: '52262520160512001X',
        学籍号码: 'G52262520160512001X',
        性别: '男',
        出生日期: '2016-05-12',
        年级: '三年级',
        班级: '2班',
        主位置: Position.ST,
        副位置: Position.LW,
        惯用脚: '右脚',
        球衣号码: 10,
        入队时间: new Date().toISOString().split('T')[0],
        球员特点: '速度快，门前嗅觉好',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '校园球员导入模板');
    XLSX.writeFile(wb, '校园足球_球员导入模板.xlsx');
  };

  const handleExcelFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target?.result;
        const wb = XLSX.read(data, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const jsonRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        if (jsonRows.length === 0) {
          onError('Excel 文件为空，未读取到数据行');
          return;
        }
        const headers = Object.keys(jsonRows[0]);
        setRawHeaders(headers);
        setRawRows(jsonRows);

        const autoMap: Record<string, string> = {};
        SYSTEM_FIELDS.forEach((f) => {
          const found = headers.find((h) =>
            f.aliases.some((alias) => h.trim().toLowerCase() === alias.toLowerCase())
          );
          if (found) autoMap[f.key] = found;
        });
        setColumnMapping(autoMap);
      } catch (err: any) {
        onError('解析 Excel 文件失败：' + (err?.message || '格式异常'));
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const mappedPreviewRows = useMemo(() => {
    const seenInFile = new Set<string>();
    return rawRows.map((row, idx) => {
      const getVal = (key: string) => {
        const col = columnMapping[key];
        return col ? String(row[col] ?? '').trim() : '';
      };
      const name = getVal('name');
      const parsedId = parseChineseIdCard(getVal('idCard'));
      const idCard = parsedId.normalized;
      const studentId = getVal('studentId').replace(/\s+/g, '').toUpperCase();
      const birthDate = getVal('birthDate') || parsedId.birthDate;
      const grade = getVal('grade');
      const className = getVal('className');
      const rawGender = getVal('gender');
      const gender: '男' | '女' = rawGender === '女' ? '女' : rawGender === '男' ? '男' : parsedId.gender || '男';

      const existsInDb = players.some(
        (p) =>
          p.schoolId === importSchoolId &&
          ((idCard && p.idCard === idCard) ||
            (studentId && p.studentId === studentId) ||
            (p.name === name &&
              ((birthDate && p.birthDate === birthDate) || (!birthDate && grade && p.grade === grade && p.className === className))))
      );
      const fileKey = idCard ? `id::${idCard}` : studentId ? `sid::${studentId}` : `${name}::${birthDate || `${grade}-${className}`}`;
      const isFileDup = Boolean(name) && seenInFile.has(fileKey);
      if (name) seenInFile.add(fileKey);

      return {
        rowNum: idx + 2,
        name,
        idCard,
        studentId,
        gender,
        birthDate,
        grade,
        className,
        position: getVal('position') || Position.TBD,
        secondaryPosition: getVal('secondaryPosition') || Position.TBD,
        preferredFoot: getVal('preferredFoot') || '右脚',
        jerseyNumber: getVal('jerseyNumber'),
        joinDate: getVal('joinDate'),
        characteristics: getVal('characteristics'),
        isDuplicate: existsInDb || isFileDup,
        duplicateReason: existsInDb ? '系统已有档案' : isFileDup ? '表格内重复行' : '',
      };
    });
  }, [rawRows, columnMapping, players, importSchoolId]);

  const duplicateCount = useMemo(
    () => mappedPreviewRows.filter((r) => r.isDuplicate).length,
    [mappedPreviewRows]
  );

  const handleConfirmImport = async () => {
    if (!importSchoolId) {
      onError('请先选择导入目标学校');
      return;
    }
    if (!columnMapping.name) {
      onError('请匹配“姓名”字段列');
      return;
    }
    const validRows = mappedPreviewRows.filter((r) => r.name.trim() !== '');
    if (validRows.length === 0) {
      onError('没有可导入的有效球员姓名行');
      return;
    }
    if (
      !window.confirm(
        `确认向「${schools.find((s) => s.id === importSchoolId)?.name || '目标学校'}」导入 ${validRows.length} 条记录吗？（重复记录策略：${
          duplicatePolicy === 'skip' ? '跳过重复' : '覆盖更新'
        }）`
      )
    ) {
      return;
    }

    setImporting(true);
    try {
      const res = await batchImportCampusPlayers(token, {
        schoolId: importSchoolId,
        teamId: importTeamId || undefined,
        rows: validRows,
        duplicatePolicy,
      });
      await onRefresh();
      setIsImportOpen(false);
      setRawHeaders([]);
      setRawRows([]);
      window.alert(`导入完成：新增 ${res.createdCount} 人，更新 ${res.updatedCount} 人，跳过 ${res.skippedCount} 人。`);
    } catch (err: any) {
      onError(err.message || '批量导入失败');
    } finally {
      setImporting(false);
    }
  };

  const handleExportExcel = async () => {
    if (!window.confirm('未成年球员名单属于敏感个人信息，确认在授权范围内导出 Excel 名单吗？本次导出将被记录审计日志。')) {
      return;
    }
    try {
      const res = await exportCampusPlayersAuthorized(token, {
        schoolId: schoolFilter,
        teamId: teamFilter !== 'unassigned' ? teamFilter : undefined,
      });
      const exportRows = res.players.map((p) => ({
        学校: schools.find((s) => s.id === p.schoolId)?.name || '',
        校队: teams.find((t) => t.id === p.teamId)?.name || '未分队',
        姓名: p.name,
        身份证号: p.idCard || '',
        学籍号码: p.studentId || '',
        性别: p.gender,
        出生日期: p.birthDate,
        年级: p.grade,
        班级: p.className,
        主位置: p.position || Position.TBD,
        副位置: p.secondaryPosition || Position.TBD,
        惯用脚: p.preferredFoot,
        球衣号码: p.jerseyNumber ?? '',
        入队时间: p.joinDate,
        状态: p.status,
        是否俱乐部学员: p.isClubMember ? `是(${p.linkedClubPlayerName || '已关联'})` : '否',
        特点: p.characteristics,
        培养目标: p.stageGoal,
      }));
      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '校园球员名册');
      XLSX.writeFile(wb, `校园足球_球员名册_${new Date().toISOString().split('T')[0]}.xlsx`);
      await onRefresh();
    } catch (err: any) {
      onError(err.message || '导出失败');
    }
  };

  const handleBatchTransferSubmit = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`确认批量调整所选 ${selectedIds.length} 名球员的校队归属吗？`)) return;
    try {
      await batchTransferCampusPlayers(token, {
        playerIds: selectedIds,
        targetTeamId: batchTransferTargetId || undefined,
        reason: '校园球员库批量调整校队归属',
      });
      setSelectedIds([]);
      setIsBatchTransferOpen(false);
      await onRefresh();
    } catch (err: any) {
      onError(err.message || '批量调整校队归属失败');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative min-w-[210px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="搜索姓名、学校、年级班级、位置、号码..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-bvb-black"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> 重置筛选/排序
              </button>
            )}
            {canEditCampus && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setIsBatchTransferOpen(true)}
                className="px-3 py-2 bg-gray-900 text-bvb-yellow text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" /> 批量调配 ({selectedIds.length})
              </button>
            )}
            {canExportPlayers && (
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> 导出Excel
              </button>
            )}
            {canEditCampus && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setImportSchoolId(schoolFilter !== 'all' ? schoolFilter : activeSchools[0]?.id || '');
                    setImportTeamId('');
                    setRawHeaders([]);
                    setRawRows([]);
                    setIsImportOpen(true);
                  }}
                  disabled={activeSchools.length === 0}
                  className="px-3 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 text-xs font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Upload className="w-3.5 h-3.5" /> Excel导入
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  disabled={activeSchools.length === 0}
                  className="px-4 py-2 bg-bvb-yellow text-bvb-black text-xs font-black rounded-xl hover:brightness-95 flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" /> 新增球员
                </button>
              </>
            )}
          </div>
        </div>

        {/* Multi-dimension Filter & Sort Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-gray-100">
          <select
            value={schoolFilter}
            onChange={(e) => {
              setSchoolFilter(e.target.value);
              setGradeClassFilter('all');
              setTeamFilter('all');
            }}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none font-medium text-gray-800"
          >
            <option value="all">全部合作学校</option>
            {activeSchools.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            value={gradeClassFilter}
            onChange={(e) => setGradeClassFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none font-medium text-gray-800"
          >
            <option value="all">全部年级班级</option>
            {gradeClassOptions.map((gc) => (
              <option key={gc} value={gc}>{gc}</option>
            ))}
          </select>

          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none font-medium text-gray-800"
          >
            <option value="all">全部校队</option>
            <option value="unassigned">未分队待选</option>
            {teams
              .filter((t) => t.status !== 'archived' && (schoolFilter === 'all' || t.schoolId === schoolFilter))
              .map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
          </select>

          <select
            value={positionFilter}
            onChange={(e) => setPositionFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none font-medium text-gray-800"
          >
            <option value="all">全部位置</option>
            <optgroup label="按位置大类筛选（含主/副位置）">
              {POSITION_GROUPS.map((kw) => (
                <option key={`grp-${kw}`} value={`group:${kw}`}>包含：{kw}</option>
              ))}
            </optgroup>
            <optgroup label="按具体标准位置筛选（含主/副位置）">
              {CLUB_POSITIONS.map((pos) => (
                <option key={`std-${pos}`} value={pos}>{pos}</option>
              ))}
            </optgroup>
            {legacyPositionOptions.length > 0 && (
              <optgroup label="原导入位置记录">
                {legacyPositionOptions.map((pos) => (
                  <option key={`legacy-${pos}`} value={pos}>{pos}</option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none font-medium text-gray-800"
          >
            <option value="all">全部状态</option>
            {PLAYER_STATUSES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <select
              value={sortField === 'default' ? 'default' : `${sortField}:${sortDirection}`}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'default') {
                  setSortField('default');
                  setSortDirection('asc');
                } else {
                  const [f, d] = v.split(':') as [Exclude<PlayerSortField, 'default'>, SortDirection];
                  setSortField(f);
                  setSortDirection(d);
                }
              }}
              className="w-full text-xs bg-amber-50/70 border border-amber-200 rounded-xl px-2.5 py-2 outline-none font-bold text-gray-900"
            >
              <option value="default">排序：默认顺序</option>
              <option value="schoolGradeClass:asc">学校/年级班级 ↑ (升序)</option>
              <option value="schoolGradeClass:desc">学校/年级班级 ↓ (降序)</option>
              <option value="team:asc">所属校队 ↑ (升序)</option>
              <option value="team:desc">所属校队 ↓ (降序)</option>
              <option value="position:asc">场上位置 ↑ (升序)</option>
              <option value="position:desc">场上位置 ↓ (降序)</option>
              <option value="name:asc">姓名 ↑ (A-Z)</option>
              <option value="avgScore:desc">能力均分 ↓ (高到低)</option>
              <option value="status:asc">球员状态 ↑</option>
            </select>
          </div>
        </div>
      </div>

      {/* Independent Boundary Note */}
      <div className="text-[11px] text-gray-500 px-1 flex flex-wrap items-center justify-between gap-2">
        <span>校园球员档案独立建档、独立统计，不自动计入俱乐部学员人数与收费体系；如需关联同人俱乐部学员请在详情中人工确认。</span>
        <span className="font-mono font-semibold text-gray-700">当前筛选：{filteredPlayers.length} 名校园球员</span>
      </div>

      {/* Players Table */}
      {filteredPlayers.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center space-y-2">
          <Shirt className="w-10 h-10 text-gray-300 mx-auto" />
          <p className="text-sm font-bold text-gray-700">暂无校园球员记录</p>
          <p className="text-xs text-gray-400">可点击右上角“新增球员”或使用“Excel导入”快速建档。</p>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold select-none">
                  {canEditCampus && (
                    <th className="py-3 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        checked={filteredPlayers.length > 0 && filteredPlayers.every((p) => selectedIds.includes(p.id))}
                        onChange={(e) => {
                          const visibleIds = filteredPlayers.map((p) => p.id);
                          if (e.target.checked) {
                            setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
                          } else {
                            setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
                          }
                        }}
                      />
                    </th>
                  )}
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('name')}
                      className="group inline-flex items-center gap-1 hover:text-gray-900 font-semibold"
                    >
                      姓名 / 性别 {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('schoolGradeClass')}
                      className="group inline-flex items-center gap-1 hover:text-gray-900 font-semibold"
                    >
                      学校与年级班级 {renderSortIcon('schoolGradeClass')}
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('team')}
                      className="group inline-flex items-center gap-1 hover:text-gray-900 font-semibold"
                    >
                      所属校队 {renderSortIcon('team')}
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('position')}
                      className="group inline-flex items-center gap-1 hover:text-gray-900 font-semibold"
                    >
                      位置 / 号码 {renderSortIcon('position')}
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('avgScore')}
                      className="group inline-flex items-center gap-1 hover:text-gray-900 font-semibold"
                    >
                      能力均分 {renderSortIcon('avgScore')}
                    </button>
                  </th>
                  <th className="py-3 px-3">俱乐部关联</th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('status')}
                      className="group inline-flex items-center gap-1 hover:text-gray-900 font-semibold"
                    >
                      状态 {renderSortIcon('status')}
                    </button>
                  </th>
                  <th className="py-3 pr-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredPlayers.map((p) => {
                  const s = schools.find((x) => x.id === p.schoolId);
                  const t = teams.find((x) => x.id === p.teamId);
                  const scores = [p.physicalScore, p.technicalScore, p.tacticalScore, p.matchScore, p.mentalScore].filter(
                    (n): n is number => typeof n === 'number' && n > 0
                  );
                  const avg = scores.length > 0 ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '-';
                  return (
                    <tr key={p.id} className="hover:bg-gray-50/70 transition-colors">
                      {canEditCampus && (
                        <td className="py-3 pl-4 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(p.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <CampusPlayerAvatar
                            avatar={p.avatar}
                            name={p.name}
                            gender={p.gender}
                            sizeClass="w-9 h-9 md:w-10 md:h-10"
                            textClass="text-sm"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-gray-900 flex items-center gap-1.5">
                              <span className="truncate max-w-[120px] md:max-w-none">{p.name}</span>
                              <span
                                className={`text-[9px] px-1.5 py-0.5 rounded-full font-black leading-none ${
                                  p.gender === '女'
                                    ? 'bg-pink-50 text-pink-500 border border-pink-100'
                                    : 'bg-blue-50 text-blue-500 border border-blue-100'
                                }`}
                              >
                                {p.gender === '女' ? '♀' : '♂'}
                              </span>
                            </div>
                            <div className="text-[11px] text-gray-500 flex items-center gap-1.5 mt-0.5">
                              {p.jerseyNumber ? (
                                <span className="font-mono font-bold text-gray-600">#{p.jerseyNumber}</span>
                              ) : null}
                              <span>{p.birthDate || '生日未填'}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-gray-800">{s?.name || '-'}</div>
                        <div className="text-[11px] text-gray-500">{p.grade}{p.className}</div>
                      </td>
                      <td className="py-3 px-3 text-gray-700 font-medium">{t?.name || '待分队'}</td>
                      <td className="py-3 px-3 text-gray-700">
                        <div className="flex flex-wrap items-center gap-1 font-semibold text-gray-800">
                          <span>{p.position || Position.TBD}</span>
                          {p.secondaryPosition && p.secondaryPosition !== Position.TBD && p.secondaryPosition !== '待定' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                              副: {p.secondaryPosition}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {p.jerseyNumber ? `#${p.jerseyNumber}` : '未定号'} · {p.preferredFoot}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums font-bold text-gray-800">{avg}</td>
                      <td className="py-3 px-3">
                        {p.isClubMember ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
                            <Link2 className="w-3 h-3" /> {p.linkedClubPlayerName || '已关联俱乐部'}
                          </span>
                        ) : (
                          <span className="text-gray-400">校园档案</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-semibold text-gray-700">{p.status}</td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="p-1.5 text-gray-600 hover:text-bvb-black hover:bg-gray-100 rounded-lg inline-flex"
                          title="查看/编辑档案"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canEditCampus && (
                          <button
                            type="button"
                            onClick={() => handleDeletePlayer(p)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg inline-flex ml-1"
                            title="删除档案"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Batch Transfer Modal */}
      {isBatchTransferOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-bold text-base text-gray-900">批量调整校园球员校队归属</h3>
            <p className="text-xs text-gray-500">已勾选 {selectedIds.length} 名校园球员。请选择目标校队（同校有效）：</p>
            <select
              value={batchTransferTargetId}
              onChange={(e) => setBatchTransferTargetId(e.target.value)}
              className="w-full text-xs border border-gray-200 rounded-xl px-3 py-2.5"
            >
              <option value="">移出当前校队（待分队池）</option>
              {teams.filter((t) => t.status !== 'archived').map((t) => (
                <option key={t.id} value={t.id}>
                  {schools.find((s) => s.id === t.schoolId)?.name} - {t.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setIsBatchTransferOpen(false)} className="px-4 py-2 text-xs font-bold text-gray-600">
                取消
              </button>
              <button type="button" onClick={handleBatchTransferSubmit} className="px-4 py-2 text-xs font-black bg-bvb-yellow text-bvb-black rounded-xl">
                确认调整
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Player Profile Create/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-base">{editingPlayerId ? '校园球员完整档案' : '新建校园球员档案'}</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePlayer} className="p-6 overflow-y-auto space-y-5 text-xs">
              {/* Player Avatar Upload Header */}
              <div className="flex flex-col sm:flex-row items-center gap-4 bg-gray-50 border border-gray-200 rounded-2xl p-4">
                <div className="relative group shrink-0">
                  <CampusPlayerAvatar
                    avatar={draft.avatar}
                    name={draft.name || '新球员'}
                    gender={draft.gender}
                    sizeClass="w-20 h-20 md:w-24 md:h-24"
                    textClass="text-2xl"
                    className="border-4 border-bvb-yellow shadow-md"
                  />
                  {canEditCampus && (
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="absolute inset-0 rounded-full bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      title={draft.avatar ? '更换头像' : '上传头像'}
                    >
                      <Camera className="w-5 h-5 text-white mb-0.5" />
                      <span className="text-[10px] text-white font-bold">
                        {uploadingAvatar ? '处理中...' : draft.avatar ? '更换头像' : '上传头像'}
                      </span>
                    </button>
                  )}
                  {draft.jerseyNumber ? (
                    <div className="absolute -bottom-1 -right-1 w-7 h-7 bg-bvb-black text-bvb-yellow rounded-full flex items-center justify-center font-mono font-black border-2 border-white text-[11px] shadow-xs">
                      {draft.jerseyNumber}
                    </div>
                  ) : null}
                </div>

                <div className="flex-1 text-center sm:text-left space-y-2">
                  <div>
                    <div className="font-bold text-sm text-gray-900">校园球员头像照片</div>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      支持上传球员个人半身/头像照片（自动压缩至轻量规格保存）；未上传时将显示默认姓名首字头像。
                    </p>
                  </div>
                  {canEditCampus && (
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleAvatarFileChange}
                      />
                      <button
                        type="button"
                        disabled={uploadingAvatar}
                        onClick={() => avatarInputRef.current?.click()}
                        className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingAvatar ? '图片压缩中...' : draft.avatar ? '更换头像' : '上传头像'}
                      </button>
                      {draft.avatar && (
                        <button
                          type="button"
                          onClick={() => setDraft((prev) => ({ ...prev, avatar: '' }))}
                          className="px-3 py-1.5 bg-white border border-gray-200 text-gray-600 hover:text-red-600 hover:border-red-200 font-bold rounded-lg inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> 移除头像
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">所属合作学校 *</label>
                  <select
                    required
                    disabled={Boolean(editingPlayerId)}
                    value={draft.schoolId || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, schoolId: e.target.value, teamId: '' }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="">请选择学校</option>
                    {activeSchools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">所属校队</label>
                  <select
                    value={draft.teamId || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, teamId: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="">暂未分队</option>
                    {teams
                      .filter((t) => t.schoolId === draft.schoolId && t.status !== 'archived')
                      .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">球员状态</label>
                  <select
                    value={draft.status || '在训'}
                    onChange={(e) => setDraft((p) => ({ ...p, status: e.target.value as CampusPlayerStatus }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    {PLAYER_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-3">
                  <label className="block font-bold text-gray-700 mb-1">姓名 *</label>
                  <input
                    required
                    value={draft.name || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div className="md:col-span-6">
                  <label className="font-bold text-gray-700 mb-1 flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-gray-500" />
                    <span>身份证号码</span>
                    <span className="text-[10px] font-normal text-gray-400">（自动识别出生年月与性别）</span>
                  </label>
                  <input
                    value={draft.idCard || ''}
                    maxLength={18}
                    onChange={(e) => handleIdCardChange(e.target.value)}
                    placeholder="输入18位身份证号码，自动识别出生年月"
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2 font-mono tracking-wide focus:border-bvb-black outline-none"
                  />
                  {(() => {
                    const parsed = parseChineseIdCard(draft.idCard);
                    if (parsed.status === 'valid') {
                      return (
                        <div className="mt-1 text-[11px] text-emerald-700 font-semibold flex flex-wrap items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            已识别出生年月：{parsed.birthYearMonth}（{parsed.birthDate}）· 性别：{parsed.gender} · {parsed.age}岁
                          </span>
                        </div>
                      );
                    }
                    if (parsed.status === 'incomplete') {
                      return (
                        <div className="mt-1 text-[11px] text-gray-400">
                          已输入 {parsed.normalized.length}/18 位，输满18位自动识别出生年月
                        </div>
                      );
                    }
                    if (parsed.status === 'invalid_date' || parsed.status === 'invalid_format') {
                      return (
                        <div className="mt-1 text-[11px] text-amber-600 font-medium">
                          身份证格式或出生日期段有误，请核对号码（也可手动修改下方出生日期）
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>
                <div className="md:col-span-3">
                  <label className="block font-bold text-gray-700 mb-1">入队时间</label>
                  <input
                    type="date"
                    value={draft.joinDate || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, joinDate: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">性别</label>
                  <select
                    value={draft.gender || '男'}
                    onChange={(e) => setDraft((p) => ({ ...p, gender: e.target.value as '男' | '女' }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="男">男</option>
                    <option value="女">女</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">出生日期</label>
                  <input
                    type="date"
                    value={draft.birthDate || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, birthDate: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                  {draft.birthDate && formatBirthYearMonth(draft.birthDate) && (
                    <div className="mt-1 text-[11px] text-gray-500 font-medium">
                      出生年月：{formatBirthYearMonth(draft.birthDate)}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">年级</label>
                  <input
                    value={draft.grade || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, grade: e.target.value }))}
                    placeholder="如 三年级"
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">班级</label>
                  <input
                    value={draft.className || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, className: e.target.value }))}
                    placeholder="如 2班"
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">学籍号码</label>
                  <input
                    value={draft.studentId || ''}
                    maxLength={40}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, studentId: e.target.value.replace(/\s+/g, '').toUpperCase() }))
                    }
                    placeholder="如全国学籍号 G+身份证号"
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2 font-mono tracking-wide focus:border-bvb-black outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">惯用脚</label>
                  <select
                    value={draft.preferredFoot || '右脚'}
                    onChange={(e) => setDraft((p) => ({ ...p, preferredFoot: e.target.value as any }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="右脚">右脚</option>
                    <option value="左脚">左脚</option>
                    <option value="双脚">双脚</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">球衣号码</label>
                  <input
                    value={draft.jerseyNumber ?? ''}
                    onChange={(e) => setDraft((p) => ({ ...p, jerseyNumber: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">主位置</label>
                  <CampusPositionSelect
                    value={draft.position || Position.TBD}
                    onChange={(val) => setDraft((p) => ({ ...p, position: val }))}
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">副位置</label>
                  <CampusPositionSelect
                    value={draft.secondaryPosition || Position.TBD}
                    onChange={(val) => setDraft((p) => ({ ...p, secondaryPosition: val }))}
                  />
                </div>
              </div>

              {/* Explicit Manual Club Link Section */}
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-bold text-gray-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.isClubMember)}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          isClubMember: e.target.checked,
                          linkedClubPlayerId: e.target.checked ? p.linkedClubPlayerId : undefined,
                          linkedClubPlayerName: e.target.checked ? p.linkedClubPlayerName : undefined,
                        }))
                      }
                    />
                    <span>是否为顽石之光俱乐部在训学员（人工确认关联）</span>
                  </label>
                  <span className="text-[11px] text-amber-800">仅建立关联标识，双方业务/课时/比赛记录独立，绝不自动合并</span>
                </div>
                {draft.isClubMember && (
                  <select
                    value={draft.linkedClubPlayerId || ''}
                    onChange={(e) => {
                      const cp = clubPlayersForLinking.find((x) => x.id === e.target.value);
                      setDraft((p) => ({
                        ...p,
                        linkedClubPlayerId: e.target.value,
                        linkedClubPlayerName: cp ? `${cp.name} (${cp.teamName})` : '',
                      }));
                    }}
                    className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2"
                  >
                    <option value="">-- 请人工选择对应的俱乐部学员档案 --</option>
                    {clubPlayersForLinking.map((cp) => (
                      <option key={cp.id} value={cp.id}>
                        {cp.name} · {cp.teamName} {cp.birthDate ? `(${cp.birthDate})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* 5 Professional Dimensions */}
              <div className="border-t border-gray-100 pt-4 space-y-3">
                <h4 className="font-bold text-gray-900">球员专业发展档案（校园专属）</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[
                    { textKey: 'physicalAbility', scoreKey: 'physicalScore', label: '身体能力' },
                    { textKey: 'technicalAbility', scoreKey: 'technicalScore', label: '技术能力' },
                    { textKey: 'tacticalUnderstanding', scoreKey: 'tacticalScore', label: '战术理解' },
                    { textKey: 'matchAbility', scoreKey: 'matchScore', label: '比赛能力' },
                    { textKey: 'mentalAttitude', scoreKey: 'mentalScore', label: '心理及训练态度' },
                  ].map((dim) => (
                    <div key={dim.textKey} className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-gray-800">{dim.label}</span>
                        <select
                          value={(draft as any)[dim.scoreKey] || 6}
                          onChange={(e) => setDraft((p) => ({ ...p, [dim.scoreKey]: Number(e.target.value) }))}
                          className="bg-white border border-gray-200 rounded px-2 py-0.5 font-mono font-bold"
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => <option key={v} value={v}>{v} 分</option>)}
                        </select>
                      </div>
                      <input
                        value={(draft as any)[dim.textKey] || ''}
                        onChange={(e) => setDraft((p) => ({ ...p, [dim.textKey]: e.target.value }))}
                        placeholder={`记录${dim.label}观察描述...`}
                        className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">球员特点</label>
                    <textarea
                      rows={2}
                      value={draft.characteristics || ''}
                      onChange={(e) => setDraft((p) => ({ ...p, characteristics: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg p-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">阶段性培养目标</label>
                    <textarea
                      rows={2}
                      value={draft.stageGoal || ''}
                      onChange={(e) => setDraft((p) => ({ ...p, stageGoal: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg p-2.5"
                    />
                  </div>
                </div>
              </div>

              {/* Coach Evaluations Log */}
              {canEditCampus && (
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2">
                  <div className="font-bold text-gray-800">发展评估及教练评价记录</div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={newEvalStage}
                      onChange={(e) => setNewEvalStage(e.target.value)}
                      placeholder="阶段（如 2026秋季期中）"
                      className="w-36 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                    />
                    <input
                      value={newEvalText}
                      onChange={(e) => setNewEvalText(e.target.value)}
                      placeholder="填写教练阶段发展评价..."
                      className="flex-1 min-w-[200px] bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newEvalText.trim()) return;
                        const entry = {
                          id: `cev-${Date.now()}`,
                          date: new Date().toISOString().split('T')[0],
                          stage: newEvalStage.trim() || '阶段评估',
                          evaluation: newEvalText.trim(),
                          coachId: currentUserId,
                          coachName: currentUserName,
                        };
                        setDraft((p) => ({ ...p, coachEvaluations: [entry, ...(p.coachEvaluations || [])] }));
                        setNewEvalText('');
                      }}
                      className="px-3 py-1.5 bg-bvb-black text-bvb-yellow font-bold rounded-lg"
                    >
                      添加评价
                    </button>
                  </div>
                  {(draft.coachEvaluations || []).map((ev) => (
                    <div key={ev.id} className="bg-white p-2.5 rounded-lg border border-gray-100 flex justify-between gap-2">
                      <div>
                        <span className="font-bold text-gray-900">[{ev.stage}]</span> {ev.evaluation}
                      </div>
                      <span className="text-gray-400 font-mono shrink-0">{ev.date} · {ev.coachName}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600 font-bold rounded-xl hover:bg-gray-100">
                  取消
                </button>
                {canEditCampus && (
                  <button type="submit" disabled={submitting} className="px-5 py-2 bg-bvb-yellow text-bvb-black font-black rounded-xl hover:brightness-95">
                    {submitting ? '保存中...' : '保存球员档案'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Excel Batch Import Wizard Modal */}
      {isImportOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-bvb-black text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-bvb-yellow" />
                <h3 className="font-bold text-base">校园球员 Excel 名单批量导入（预览、字段匹配与查重）</h3>
              </div>
              <button type="button" onClick={() => setIsImportOpen(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs flex-1">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-gray-50 border border-gray-200 rounded-xl p-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">目标合作学校 *</label>
                  <select
                    value={importSchoolId}
                    onChange={(e) => {
                      setImportSchoolId(e.target.value);
                      setImportTeamId('');
                    }}
                    className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="">请选择学校</option>
                    {activeSchools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">直接归属校队（可选）</label>
                  <select
                    value={importTeamId}
                    onChange={(e) => setImportTeamId(e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="">暂不分队</option>
                    {teams
                      .filter((t) => t.schoolId === importSchoolId && t.status !== 'archived')
                      .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div className="flex flex-col justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="px-3 py-2 bg-white border border-gray-200 hover:bg-gray-100 rounded-lg font-bold text-gray-700 flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> 下载标准导入模板
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-800 mb-2">1. 选择 Excel / CSV 名单文件 (.xlsx / .xls / .csv)</label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileSelect}
                  className="block w-full text-xs text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-bvb-black file:text-bvb-yellow hover:file:opacity-90 cursor-pointer"
                />
              </div>

              {rawHeaders.length > 0 && (
                <>
                  {/* Step 2: Field Mapping */}
                  <div className="border border-gray-200 rounded-xl p-4 space-y-3">
                    <div className="font-bold text-gray-900">2. 字段列匹配检查</div>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                      {SYSTEM_FIELDS.map((f) => (
                        <div key={f.key}>
                          <label className="block text-[11px] font-bold text-gray-600 mb-1">
                            {f.label} {f.required && <span className="text-red-500">*</span>}
                          </label>
                          <select
                            value={columnMapping[f.key] || ''}
                            onChange={(e) => setColumnMapping((p) => ({ ...p, [f.key]: e.target.value }))}
                            className="w-full border border-gray-200 rounded-lg px-2 py-1.5 bg-gray-50"
                          >
                            <option value="">（忽略此项）</option>
                            {rawHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Step 3: Duplicate Policy + Preview */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-gray-900 flex items-center gap-2">
                        <span>3. 数据预览与重复记录检查（共读取 {mappedPreviewRows.length} 行）</span>
                        {duplicateCount > 0 ? (
                          <span className="text-amber-700 inline-flex items-center gap-1 font-bold">
                            <AlertTriangle className="w-3.5 h-3.5" /> 检测到 {duplicateCount} 条疑似重复
                          </span>
                        ) : (
                          <span className="text-green-700 inline-flex items-center gap-1 font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> 未发现重复记录
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-semibold">重复记录处理：</span>
                        <select
                          value={duplicatePolicy}
                          onChange={(e) => setDuplicatePolicy(e.target.value as 'skip' | 'overwrite')}
                          className="border border-gray-200 rounded-lg px-2.5 py-1 bg-white font-bold"
                        >
                          <option value="skip">自动跳过重复记录</option>
                          <option value="overwrite">覆盖更新同名记录</option>
                        </select>
                      </div>
                    </div>

                    <div className="border border-gray-200 rounded-xl overflow-x-auto max-h-60">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-gray-50 border-b border-gray-200 text-gray-500">
                            <th className="py-2 px-3">行号</th>
                            <th className="py-2 px-3">姓名</th>
                            <th className="py-2 px-3">身份证号</th>
                            <th className="py-2 px-3">学籍号码</th>
                            <th className="py-2 px-3">性别</th>
                            <th className="py-2 px-3">出生日期</th>
                            <th className="py-2 px-3">年级班级</th>
                            <th className="py-2 px-3">主 / 副位置</th>
                            <th className="py-2 px-3">查重状态</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {mappedPreviewRows.slice(0, 50).map((r) => (
                            <tr key={r.rowNum} className={r.isDuplicate ? 'bg-amber-50/50' : ''}>
                              <td className="py-2 px-3 font-mono text-gray-400">{r.rowNum}</td>
                              <td className="py-2 px-3 font-bold text-gray-900">{r.name || <span className="text-red-500">空</span>}</td>
                              <td className="py-2 px-3 font-mono text-gray-600">{r.idCard || '-'}</td>
                              <td className="py-2 px-3 font-mono text-gray-600">{r.studentId || '-'}</td>
                              <td className="py-2 px-3">{r.gender}</td>
                              <td className="py-2 px-3 font-mono">{r.birthDate || '-'}</td>
                              <td className="py-2 px-3">{r.grade}{r.className}</td>
                              <td className="py-2 px-3">
                                {r.position}
                                {r.secondaryPosition && r.secondaryPosition !== Position.TBD ? ` / ${r.secondaryPosition}` : ''}
                              </td>
                              <td className="py-2 px-3">
                                {r.isDuplicate ? (
                                  <span className="text-amber-700 font-bold">{r.duplicateReason}</span>
                                ) : (
                                  <span className="text-green-700 font-semibold">可导入</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button type="button" onClick={() => setIsImportOpen(false)} className="px-4 py-2 text-xs font-bold text-gray-600 rounded-xl hover:bg-gray-200">
                取消
              </button>
              <button
                type="button"
                disabled={importing || rawRows.length === 0}
                onClick={handleConfirmImport}
                className="px-5 py-2 bg-bvb-yellow text-bvb-black text-xs font-black rounded-xl hover:brightness-95 disabled:opacity-40"
              >
                {importing ? '导入写入中...' : '确认批量导入'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Player Confirmation Modal */}
      {deleteTargetPlayer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除校园球员档案？</h3>
            <p className="text-xs text-gray-600">
              确定要永久删除校园球员「{deleteTargetPlayer.name}」档案吗？操作将写入审计日志。
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTargetPlayer(null)}
                className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePlayer}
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
