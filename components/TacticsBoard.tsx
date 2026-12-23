import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { Stage, Layer, Image as KonvaImage, Circle, Text, Line, Arrow, Group, Rect } from 'react-konva';
import useImage from 'use-image';
import {
  Player,
  TacticsBoardData,
  TacticsPlayer,
  TacticsDrawing,
  FormationTemplate,
  GameFormat,
  Team,
  User,
  Position,
  CampusSchool,
  CampusTeam,
  CampusPlayer,
  TacticsPitchStyle,
} from '../types';
import {
  Trash2,
  Undo,
  RotateCcw,
  Save,
  Download,
  Users as UsersIcon,
  Layout as LayoutIcon,
  MousePointer2,
  Type,
  ArrowUpRight,
  Spline,
  Highlighter,
  Target,
  Info,
  Maximize2,
  Minimize2,
  RefreshCw,
  ChevronLeft,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { FORMATIONS } from '../tacticsConstants';
import {
  TACTICS_PITCH_WIDTH,
  TACTICS_PITCH_HEIGHT,
  LEGACY_PITCH_WIDTH,
  LEGACY_PITCH_HEIGHT,
  PITCH_STYLES,
  buildVerticalPitchCanvas,
} from '../utils/tacticsPitch';
import { authenticateCampusUser, fetchCampusBootstrap } from '../services/campusService';
import { CampusPlayerAvatar } from './CampusFootball/CampusPlayerAvatar';

interface TacticsBoardProps {
  players: Player[];
  teams: Team[];
  initialData?: TacticsBoardData;
  onSave: (data: TacticsBoardData, title: string) => void;
  onBack?: () => void;
  currentUser?: User | null;
  campusToken?: string | null;
  onCampusTokenAcquired?: (token: string) => void;
}

interface BoardRosterPlayer {
  id: string;
  source: 'club' | 'campus';
  name: string;
  displayNumber: string;
  numericNumber?: number;
  position: string;
  secondaryPosition?: string;
  ageOrGrade: string;
  preferredFoot: string;
  height?: number;
  weight?: number;
  avatar?: string;
  gender?: '男' | '女';
  teamKey: string;
  teamLabel?: string;
}

const calcAgeFromBirthDate = (birthDate?: string): number | null => {
  if (!birthDate) return null;
  const parsed = new Date(birthDate);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const m = now.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < parsed.getDate())) {
    age--;
  }
  return age >= 0 && age < 100 ? age : null;
};

const normalizeFoot = (foot?: string): string => {
  const cleaned = (foot || '').trim();
  if (!cleaned) return '';
  return cleaned.endsWith('脚') ? cleaned : `${cleaned}脚`;
};

const POSITION_SORT_RANK: Record<string, { rank: number; group: string }> = {
  [Position.GK_ATT]: { rank: 10, group: '守门员' },
  [Position.GK_DEF]: { rank: 11, group: '守门员' },
  守门员: { rank: 12, group: '守门员' },
  门将: { rank: 12, group: '守门员' },
  GK: { rank: 12, group: '守门员' },
  [Position.CB]: { rank: 20, group: '后卫' },
  CB: { rank: 20, group: '后卫' },
  [Position.LB]: { rank: 21, group: '后卫' },
  LB: { rank: 21, group: '后卫' },
  [Position.RB]: { rank: 22, group: '后卫' },
  RB: { rank: 22, group: '后卫' },
  [Position.LWB]: { rank: 23, group: '后卫' },
  LWB: { rank: 23, group: '后卫' },
  [Position.RWB]: { rank: 24, group: '后卫' },
  RWB: { rank: 24, group: '后卫' },
  后卫: { rank: 25, group: '后卫' },
  边后卫: { rank: 25, group: '后卫' },
  DF: { rank: 25, group: '后卫' },
  [Position.CDM]: { rank: 30, group: '中场' },
  后腰: { rank: 30, group: '中场' },
  CDM: { rank: 30, group: '中场' },
  [Position.CM]: { rank: 31, group: '中场' },
  中前卫: { rank: 31, group: '中场' },
  CM: { rank: 31, group: '中场' },
  [Position.CAM]: { rank: 32, group: '中场' },
  前腰: { rank: 32, group: '中场' },
  CAM: { rank: 32, group: '中场' },
  左前卫: { rank: 33, group: '中场' },
  LM: { rank: 33, group: '中场' },
  右前卫: { rank: 34, group: '中场' },
  RM: { rank: 34, group: '中场' },
  中场: { rank: 35, group: '中场' },
  边前卫: { rank: 35, group: '中场' },
  MF: { rank: 35, group: '中场' },
  [Position.F9]: { rank: 40, group: '前锋' },
  F9: { rank: 40, group: '前锋' },
  [Position.ST]: { rank: 41, group: '前锋' },
  ST: { rank: 41, group: '前锋' },
  [Position.LW]: { rank: 42, group: '前锋' },
  LW: { rank: 42, group: '前锋' },
  [Position.RW]: { rank: 43, group: '前锋' },
  RW: { rank: 43, group: '前锋' },
  前锋: { rank: 44, group: '前锋' },
  边锋: { rank: 44, group: '前锋' },
  FW: { rank: 44, group: '前锋' },
  [Position.TBD]: { rank: 99, group: '其他 / 待定' },
  位置待定: { rank: 99, group: '其他 / 待定' },
  待定: { rank: 99, group: '其他 / 待定' },
};

const getPositionSortMeta = (pos?: string): { rank: number; group: string } => {
  const raw = (pos || '').trim();
  if (!raw) return { rank: 99, group: '其他 / 待定' };
  const exact = POSITION_SORT_RANK[raw] || POSITION_SORT_RANK[raw.toUpperCase()];
  if (exact) return exact;
  if (raw.includes('门')) return { rank: 13, group: '守门员' };
  if (raw.includes('卫') || raw.includes('后')) return { rank: 26, group: '后卫' };
  if (raw.includes('中') || raw.includes('腰')) return { rank: 36, group: '中场' };
  if (raw.includes('锋') || raw.includes('前') || raw.includes('9号')) return { rank: 45, group: '前锋' };
  return { rank: 90, group: '其他 / 待定' };
};

const compareRosterPlayers = (a: BoardRosterPlayer, b: BoardRosterPlayer): number => {
  const metaA = getPositionSortMeta(a.position);
  const metaB = getPositionSortMeta(b.position);
  if (metaA.rank !== metaB.rank) return metaA.rank - metaB.rank;
  const posCmp = (a.position || '').localeCompare(b.position || '', 'zh-CN');
  if (posCmp !== 0) return posCmp;
  const numA = a.numericNumber !== undefined && a.numericNumber > 0 ? a.numericNumber : Number.POSITIVE_INFINITY;
  const numB = b.numericNumber !== undefined && b.numericNumber > 0 ? b.numericNumber : Number.POSITIVE_INFINITY;
  if (numA !== numB) return numA - numB;
  return a.name.localeCompare(b.name, 'zh-CN');
};

const normalizeInitialPlayers = (data?: TacticsBoardData): TacticsPlayer[] => {
  const list = data?.players || [];
  if (!list.length) return [];
  if (data?.boardWidth && data?.boardHeight) return list;
  // Migrate legacy horizontal 800x600 board coordinates onto the vertical 560x840 pitch
  const scaleX = TACTICS_PITCH_WIDTH / LEGACY_PITCH_WIDTH;
  const scaleY = TACTICS_PITCH_HEIGHT / LEGACY_PITCH_HEIGHT;
  return list.map((p) => ({
    ...p,
    x: p.x * scaleX,
    y: p.y * scaleY,
  }));
};

const normalizeInitialDrawings = (data?: TacticsBoardData): TacticsDrawing[] => {
  const list = data?.drawings || [];
  if (!list.length) return [];
  if (data?.boardWidth && data?.boardHeight) return list;
  const scaleX = TACTICS_PITCH_WIDTH / LEGACY_PITCH_WIDTH;
  const scaleY = TACTICS_PITCH_HEIGHT / LEGACY_PITCH_HEIGHT;
  return list.map((d) => ({
    ...d,
    points: d.points.map((val, idx) => (idx % 2 === 0 ? val * scaleX : val * scaleY)),
  }));
};

const getLogicalPointer = (stage: any): { x: number; y: number } | null => {
  const pos = stage?.getPointerPosition?.();
  if (!pos) return null;
  const scale = stage.scaleX?.() || 1;
  return {
    x: Math.max(0, Math.min(TACTICS_PITCH_WIDTH, pos.x / scale)),
    y: Math.max(0, Math.min(TACTICS_PITCH_HEIGHT, pos.y / scale)),
  };
};

const TacticsBoard: React.FC<TacticsBoardProps> = ({
  players,
  teams,
  initialData,
  onSave,
  onBack,
  currentUser,
  campusToken = null,
  onCampusTokenAcquired,
}) => {
  const [pitchStyle, setPitchStyle] = useState<TacticsPitchStyle>(initialData?.pitchStyle || 'dark');
  const [format, setFormat] = useState<GameFormat>(initialData?.format || '11v11');
  const [formation, setFormation] = useState(initialData?.formation || '4-3-3');
  const [tacticsPlayers, setTacticsPlayers] = useState<TacticsPlayer[]>(() => normalizeInitialPlayers(initialData));
  const [drawings, setDrawings] = useState<TacticsDrawing[]>(() => normalizeInitialDrawings(initialData));
  const [tool, setTool] = useState<'select' | 'arrow' | 'curve' | 'run' | 'pass' | 'shot' | 'dribble' | 'highlight' | 'text'>('select');
  const [color, setColor] = useState(initialData?.pitchStyle === 'light' ? '#111827' : '#FDE100');
  const [title, setTitle] = useState(initialData?.formation ? `${initialData.formation} 战术` : '新建战术');
  const [selectedTeamKey, setSelectedTeamKey] = useState<string>(teams[0]?.id ? `club:${teams[0].id}` : '');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [hintMessage, setHintMessage] = useState<string | null>(null);
  const [pendingText, setPendingText] = useState<{ x: number; y: number; value: string } | null>(null);

  const [selectedTacticsPlayerId, setSelectedTacticsPlayerId] = useState<string | null>(null);

  // Campus football roster state
  const [campusSchools, setCampusSchools] = useState<CampusSchool[]>([]);
  const [campusTeams, setCampusTeams] = useState<CampusTeam[]>([]);
  const [campusPlayers, setCampusPlayers] = useState<CampusPlayer[]>([]);
  const [campusLoading, setCampusLoading] = useState(false);
  const [campusError, setCampusError] = useState<string | null>(null);
  const campusLoadedRef = useRef(false);

  const stageRef = useRef<any>(null);
  const pitchContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: TACTICS_PITCH_WIDTH + 24,
    height: TACTICS_PITCH_HEIGHT + 24,
  });
  const [isDrawing, setIsDrawing] = useState(false);

  // Load both supplied pitch images so switching versions is instantaneous
  const [darkPitchImg] = useImage(PITCH_STYLES.dark.src);
  const [lightPitchImg] = useImage(PITCH_STYLES.light.src);

  // Rotate each pitch vertically (90° CW) while preserving the upright Stone Glory FC center emblem
  const darkVerticalCanvas = useMemo(
    () => (darkPitchImg ? buildVerticalPitchCanvas(darkPitchImg, 'dark') : null),
    [darkPitchImg]
  );
  const lightVerticalCanvas = useMemo(
    () => (lightPitchImg ? buildVerticalPitchCanvas(lightPitchImg, 'light') : null),
    [lightPitchImg]
  );

  const activePitchCanvas = pitchStyle === 'light' ? lightVerticalCanvas : darkVerticalCanvas;
  const isLightPitch = pitchStyle === 'light';

  // Responsive fit so the entire vertical pitch is always completely visible in the left pane
  useEffect(() => {
    const el = pitchContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isFullscreen, sidebarOpen]);

  const displayScale = useMemo(() => {
    const padX = 12;
    const padY = 8;
    const availW = Math.max(120, containerSize.width - padX);
    const availH = Math.max(180, containerSize.height - padY);
    const fitScale = Math.min(availW / TACTICS_PITCH_WIDTH, availH / TACTICS_PITCH_HEIGHT);
    return Math.max(0.25, Math.min(1.8, fitScale));
  }, [containerSize.height, containerSize.width]);

  const stageDisplayW = Math.round(TACTICS_PITCH_WIDTH * displayScale);
  const stageDisplayH = Math.round(TACTICS_PITCH_HEIGHT * displayScale);

  const showTempHint = useCallback((msg: string) => {
    setHintMessage(msg);
  }, []);

  useEffect(() => {
    if (!hintMessage) return;
    const timer = window.setTimeout(() => setHintMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [hintMessage]);

  const loadCampusRoster = useCallback(async (force = false) => {
    if (!currentUser || currentUser.role === 'parent') return;
    if (campusLoadedRef.current && !force) return;

    setCampusLoading(true);
    setCampusError(null);
    try {
      let activeToken = campusToken;
      if (!activeToken) {
        if (!currentUser.username || !currentUser.password) {
          throw new Error('缺少登录凭据');
        }
        const authRes = await authenticateCampusUser(currentUser.username, currentUser.password);
        activeToken = authRes.token;
        onCampusTokenAcquired?.(activeToken);
      }

      let payload;
      try {
        payload = await fetchCampusBootstrap(activeToken);
      } catch (err: any) {
        if (err?.status === 401 && currentUser.username && currentUser.password) {
          const authRes = await authenticateCampusUser(currentUser.username, currentUser.password);
          activeToken = authRes.token;
          onCampusTokenAcquired?.(activeToken);
          payload = await fetchCampusBootstrap(activeToken);
        } else {
          throw err;
        }
      }

      setCampusSchools(payload.schools || []);
      setCampusTeams(payload.teams || []);
      setCampusPlayers(payload.players || []);
      campusLoadedRef.current = true;
    } catch (err: any) {
      setCampusError(err?.message || '校园校队名单加载失败');
    } finally {
      setCampusLoading(false);
    }
  }, [campusToken, currentUser, onCampusTokenAcquired]);

  useEffect(() => {
    loadCampusRoster(false);
  }, [loadCampusRoster]);

  const schoolNameMap = useMemo(() => {
    const map = new Map<string, string>();
    campusSchools.forEach((s) => map.set(s.id, s.name));
    return map;
  }, [campusSchools]);

  // Campus team dropdown groups (active/existing campus teams + unassigned players per school if any)
  const campusTeamOptions = useMemo(() => {
    const opts: { key: string; label: string; count: number }[] = [];
    const teamCountMap = new Map<string, number>();
    const unassignedBySchool = new Map<string, number>();

    campusPlayers.forEach((cp) => {
      if (cp.status === '离队' || cp.status === '毕业') return;
      if (cp.teamId) {
        teamCountMap.set(cp.teamId, (teamCountMap.get(cp.teamId) || 0) + 1);
      } else {
        unassignedBySchool.set(cp.schoolId, (unassignedBySchool.get(cp.schoolId) || 0) + 1);
      }
    });

    campusTeams.forEach((ct) => {
      if (ct.status === 'archived') return;
      const schoolName = schoolNameMap.get(ct.schoolId) || '合作学校';
      opts.push({
        key: `campus:${ct.id}`,
        label: `${schoolName} · ${ct.name}`,
        count: teamCountMap.get(ct.id) || 0,
      });
    });

    unassignedBySchool.forEach((count, schoolId) => {
      const schoolName = schoolNameMap.get(schoolId) || '合作学校';
      opts.push({
        key: `campus-school:${schoolId}`,
        label: `${schoolName} · 未分队校队成员`,
        count,
      });
    });

    return opts;
  }, [campusPlayers, campusTeams, schoolNameMap]);

  // Effective selected team key (fallback to first club team or first campus team)
  const effectiveTeamKey = useMemo(() => {
    if (selectedTeamKey) {
      if (selectedTeamKey.startsWith('club:')) {
        const id = selectedTeamKey.slice(5);
        if (teams.some((t) => t.id === id)) return selectedTeamKey;
      } else if (campusTeamOptions.some((o) => o.key === selectedTeamKey)) {
        return selectedTeamKey;
      }
    }
    if (teams[0]?.id) return `club:${teams[0].id}`;
    if (campusTeamOptions[0]?.key) return campusTeamOptions[0].key;
    return '';
  }, [campusTeamOptions, selectedTeamKey, teams]);

  // Build unified roster list so both club and campus players work identically for assignment
  const allRosterPlayers = useMemo<BoardRosterPlayer[]>(() => {
    const clubItems: BoardRosterPlayer[] = players.map((p) => {
      const numVal = typeof p.number === 'number' && Number.isFinite(p.number) ? p.number : undefined;
      return {
        id: p.id,
        source: 'club',
        name: p.name,
        displayNumber: numVal !== undefined ? String(numVal) : '--',
        numericNumber: numVal,
        position: p.position || '位置待定',
        secondaryPosition: p.secondaryPosition,
        ageOrGrade: typeof p.age === 'number' && p.age > 0 ? `${p.age}岁` : '',
        preferredFoot: normalizeFoot(p.preferredFoot),
        height: typeof p.height === 'number' && p.height > 0 ? p.height : undefined,
        weight: typeof p.weight === 'number' && p.weight > 0 ? p.weight : undefined,
        avatar: p.image,
        teamKey: `club:${p.teamId}`,
      };
    });

    const teamNameMap = new Map<string, string>();
    campusTeams.forEach((ct) => teamNameMap.set(ct.id, ct.name));

    const campusItems: BoardRosterPlayer[] = campusPlayers
      .filter((cp) => cp.status !== '离队' && cp.status !== '毕业')
      .map((cp) => {
        const rawNum = cp.jerseyNumber !== undefined && cp.jerseyNumber !== null ? String(cp.jerseyNumber).trim() : '';
        const parsedNum = rawNum !== '' && /^\d+$/.test(rawNum) ? Number(rawNum) : undefined;
        const age = calcAgeFromBirthDate(cp.birthDate);
        const gradeOrAge = cp.grade ? `${cp.grade}${age !== null ? ` · ${age}岁` : ''}` : age !== null ? `${age}岁` : '';
        const schoolName = schoolNameMap.get(cp.schoolId) || '合作学校';
        const teamName = cp.teamId ? teamNameMap.get(cp.teamId) : undefined;
        return {
          id: `campus:${cp.id}`,
          source: 'campus',
          name: cp.name,
          displayNumber: rawNum || '--',
          numericNumber: parsedNum,
          position: cp.position || '位置待定',
          secondaryPosition: cp.secondaryPosition,
          ageOrGrade: gradeOrAge,
          preferredFoot: normalizeFoot(cp.preferredFoot),
          height: typeof cp.heightCm === 'number' && cp.heightCm > 0 ? cp.heightCm : undefined,
          weight: typeof cp.weightKg === 'number' && cp.weightKg > 0 ? cp.weightKg : undefined,
          avatar: cp.avatar,
          gender: cp.gender,
          teamKey: cp.teamId ? `campus:${cp.teamId}` : `campus-school:${cp.schoolId}`,
          teamLabel: teamName ? `${schoolName} · ${teamName}` : schoolName,
        };
      });

    return [...clubItems, ...campusItems];
  }, [campusPlayers, campusTeams, players, schoolNameMap]);

  const availableFormations = useMemo(() => {
    const formatStr = format.includes('v') ? format : `${format}v${format}`;
    return FORMATIONS.filter((f) => f.format === formatStr || f.format === format);
  }, [format]);

  const applyFormation = (f: FormationTemplate) => {
    setFormation(f.name);
    const newPlayers: TacticsPlayer[] = f.positions.map((pos, index) => ({
      id: `pos-${index}-${Date.now()}`,
      label: pos.label,
      positionLabel: pos.label,
      x: (pos.x / 100) * TACTICS_PITCH_WIDTH,
      y: (pos.y / 100) * TACTICS_PITCH_HEIGHT,
    }));
    setTacticsPlayers(newPlayers);
    setSelectedTacticsPlayerId(null);
  };

  const handleSwitchPitchStyle = (nextStyle: TacticsPitchStyle) => {
    setPitchStyle(nextStyle);
    // Gently keep default drawing ink readable when toggling between dark & light boards
    if (nextStyle === 'light' && color.toUpperCase() === '#FDE100') {
      setColor('#111827');
    } else if (nextStyle === 'dark' && color.toUpperCase() === '#111827') {
      setColor('#FDE100');
    }
  };

  const handleMouseDown = (e: any) => {
    if (tool === 'select') return;
    const pos = getLogicalPointer(e.target.getStage());
    if (!pos) return;

    if (tool === 'text') {
      setPendingText({ x: pos.x, y: pos.y, value: '' });
      setIsDrawing(false);
      return;
    }

    setIsDrawing(true);
    const newDrawing: TacticsDrawing = {
      id: Date.now().toString(),
      type: tool,
      points: [pos.x, pos.y],
      color,
    };
    setDrawings((prev) => [...prev, newDrawing]);
  };

  const handleMouseMove = (e: any) => {
    if (!isDrawing) return;
    const point = getLogicalPointer(e.target.getStage());
    if (!point) return;

    setDrawings((prev) => {
      if (prev.length === 0) return prev;
      const newDrawings = [...prev];
      const lastDrawing = { ...newDrawings[newDrawings.length - 1] };

      if (['arrow', 'run', 'pass', 'shot', 'dribble'].includes(tool)) {
        lastDrawing.points = [lastDrawing.points[0], lastDrawing.points[1], point.x, point.y];
      } else if (tool === 'curve' || tool === 'highlight') {
        lastDrawing.points = lastDrawing.points.concat([point.x, point.y]);
      }

      newDrawings[newDrawings.length - 1] = lastDrawing;
      return newDrawings;
    });
  };

  const handleMouseUp = () => {
    setIsDrawing(false);
  };

  const handleCommitText = () => {
    if (pendingText && pendingText.value.trim()) {
      const newDrawing: TacticsDrawing = {
        id: Date.now().toString(),
        type: 'text',
        points: [pendingText.x, pendingText.y],
        color,
        text: pendingText.value.trim(),
      };
      setDrawings((prev) => [...prev, newDrawing]);
    }
    setPendingText(null);
  };

  const handlePlayerDrop = (e: any, tacticsPlayerId: string) => {
    const clampedX = Math.max(28, Math.min(TACTICS_PITCH_WIDTH - 28, e.target.x()));
    const clampedY = Math.max(28, Math.min(TACTICS_PITCH_HEIGHT - 52, e.target.y()));
    setTacticsPlayers((prev) =>
      prev.map((p) => (p.id === tacticsPlayerId ? { ...p, x: clampedX, y: clampedY } : p))
    );
  };

  const assignPlayer = (tacticsPlayerId: string, rosterPlayerId: string) => {
    const player = allRosterPlayers.find((p) => p.id === rosterPlayerId);
    if (!player) return;
    setTacticsPlayers((prev) =>
      prev.map((p) =>
        p.id === tacticsPlayerId
          ? {
              ...p,
              playerId: player.id,
              name: player.name,
              number: player.numericNumber,
            }
          : p
      )
    );
    setSelectedTacticsPlayerId(null);
  };

  const removePlayerAssignment = (tacticsPlayerId: string) => {
    setTacticsPlayers((prev) =>
      prev.map((p) =>
        p.id === tacticsPlayerId
          ? { ...p, playerId: undefined, name: undefined, number: undefined }
          : p
      )
    );
  };

  const handleSave = () => {
    if (!title.trim()) {
      showTempHint('请输入战术名称后再保存。');
      return;
    }
    onSave(
      {
        format,
        formation,
        players: tacticsPlayers,
        drawings,
        pitchStyle,
        boardWidth: TACTICS_PITCH_WIDTH,
        boardHeight: TACTICS_PITCH_HEIGHT,
      },
      title.trim()
    );
  };

  const handleExport = () => {
    if (!stageRef.current) return;
    const pixelRatio = Math.max(2, 1 / displayScale);
    const uri = stageRef.current.toDataURL({ pixelRatio });
    const link = document.createElement('a');
    link.download = `${title || 'tactics'}.png`;
    link.href = uri;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const teamPlayers = useMemo(
    () => allRosterPlayers.filter((p) => p.teamKey === effectiveTeamKey),
    [allRosterPlayers, effectiveTeamKey]
  );

  const assignedPlayerIds = useMemo(
    () => tacticsPlayers.map((p) => p.playerId).filter(Boolean) as string[],
    [tacticsPlayers]
  );

  const unassignedPlayers = useMemo(
    () =>
      teamPlayers
        .filter((p) => !assignedPlayerIds.includes(p.id))
        .slice()
        .sort(compareRosterPlayers),
    [assignedPlayerIds, teamPlayers]
  );

  // Group sorted players by exact position label so identical positions appear together in order
  const groupedUnassignedPlayers = useMemo(() => {
    const groups: { key: string; label: string; players: BoardRosterPlayer[] }[] = [];
    const groupMap = new Map<string, { key: string; label: string; players: BoardRosterPlayer[] }>();
    unassignedPlayers.forEach((p) => {
      const label = (p.position || '位置待定').trim() || '位置待定';
      let bucket = groupMap.get(label);
      if (!bucket) {
        bucket = { key: label, label, players: [] };
        groupMap.set(label, bucket);
        groups.push(bucket);
      }
      bucket.players.push(p);
    });
    return groups;
  }, [unassignedPlayers]);

  const isViewingCampusTeam =
    effectiveTeamKey.startsWith('campus:') || effectiveTeamKey.startsWith('campus-school:');

  return (
    <div
      className={`fixed inset-0 flex flex-col bg-gray-100 overflow-hidden transition-all duration-200 ${
        isFullscreen ? 'z-[9999]' : 'z-40'
      }`}
    >
      {/* Header & Main Toolbar */}
      <div className="bg-bvb-black px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-lg">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && !isFullscreen && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-800 text-gray-200 hover:bg-gray-700 hover:text-white text-xs font-bold transition-colors shrink-0"
              title="返回战术列表"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>返回</span>
            </button>
          )}
          <div className="bg-bvb-yellow p-1.5 rounded-lg shrink-0">
            <LayoutIcon className="w-4 h-4 text-bvb-black" />
          </div>
          <div className="min-w-0">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-transparent text-white font-black text-base outline-none border-b border-transparent focus:border-bvb-yellow transition-all placeholder:text-gray-600 leading-tight"
              placeholder="输入战术名称..."
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="hidden lg:flex items-center gap-1 px-2.5 py-1.5 bg-gray-800 text-white rounded-lg hover:bg-gray-700 transition-all text-xs font-bold"
            title={sidebarOpen ? '收起名单以放大球场' : '展开名单'}
          >
            {sidebarOpen ? (
              <PanelRightClose className="w-3.5 h-3.5 text-bvb-yellow" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5 text-bvb-yellow" />
            )}
            <span>{sidebarOpen ? '收起名单' : '展开名单'}</span>
          </button>
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-gray-800 text-white rounded-lg hover:bg-gray-700 transition-all text-xs font-bold"
            title={isFullscreen ? '退出全屏' : '全屏模式'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5 text-bvb-yellow" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-bvb-yellow" />
            )}
            <span className="hidden sm:inline">{isFullscreen ? '退出全屏' : '全屏'}</span>
          </button>
          <button
            onClick={handleExport}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 text-white rounded-lg font-bold text-xs hover:bg-gray-700 transition-all"
          >
            <Download className="w-3.5 h-3.5 text-bvb-yellow" /> 导出图片
          </button>
          <button
            onClick={handleSave}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-bvb-yellow text-bvb-black rounded-lg font-black text-xs shadow-lg hover:brightness-105 active:scale-95 transition-all"
          >
            <Save className="w-3.5 h-3.5" /> 保存战术
          </button>
        </div>
      </div>

      {/* Secondary Toolbar */}
      <div className="bg-white px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-gray-50 px-1.5 py-1 rounded-xl border border-gray-100">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">赛制</span>
            <select
              className="bg-transparent p-1 text-xs font-bold outline-none cursor-pointer"
              value={format}
              onChange={(e) => setFormat(e.target.value as GameFormat)}
            >
              <option value="11v11">11人制</option>
              <option value="8v8">8人制</option>
              <option value="5v5">5人制</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5 bg-gray-50 px-1.5 py-1 rounded-xl border border-gray-100">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">阵型</span>
            <select
              className="bg-transparent p-1 text-xs font-bold outline-none cursor-pointer"
              value={formation}
              onChange={(e) => {
                const f = availableFormations.find((form) => form.name === e.target.value);
                if (f) applyFormation(f);
              }}
            >
              <option value="">选择阵型模板...</option>
              {availableFormations.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          {/* Pitch Style Selector: Dark Chalkboard (Image 1) vs White Board (Image 3) */}
          <div className="flex items-center gap-1 bg-gray-50 p-1 rounded-xl border border-gray-100">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest mx-1">球场</span>
            {(['dark', 'light'] as TacticsPitchStyle[]).map((styleId) => {
              const cfg = PITCH_STYLES[styleId];
              const active = pitchStyle === styleId;
              return (
                <button
                  key={styleId}
                  type="button"
                  onClick={() => handleSwitchPitchStyle(styleId)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                    active
                      ? 'bg-bvb-black text-bvb-yellow shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 hover:bg-gray-200/70'
                  }`}
                  title={`切换为${cfg.label}`}
                >
                  <span
                    className={`w-4 h-3 rounded-[2px] border shrink-0 overflow-hidden ${
                      active ? 'border-bvb-yellow' : 'border-gray-300'
                    }`}
                  >
                    <img src={cfg.src} alt={cfg.label} className="w-full h-full object-cover" />
                  </span>
                  <span>{cfg.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1 bg-gray-50 p-1 rounded-xl border border-gray-100">
          <button
            onClick={() => setTool('select')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'select' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="选择/移动"
          >
            <MousePointer2 className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-gray-200 mx-0.5" />
          <button
            onClick={() => setTool('pass')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'pass' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="传球路线"
          >
            <ArrowUpRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('run')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'run' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="跑动路线"
          >
            <div className="w-4 h-4 border-b-2 border-dashed border-current rotate-[-45deg]" />
          </button>
          <button
            onClick={() => setTool('dribble')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'dribble' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="带球路线"
          >
            <Spline className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('shot')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'shot' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="射门路线"
          >
            <Target className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-gray-200 mx-0.5" />
          <button
            onClick={() => setTool('highlight')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'highlight' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="空间高亮"
          >
            <Highlighter className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('text')}
            className={`p-1.5 rounded-lg transition-all ${
              tool === 'text' ? 'bg-bvb-black text-bvb-yellow shadow-md' : 'text-gray-400 hover:bg-gray-200'
            }`}
            title="文本备注"
          >
            <Type className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-gray-200 mx-0.5" />
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="w-6 h-6 rounded-full cursor-pointer border-2 border-white shadow-sm"
            title="选择标注颜色"
          />
          <button
            onClick={() => setDrawings((prev) => prev.slice(0, -1))}
            className="p-1.5 text-gray-400 hover:text-bvb-black transition-colors"
            title="撤销"
          >
            <Undo className="w-4 h-4" />
          </button>
          <div className="relative">
            <button
              onClick={() => setShowClearConfirm(true)}
              className="p-1.5 text-gray-400 hover:text-red-500 transition-colors bg-white rounded-lg border border-gray-100 shadow-sm"
              title="清空"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            {showClearConfirm && (
              <div className="absolute right-0 top-full mt-2 p-3 bg-white border rounded-xl shadow-2xl z-[100] w-48 animate-in fade-in slide-in-from-top-2">
                <p className="text-[10px] font-bold text-gray-800 mb-3">确定清空所有标注吗？</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setDrawings([]);
                      setShowClearConfirm(false);
                    }}
                    className="flex-1 py-1.5 bg-red-500 text-white text-[10px] font-bold rounded-lg hover:bg-red-600 transition-colors"
                  >
                    确定
                  </button>
                  <button
                    onClick={() => setShowClearConfirm(false)}
                    className="flex-1 py-1.5 bg-gray-100 text-gray-600 text-[10px] font-bold rounded-lg hover:bg-gray-200 transition-colors"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Vertical Pitch Area — Always scales to fit 100% vertically & horizontally */}
        <div
          ref={pitchContainerRef}
          className={`flex-1 min-w-0 min-h-[420px] lg:min-h-0 p-1.5 flex items-center justify-center overflow-hidden relative ${
            isLightPitch ? 'bg-gray-200' : 'bg-zinc-900/90'
          }`}
        >
          <div
            className={`relative shadow-2xl rounded-xl overflow-hidden border-2 shrink-0 ${
              isLightPitch ? 'bg-white border-gray-300' : 'bg-[#252727] border-zinc-700'
            }`}
            style={{ width: stageDisplayW, height: stageDisplayH }}
          >
            <Stage
              width={stageDisplayW}
              height={stageDisplayH}
              scaleX={displayScale}
              scaleY={displayScale}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onTouchEnd={handleMouseUp}
              ref={stageRef}
            >
              <Layer>
                {/* Solid backing matches uploaded image base while loading */}
                <Rect
                  width={TACTICS_PITCH_WIDTH}
                  height={TACTICS_PITCH_HEIGHT}
                  fill={PITCH_STYLES[pitchStyle].bgFill}
                />

                {/* Vertical rotated uploaded pitch with upright center Stone Glory FC logo */}
                {activePitchCanvas && (
                  <KonvaImage
                    image={activePitchCanvas}
                    width={TACTICS_PITCH_WIDTH}
                    height={TACTICS_PITCH_HEIGHT}
                  />
                )}

                {/* Drawings */}
                {drawings.map((d) => {
                  if (d.type === 'arrow' || d.type === 'pass' || d.type === 'shot') {
                    return (
                      <Arrow
                        key={d.id}
                        points={d.points}
                        stroke={d.color}
                        fill={d.color}
                        strokeWidth={d.type === 'shot' ? 4 : 3}
                        pointerLength={10}
                        pointerWidth={10}
                      />
                    );
                  }
                  if (d.type === 'run') {
                    return (
                      <Arrow
                        key={d.id}
                        points={d.points}
                        stroke={d.color}
                        fill={d.color}
                        strokeWidth={3}
                        dash={[10, 5]}
                        pointerLength={10}
                        pointerWidth={10}
                      />
                    );
                  }
                  if (d.type === 'dribble' || d.type === 'curve') {
                    return (
                      <Line
                        key={d.id}
                        points={d.points}
                        stroke={d.color}
                        strokeWidth={3}
                        tension={0.5}
                        lineCap="round"
                        lineJoin="round"
                      />
                    );
                  }
                  if (d.type === 'highlight') {
                    return (
                      <Line
                        key={d.id}
                        points={d.points}
                        fill={d.color}
                        opacity={0.3}
                        closed
                        tension={0.5}
                      />
                    );
                  }
                  if (d.type === 'text') {
                    return (
                      <Text
                        key={d.id}
                        x={d.points[0]}
                        y={d.points[1]}
                        text={d.text}
                        fill={d.color}
                        fontSize={16}
                        fontStyle="bold"
                        shadowBlur={isLightPitch ? 0 : 2}
                        shadowColor="black"
                      />
                    );
                  }
                  return null;
                })}

                {/* Players */}
                {tacticsPlayers.map((p) => {
                  const isAssigned = Boolean(p.playerId);
                  const isSelected = selectedTacticsPlayerId === p.id;
                  const tokenRadius = 24;
                  const tokenFill = isAssigned
                    ? '#FDE100'
                    : isLightPitch
                      ? 'rgba(17, 24, 39, 0.1)'
                      : 'rgba(255, 255, 255, 0.18)';
                  const tokenStroke = isSelected
                    ? isLightPitch
                      ? '#2563EB'
                      : '#FDE100'
                    : isAssigned
                      ? '#000000'
                      : isLightPitch
                        ? '#111827'
                        : '#FFFFFF';
                  const tokenTextColor = isAssigned
                    ? '#000000'
                    : isLightPitch
                      ? '#111827'
                      : '#FFFFFF';
                  const tokenDisplayText =
                    p.number !== undefined && p.number !== null
                      ? String(p.number)
                      : p.positionLabel || p.label || '';
                  const nameLabel = p.name || '';
                  const nameWidth = Math.max(66, nameLabel.length * 16 + 16);

                  return (
                    <Group
                      key={p.id}
                      x={p.x}
                      y={p.y}
                      draggable={tool === 'select'}
                      onDragEnd={(e) => handlePlayerDrop(e, p.id)}
                      onClick={() => setSelectedTacticsPlayerId(p.id)}
                      onTap={() => setSelectedTacticsPlayerId(p.id)}
                    >
                      <Circle
                        radius={tokenRadius}
                        fill={tokenFill}
                        stroke={tokenStroke}
                        strokeWidth={isSelected ? 4 : 2.5}
                        shadowBlur={isSelected ? 14 : isAssigned ? 6 : 0}
                        shadowColor={isSelected ? (isLightPitch ? '#2563EB' : '#FDE100') : 'black'}
                        shadowOpacity={0.55}
                      />
                      <Text
                        text={tokenDisplayText}
                        fontSize={isAssigned ? 16 : 13}
                        fontStyle="bold"
                        fill={tokenTextColor}
                        align="center"
                        verticalAlign="middle"
                        width={tokenRadius * 2}
                        height={tokenRadius * 2}
                        offsetX={tokenRadius}
                        offsetY={tokenRadius}
                      />
                      {nameLabel && (
                        <Group y={tokenRadius + 3}>
                          <Rect
                            x={-nameWidth / 2}
                            width={nameWidth}
                            height={22}
                            fill={isLightPitch ? 'rgba(17,24,39,0.92)' : 'rgba(0,0,0,0.88)'}
                            stroke={isSelected ? '#2563EB' : isLightPitch ? '#FFFFFF' : '#FDE100'}
                            strokeWidth={isSelected ? 1.5 : 1}
                            cornerRadius={6}
                            shadowBlur={4}
                            shadowColor="black"
                            shadowOpacity={0.35}
                          />
                          <Text
                            text={nameLabel}
                            fontSize={13}
                            fontStyle="bold"
                            fill="#FFFFFF"
                            align="center"
                            verticalAlign="middle"
                            width={nameWidth}
                            height={22}
                            offsetX={nameWidth / 2}
                            y={0.5}
                          />
                        </Group>
                      )}
                    </Group>
                  );
                })}
              </Layer>
            </Stage>

            {/* Inline text annotation popover (replaces window.prompt) */}
            {pendingText && (
              <div
                className="absolute z-30 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 flex items-center gap-1.5"
                style={{
                  left: Math.min(stageDisplayW - 190, Math.max(8, pendingText.x * displayScale)),
                  top: Math.min(stageDisplayH - 48, Math.max(8, pendingText.y * displayScale)),
                }}
              >
                <input
                  autoFocus
                  type="text"
                  value={pendingText.value}
                  onChange={(e) => setPendingText({ ...pendingText, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCommitText();
                    if (e.key === 'Escape') setPendingText(null);
                  }}
                  placeholder="输入备注..."
                  className="w-28 px-2 py-1 text-xs border rounded-lg outline-none focus:ring-2 focus:ring-bvb-yellow"
                />
                <button
                  type="button"
                  onClick={handleCommitText}
                  className="px-2 py-1 bg-bvb-black text-bvb-yellow text-[10px] font-black rounded-lg"
                >
                  确定
                </button>
                <button
                  type="button"
                  onClick={() => setPendingText(null)}
                  className="px-1.5 py-1 text-gray-400 hover:text-gray-700 text-[10px] font-bold"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Player List Sidebar — Compact side-by-side lists on desktop */}
        {sidebarOpen && (
        <div className="w-full lg:w-[440px] xl:w-[510px] bg-white border-t lg:border-t-0 lg:border-l flex flex-col shrink-0 shadow-xl z-10 min-h-0 max-h-[48vh] lg:max-h-none">
          <div className="px-3 py-2 border-b bg-gray-50 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <h4 className="font-black text-xs text-gray-800 flex items-center whitespace-nowrap shrink-0">
                  <UsersIcon className="w-3.5 h-3.5 mr-1.5 text-bvb-yellow" /> 球队布阵
                </h4>
                <select
                  value={effectiveTeamKey}
                  onChange={(e) => setSelectedTeamKey(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 border rounded-lg text-xs font-bold bg-white outline-none focus:ring-2 focus:ring-bvb-yellow"
                >
                  {teams.length > 0 && (
                    <optgroup label="俱乐部梯队">
                      {teams.map((t) => (
                        <option key={t.id} value={`club:${t.id}`}>
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {campusTeamOptions.length > 0 && (
                    <optgroup label="校园足球校队">
                      {campusTeamOptions.map((ct) => (
                        <option key={ct.key} value={ct.key}>
                          {ct.label} ({ct.count}人)
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              {selectedTacticsPlayerId && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-black animate-pulse whitespace-nowrap">
                    配置: {tacticsPlayers.find((tp) => tp.id === selectedTacticsPlayerId)?.positionLabel || tacticsPlayers.find((tp) => tp.id === selectedTacticsPlayerId)?.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedTacticsPlayerId(null)}
                    className="text-[10px] text-red-500 font-black hover:underline whitespace-nowrap"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>

            {currentUser && currentUser.role !== 'parent' && (campusLoading || campusError) && (
              <div className="flex items-center justify-between text-[10px] px-1">
                {campusLoading ? (
                  <span className="text-gray-400 font-bold flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 animate-spin" /> 正在同步校园校队名单...
                  </span>
                ) : (
                  <>
                    <span className="text-amber-600 font-bold truncate">{campusError}</span>
                    <button
                      type="button"
                      onClick={() => loadCampusRoster(true)}
                      className="text-blue-600 font-black hover:underline shrink-0 ml-2"
                    >
                      重试
                    </button>
                  </>
                )}
              </div>
            )}

            {hintMessage && (
              <div className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                {hintMessage}
              </div>
            )}
          </div>

          {/* Two side-by-side compact scrollable lists on desktop */}
          <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-gray-200">
            {/* Left List: Available Players */}
            <div className="flex-[1.2] min-w-0 min-h-0 flex flex-col overflow-hidden">
              <div className="px-2.5 py-1.5 bg-gray-50 border-b flex justify-between items-center shrink-0">
                <span className="text-[10px] font-black text-gray-500 tracking-wide flex items-center gap-1.5">
                  <span>{selectedTacticsPlayerId ? '点击球员填入' : '待分配球员'}</span>
                  <span className="text-gray-400">({unassignedPlayers.length})</span>
                  {isViewingCampusTeam && (
                    <span className="bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded text-[9px] font-black">
                      校队
                    </span>
                  )}
                </span>
              </div>

              <div
                className={`flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1 custom-scrollbar transition-colors ${
                  selectedTacticsPlayerId ? 'bg-blue-50/40' : 'bg-white'
                }`}
              >
                {unassignedPlayers.length === 0 ? (
                  <div className="py-10 text-center text-gray-400 text-xs italic bg-gray-50 rounded-lg border border-dashed">
                    {teamPlayers.length === 0 ? '该球队暂无在训球员' : '所有球员已分配'}
                  </div>
                ) : (
                  groupedUnassignedPlayers.map((group) => (
                    <div key={group.key} className="space-y-1 pb-1.5 last:pb-0">
                      <div className="sticky top-0 z-10 flex items-center justify-between px-2 py-0.5 rounded bg-gray-100/95 backdrop-blur-sm border border-gray-200/70">
                        <span className="text-[10px] font-black text-gray-700">{group.label}</span>
                        <span className="text-[9px] font-bold text-gray-400">{group.players.length}人</span>
                      </div>
                      {group.players.map((p) => {
                        const metaParts = [p.ageOrGrade, p.preferredFoot].filter(Boolean);
                        return (
                          <div
                            key={p.id}
                            className={`px-2 py-1.5 border rounded-lg flex items-center gap-2 bg-white transition-all cursor-pointer ${
                              selectedTacticsPlayerId
                                ? 'border-blue-200 hover:border-blue-500 hover:bg-blue-50/60 shadow-sm'
                                : 'border-gray-100 hover:border-gray-300 hover:bg-gray-50'
                            }`}
                            onClick={() => {
                              if (selectedTacticsPlayerId) {
                                assignPlayer(selectedTacticsPlayerId, p.id);
                              } else {
                                showTempHint('请先点击球场上的位置圆圈，再选择球员进行配置。');
                              }
                            }}
                          >
                            <div className="relative shrink-0">
                              {p.source === 'campus' || !p.avatar ? (
                                <CampusPlayerAvatar
                                  avatar={p.avatar}
                                  name={p.name}
                                  gender={p.gender}
                                  sizeClass="w-7 h-7"
                                  textClass="text-[10px]"
                                  className="border border-gray-200"
                                />
                              ) : (
                                <img
                                  src={p.avatar}
                                  alt={p.name}
                                  className="w-7 h-7 rounded-full object-cover border border-gray-200"
                                />
                              )}
                            </div>
                            <span className="text-[10px] font-black text-bvb-yellow bg-bvb-black px-1.5 py-0.5 rounded min-w-[28px] text-center shrink-0 tabular-nums">
                              #{p.displayNumber}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-xs font-black text-gray-800 truncate">{p.name}</span>
                                {p.source === 'campus' && (
                                  <span className="text-[8px] text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded font-black shrink-0 leading-none">
                                    校队
                                  </span>
                                )}
                              </div>
                              {metaParts.length > 0 && (
                                <p className="text-[9px] text-gray-400 font-medium truncate leading-tight">
                                  {metaParts.join(' · ')}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Right List: Starting Lineup Slots */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-gray-50/40">
              <div className="px-2.5 py-1.5 bg-gray-50 border-b flex justify-between items-center shrink-0">
                <span className="text-[10px] font-black text-gray-500 tracking-wide">
                  参赛阵容 ({assignedPlayerIds.length}/{tacticsPlayers.length})
                </span>
              </div>
              <div className="flex-1 min-h-0 p-1.5 space-y-1 overflow-y-auto custom-scrollbar">
                {tacticsPlayers.length === 0 ? (
                  <div className="text-center py-8 text-gray-400 text-[10px] italic">请先选择阵型</div>
                ) : (
                  tacticsPlayers.map((p) => {
                    const isCampusAssigned = p.playerId?.startsWith('campus:');
                    const isSelected = selectedTacticsPlayerId === p.id;
                    return (
                      <div
                        key={p.id}
                        onClick={() => setSelectedTacticsPlayerId(p.id)}
                        className={`flex items-center gap-1.5 px-2 py-1.5 bg-white border rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-200'
                            : 'border-gray-200/80 hover:border-gray-300'
                        }`}
                      >
                        <span className="text-bvb-yellow bg-black px-1 py-0.5 rounded text-[9px] w-9 text-center shrink-0">
                          {p.positionLabel || p.label}
                        </span>
                        <span className="flex-1 min-w-0 truncate flex items-center gap-1">
                          {p.name ? (
                            <>
                              {p.number !== undefined && p.number !== null && (
                                <span className="text-[9px] text-gray-400 font-black tabular-nums shrink-0">
                                  #{p.number}
                                </span>
                              )}
                              <span className="truncate text-gray-800">{p.name}</span>
                              {isCampusAssigned && (
                                <span className="text-[8px] text-emerald-700 bg-emerald-50 px-1 rounded font-black shrink-0">
                                  校队
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-gray-300 italic font-normal text-[10px]">未分配</span>
                          )}
                        </span>
                        {p.playerId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removePlayerAssignment(p.id);
                            }}
                            className="text-gray-300 hover:text-red-500 transition-colors shrink-0 p-0.5"
                            title="移除该位置球员"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="px-3 py-1 bg-yellow-50 border-t border-yellow-100 shrink-0 flex items-center gap-1.5">
            <Info className="w-3 h-3 text-yellow-600 shrink-0" />
            <p className="text-[10px] text-yellow-800 truncate">
              <b>提示:</b> 点击位置圆圈或右侧阵容 → 点击左侧球员填入；拖拽可调整站位。
            </p>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export default TacticsBoard;
