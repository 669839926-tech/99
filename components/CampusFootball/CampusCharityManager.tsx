import React, { useMemo, useState } from 'react';
import {
  HeartHandshake,
  Plus,
  Search,
  Edit3,
  Trash2,
  Camera,
  Users,
  Clock,
  Gift,
  X,
} from 'lucide-react';
import {
  CampusSchool,
  CampusCharityActivity,
  CampusCharityType,
  CampusCharityPhoto,
  UserRole,
  CampusBootstrapResponse,
} from '../../types';
import {
  createCampusCharity,
  updateCampusCharity,
  deleteCampusCharity,
} from '../../services/campusService';
import { compressImageFile } from '../../utils/imageCompression';

interface CampusCharityManagerProps {
  token: string;
  schools: CampusSchool[];
  charityActivities: CampusCharityActivity[];
  coaches: { id: string; name: string; role: UserRole }[];
  canViewCosts: boolean;
  canEditCampus: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: CampusBootstrapResponse) => CampusBootstrapResponse) => void;
  onError: (msg: string) => void;
}

const CHARITY_TYPES: CampusCharityType[] = [
  '幼儿园足球启蒙',
  '校园公益足球课',
  '足球教育资源帮扶',
  '公益赛事及活动',
  '教师培训',
  '公益器材捐赠',
];

export const CampusCharityManager: React.FC<CampusCharityManagerProps> = ({
  token,
  schools,
  charityActivities,
  coaches,
  canViewCosts,
  canEditCampus,
  onRefresh,
  onPatchData,
  onError,
}) => {
  const activeSchools = useMemo(() => schools.filter((s) => !s.isArchived), [schools]);
  const schoolNameMap = useMemo(() => new Map(schools.map((s) => [s.id, s.name])), [schools]);

  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<CampusCharityActivity>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CampusCharityActivity | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return charityActivities
      .filter((a) => {
        if (typeFilter !== 'all' && a.activityType !== typeFilter) return false;
        if (q) {
          const hay = `${a.title} ${a.targetAudience} ${a.content} ${a.equipmentDonated || ''} ${(a.coachNames || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [charityActivities, typeFilter, searchQuery]);

  const kpis = useMemo(() => {
    let beneficiaries = 0;
    let charityHours = 0;
    let expense = 0;
    filteredActivities.forEach((a) => {
      beneficiaries += Number(a.beneficiaryCount) || 0;
      charityHours += Number(a.charityHours) || 0;
      if (canViewCosts) {
        expense += Number(a.expenseAmount) || 0;
      }
    });
    return {
      count: filteredActivities.length,
      beneficiaries,
      charityHours: Math.round(charityHours * 10) / 10,
      expense,
    };
  }, [filteredActivities, canViewCosts]);

  const openCreateModal = () => {
    const defaultCoach = coaches[0];
    setEditingId(null);
    setDraft({
      schoolId: '',
      activityType: '幼儿园足球启蒙',
      title: '',
      date: new Date().toISOString().split('T')[0],
      targetAudience: '',
      coachIds: defaultCoach ? [defaultCoach.id] : [],
      coachNames: defaultCoach ? [defaultCoach.name] : [],
      beneficiaryCount: 30,
      charityHours: 2,
      equipmentDonated: '',
      content: '',
      outcomeSummary: '',
      photos: [],
      ...(canViewCosts ? { expenseAmount: 0 } : {}),
    });
    setIsModalOpen(true);
  };

  const openEditModal = (a: CampusCharityActivity) => {
    setEditingId(a.id);
    setDraft(JSON.parse(JSON.stringify(a)));
    setIsModalOpen(true);
  };

  const toggleCoach = (coachId: string, coachName: string) => {
    const ids = new Set(draft.coachIds || []);
    if (ids.has(coachId)) {
      ids.delete(coachId);
    } else {
      ids.add(coachId);
    }
    const nextIds = Array.from(ids);
    const nextNames = nextIds.map(
      (id) => coaches.find((c) => c.id === id)?.name || coachName
    );
    setDraft({ ...draft, coachIds: nextIds, coachNames: nextNames });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingPhoto(true);
    try {
      const currentPhotos = draft.photos || [];
      const remainingSlots = Math.max(0, 6 - currentPhotos.length);
      const selected = files.slice(0, remainingSlots);
      const uploaded: CampusCharityPhoto[] = [];
      for (const file of selected) {
        const dataUrl = await compressImageFile(file, {
          maxWidth: 960,
          maxHeight: 720,
          quality: 0.78,
        });
        if (dataUrl) {
          uploaded.push({
            id: `cph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            url: dataUrl,
            caption: file.name.replace(/\.[^.]+$/, ''),
          });
        }
      }
      setDraft({ ...draft, photos: [...currentPhotos, ...uploaded] });
    } catch {
      onError('活动照片处理失败');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const removePhoto = (photoId: string) => {
    setDraft({
      ...draft,
      photos: (draft.photos || []).filter((p) => p.id !== photoId),
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title || !draft.targetAudience) {
      onError('请填写活动标题及服务对象');
      return;
    }
    setSubmitting(true);
    try {
      const payload: Partial<CampusCharityActivity> = {
        schoolId: draft.schoolId || undefined,
        activityType: draft.activityType || '校园公益足球课',
        title: draft.title,
        date: draft.date,
        targetAudience: draft.targetAudience,
        coachIds: draft.coachIds || [],
        coachNames: draft.coachNames || [],
        beneficiaryCount: Number(draft.beneficiaryCount) || 0,
        charityHours: Number(draft.charityHours) || 0,
        equipmentDonated: draft.equipmentDonated || '',
        content: draft.content || '',
        outcomeSummary: draft.outcomeSummary || '',
        photos: draft.photos || [],
      };
      if (canViewCosts) {
        payload.expenseAmount = Number(draft.expenseAmount) || 0;
      }
      if (editingId) {
        await updateCampusCharity(token, editingId, payload);
      } else {
        await createCampusCharity(token, payload);
      }
      setIsModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || '保存公益活动记录失败');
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
      charityActivities: prev.charityActivities.filter((item) => item.id !== target.id),
    }));
    try {
      await deleteCampusCharity(token, target.id);
      await onRefresh();
    } catch (err: any) {
      await onRefresh();
      onError(err?.message || '删除公益活动失败');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-gray-900 tracking-tight">公益足球及足球启蒙</h2>
          <p className="text-xs text-gray-500 mt-1">
            独立管理幼儿园启蒙、校园公益课、教师培训、器材捐赠等非商业公益服务
          </p>
        </div>
        {canEditCampus && (
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-bvb-black text-bvb-yellow text-xs font-black rounded-lg hover:bg-gray-900 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            记录公益活动
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className={`grid grid-cols-2 ${canViewCosts ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500 flex items-center gap-1.5">
            <HeartHandshake className="w-3.5 h-3.5 text-emerald-600" /> 累计公益活动
          </div>
          <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">{kpis.count} 场次</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-amber-600" /> 累计受益人数
          </div>
          <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">{kpis.beneficiaries} 人次</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-[11px] font-bold text-gray-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-gray-700" /> 累计公益课时
          </div>
          <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">{kpis.charityHours} 小时</div>
        </div>
        {canViewCosts && (
          <div className="bg-bvb-black text-white rounded-xl p-4">
            <div className="text-[11px] font-bold text-gray-400">公益投入费用（总监可见）</div>
            <div className="text-2xl font-black text-bvb-yellow mt-1 tabular-nums">
              ¥{kpis.expense.toLocaleString()}
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="搜索活动标题、服务对象、器材捐赠或教练..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-xs"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold bg-white"
        >
          <option value="all">全部公益类型</option>
          {CHARITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Cards Grid */}
      {filteredActivities.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center text-gray-400 text-xs">
          <HeartHandshake className="w-10 h-10 mx-auto mb-3 opacity-40" />
          暂无公益足球及启蒙活动记录
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredActivities.map((act) => (
            <div key={act.id} className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[11px] font-bold mb-1">
                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded">{act.activityType}</span>
                      <span className="text-gray-400 tabular-nums">{act.date}</span>
                      {act.schoolId && (
                        <span className="text-gray-600">· {schoolNameMap.get(act.schoolId)}</span>
                      )}
                    </div>
                    <h3 className="text-base font-black text-gray-900">{act.title}</h3>
                  </div>
                  {canEditCampus && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => openEditModal(act)}
                        className="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-lg"
                        title="编辑"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      {canViewCosts && (
                        <button
                          onClick={() => setDeleteTarget(act)}
                          className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                          title="删除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 p-2.5 bg-gray-50 rounded-lg text-xs">
                  <div>
                    <span className="text-[10px] text-gray-400 block">服务对象</span>
                    <span className="font-bold text-gray-800">{act.targetAudience}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400 block">受益人数 / 课时</span>
                    <span className="font-black text-gray-900 tabular-nums">
                      {act.beneficiaryCount} 人 · {act.charityHours}h
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400 block">执行教练</span>
                    <span className="font-bold text-gray-800">{(act.coachNames || []).join('、') || '-'}</span>
                  </div>
                </div>

                {act.equipmentDonated && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg font-bold">
                    <Gift className="w-3.5 h-3.5 shrink-0" />
                    捐赠器材：{act.equipmentDonated}
                  </div>
                )}

                {act.content && (
                  <p className="text-xs text-gray-700 leading-relaxed">{act.content}</p>
                )}

                {act.outcomeSummary && (
                  <div className="text-xs text-gray-600 border-t border-gray-100 pt-2">
                    <span className="font-bold text-gray-800">成果总结：</span>
                    {act.outcomeSummary}
                  </div>
                )}

                {act.photos && act.photos.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {act.photos.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setLightboxUrl(p.url)}
                        className="w-16 h-16 rounded-lg overflow-hidden border border-gray-200 hover:opacity-90"
                      >
                        <img src={p.url} alt={p.caption || act.title} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {canViewCosts && (act.expenseAmount || 0) > 0 && (
                <div className="text-[11px] font-bold text-gray-500 border-t border-gray-100 pt-2 text-right tabular-nums">
                  费用投入：¥{Number(act.expenseAmount).toLocaleString()}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h3 className="text-base font-black text-gray-900">
                {editingId ? '编辑公益足球活动记录' : '新增公益足球及启蒙活动'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">公益项目分类 *</label>
                  <select
                    value={draft.activityType || '幼儿园足球启蒙'}
                    onChange={(e) => setDraft({ ...draft, activityType: e.target.value as CampusCharityType })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    {CHARITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">活动日期 *</label>
                  <input
                    type="date"
                    required
                    value={draft.date || ''}
                    onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">活动名称 *</label>
                  <input
                    type="text"
                    required
                    placeholder="例：实验幼儿园大班趣味足球启蒙体验课"
                    value={draft.title || ''}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">关联合作学校（可选）</label>
                  <select
                    value={draft.schoolId || ''}
                    onChange={(e) => setDraft({ ...draft, schoolId: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold bg-white"
                  >
                    <option value="">不关联合作校（校外/独立启蒙对象）</option>
                    {activeSchools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">服务对象 *</label>
                  <input
                    type="text"
                    required
                    placeholder="例：大一至大三班幼童 / 体育教师"
                    value={draft.targetAudience || ''}
                    onChange={(e) => setDraft({ ...draft, targetAudience: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">受益人数 *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={draft.beneficiaryCount ?? 0}
                    onChange={(e) => setDraft({ ...draft, beneficiaryCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">公益服务课时 (小时)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={draft.charityHours ?? 0}
                    onChange={(e) => setDraft({ ...draft, charityHours: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1.5">参与教练员</label>
                <div className="flex flex-wrap gap-2">
                  {coaches.map((c) => {
                    const checked = (draft.coachIds || []).includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleCoach(c.id, c.name)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                          checked
                            ? 'bg-bvb-black text-bvb-yellow border-bvb-black'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">公益器材捐赠明细（如有）</label>
                <input
                  type="text"
                  placeholder="例：捐赠3号儿童足球20个、标志碟50个、分队背心30件"
                  value={draft.equipmentDonated || ''}
                  onChange={(e) => setDraft({ ...draft, equipmentDonated: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              {canViewCosts && (
                <div>
                  <label className="block font-bold text-gray-700 mb-1">公益费用投入（元，仅总监可见）</label>
                  <input
                    type="number"
                    min="0"
                    value={draft.expenseAmount ?? 0}
                    onChange={(e) => setDraft({ ...draft, expenseAmount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-bold"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-gray-700 mb-1">活动内容</label>
                <textarea
                  rows={3}
                  value={draft.content || ''}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">成果总结与反馈</label>
                <textarea
                  rows={2}
                  value={draft.outcomeSummary || ''}
                  onChange={(e) => setDraft({ ...draft, outcomeSummary: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-bold text-gray-700">活动照片（最多 6 张，自动压缩）</label>
                  {(draft.photos?.length || 0) < 6 && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-700 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      {uploadingPhoto ? '压缩上传中...' : '添加照片'}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        disabled={uploadingPhoto}
                        onChange={handlePhotoUpload}
                      />
                    </label>
                  )}
                </div>
                {draft.photos && draft.photos.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {draft.photos.map((p) => (
                      <div key={p.id} className="relative group rounded-lg overflow-hidden border border-gray-200 h-20">
                        <img src={p.url} alt={p.caption || 'photo'} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removePhoto(p.id)}
                          className="absolute top-1 right-1 p-0.5 bg-black/70 text-white rounded-full opacity-90 hover:bg-red-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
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
                  disabled={submitting || uploadingPhoto}
                  className="px-5 py-2 bg-bvb-black text-bvb-yellow rounded-lg font-black hover:bg-gray-900 disabled:opacity-50"
                >
                  {submitting ? '保存中...' : '保存活动'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="活动大图" className="max-w-full max-h-[88vh] rounded-xl shadow-2xl" />
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-gray-900">确认删除公益活动记录？</h3>
            <p className="text-xs text-gray-600">
              将永久删除「{deleteTarget.title}」（{deleteTarget.date}），操作会记录至审计日志。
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
