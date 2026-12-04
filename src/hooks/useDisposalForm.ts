/**
 * useDisposalForm — 불용 결정 서류 한 건 (2026-12-04, 불용 결정 1단계)
 *
 * 두 가지로 연다.
 *   - `/admin/assets/:assetId/disposal` — 재물에서. 결재 중인 서류가 있으면 그것을 이어서 쓰고, 없으면 새로 만든다.
 *   - `/admin/disposals/:disposalId` — 목록에서. 결재를 마친 서류는 읽기만(인쇄·희망이음 반영 체크) 된다.
 *
 * 인쇄와 결재 완료 처리는 저장한 내용으로만 한다 — 고친 뒤 저장하지 않았으면 먼저 저장하라고 알린다
 * (await 뒤에 연 새 창은 팝업 차단에 걸리기 쉬워 저장과 인쇄를 한 번에 묶지 않는다).
 * 올리고 저장하지 않은 사진은 화면을 떠날 때 지운다(서류가 가리키지 않는 파일이 남지 않게).
 *
 * 2단계(2026-12-04): 재물 경로에 `?request=신청ID`를 붙여 열면 직원 신청의 상태·사유·사진으로 칸을 채우고,
 * 저장할 때 신청을 서류에 붙인다(신청은 '진행 중'). 결재 중 서류가 이미 있으면 그 서류에 붙인다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { useConfirm } from './useConfirm';
import {
    getAsset, getAssetAccounting, getSpaces, getOrganization, newDisposalId, buildDisposalSnapshot, getDisposal,
    getPendingDisposalForAsset, uploadDisposalPhoto, removeDisposalPhotoFiles, saveDisposal, deleteDisposal,
    completeDisposal, setDisposalSynced, getDisposalRequest,
} from '../lib/firestore';
import { defaultDisposalInput } from '../lib/disposal/form';
import { printDisposal } from '../lib/pdf/disposalPdf';
import { DISPOSAL_LONG_MAX, DISPOSAL_MAX_PHOTOS, DISPOSAL_SHORT_MAX } from '../schemas/disposal';
import type { Asset, AssetAccounting } from '../types/asset';
import type { Disposal, DisposalInput, DisposalPhoto } from '../types/disposal';
import type { DisposalRequest } from '../types/disposalRequest';

/** 서류에서 담당자가 정한 값만 꺼낸다 */
function inputOf(d: Disposal): DisposalInput {
    return {
        docDate: d.docDate, unit: d.unit, condition: d.condition, conditionNote: d.conditionNote,
        usageHistory: d.usageHistory, reason: d.reason, otherUse: d.otherUse, disposalMethod: d.disposalMethod,
        disposalMethodNote: d.disposalMethodNote, etc: d.etc, repairLimit: d.repairLimit, repairCost: d.repairCost,
        photos: d.photos,
    };
}

/** 저장 전 검사 — 틀리면 문구와 칸 이름 */
export function validateDisposalInput(v: DisposalInput): { message: string; field: keyof DisposalInput } | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.docDate)) return { message: '작성일을 넣어 주세요.', field: 'docDate' };
    if (!v.reason.trim()) return { message: '불용결정을 하고자 하는 사유를 적어 주세요.', field: 'reason' };
    const long: Array<keyof DisposalInput> = ['reason', 'usageHistory', 'etc'];
    for (const k of long) {
        if (String(v[k]).length > DISPOSAL_LONG_MAX) return { message: `${DISPOSAL_LONG_MAX}자까지 적을 수 있어요.`, field: k };
    }
    const short: Array<keyof DisposalInput> = ['unit', 'conditionNote', 'otherUse', 'disposalMethodNote'];
    for (const k of short) {
        if (String(v[k]).length > DISPOSAL_SHORT_MAX) return { message: `${DISPOSAL_SHORT_MAX}자까지 적을 수 있어요.`, field: k };
    }
    return null;
}

export default function useDisposalForm(params: { assetId?: string; disposalId?: string; requestId?: string | null }) {
    const { assetId, disposalId, requestId } = params;
    const { userData } = useAuth();
    const { showToast } = useToast();
    const { confirm } = useConfirm();
    const orgId = userData?.organizationId ?? null;

    const [asset, setAsset] = useState<Asset | null>(null);
    const [accounting, setAccounting] = useState<AssetAccounting | null>(null);
    const [spaceName, setSpaceName] = useState<string | null>(null);
    const [org, setOrg] = useState<{ name: string; approvalLine: Array<{ title: string }> }>({ name: '', approvalLine: [] });
    const [existing, setExisting] = useState<Disposal | null>(null);
    /** 이번 저장 때 서류에 붙일 직원 신청 — 붙이고 나면 null */
    const [request, setRequest] = useState<DisposalRequest | null>(null);
    const [id, setId] = useState('');
    const [values, setValues] = useState<DisposalInput>(() => defaultDisposalInput(null));
    const [dirty, setDirty] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [notFound, setNotFound] = useState(false);
    const [busy, setBusy] = useState<null | 'upload' | 'save' | 'complete' | 'delete' | 'sync'>(null);
    const [error, setError] = useState<{ message: string; field: keyof DisposalInput | null } | null>(null);
    /** 이번에 올리고 아직 저장하지 않은 사진 — 떠날 때 지운다 */
    const unsaved = useRef<DisposalPhoto[]>([]);

    const load = useCallback(async () => {
        if (!orgId || (!assetId && !disposalId)) return;
        setLoading(true);
        setLoadError(false);
        setNotFound(false);
        try {
            let found: Disposal | null = null;
            let a: Asset | null = null;
            if (disposalId) {
                found = await getDisposal(disposalId);
                if (!found || found.organizationId !== orgId) { setNotFound(true); return; }
                a = await getAsset(found.assetId);
            } else if (assetId) {
                a = await getAsset(assetId);
                if (a && a.organizationId === orgId) found = await getPendingDisposalForAsset(orgId, a.id);
            }
            if (!a || a.organizationId !== orgId) { setNotFound(true); return; }
            const [acc, spaces, o] = await Promise.all([getAssetAccounting(a.id), getSpaces(orgId), getOrganization(orgId)]);
            const sName = spaces.find((s) => s.id === a.spaceId)?.name ?? null;
            setAsset(a);
            setAccounting(acc);
            setSpaceName(sName);
            setOrg({ name: o?.name ?? '', approvalLine: o?.hideApprovalLine ? [] : (o?.approvalLine ?? []) });
            // 직원 신청에서 열었으면 — 같은 기관·같은 재물의 새 신청일 때만 쓴다
            let req: DisposalRequest | null = null;
            if (requestId && !disposalId && !found?.requestId) {
                const r = await getDisposalRequest(requestId).catch(() => null);
                if (r && r.organizationId === orgId && r.assetId === a.id && r.status === 'requested') req = r;
            }
            setExisting(found);
            setRequest(req);
            setId(found?.id ?? newDisposalId());
            const base = found ? inputOf(found) : defaultDisposalInput(sName);
            setValues(req && !found
                ? { ...base, condition: req.condition, conditionNote: req.conditionNote, reason: req.reason, photos: req.photos }
                : base);
            // 결재 중 서류에 신청을 붙이려면 저장해야 한다
            setDirty(Boolean(req && found));
            setError(null);
        } catch {
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [orgId, assetId, disposalId, requestId]);

    useEffect(() => { void load(); }, [load]);

    // 저장하지 않고 떠나면 이번에 올린 사진을 지운다
    useEffect(() => () => {
        if (unsaved.current.length > 0) removeDisposalPhotoFiles(unsaved.current);
        unsaved.current = [];
    }, []);

    const readOnly = existing?.status === 'done';

    const set = useCallback(<K extends keyof DisposalInput>(key: K, value: DisposalInput[K]) => {
        setValues((prev) => ({ ...prev, [key]: value }));
        setDirty(true);
        setError((prev) => (prev?.field === key ? null : prev));
    }, []);

    /** 사진 더하기 — 남은 자리만큼 차례로 올린다 */
    const addPhotos = useCallback(async (files: File[]) => {
        if (!orgId || !id || readOnly) return;
        const room = DISPOSAL_MAX_PHOTOS - values.photos.length;
        if (room <= 0) { showToast(`사진은 ${DISPOSAL_MAX_PHOTOS}장까지 넣을 수 있어요.`, 'error'); return; }
        const picked = files.slice(0, room);
        if (files.length > room) showToast(`사진은 ${DISPOSAL_MAX_PHOTOS}장까지라 앞의 ${room}장만 올립니다.`, 'info');
        setBusy('upload');
        try {
            for (const f of picked) {
                const p = await uploadDisposalPhoto(orgId, id, f);
                unsaved.current.push(p);
                setValues((prev) => ({ ...prev, photos: [...prev.photos, p] }));
                setDirty(true);
            }
        } catch (e) {
            showToast(e instanceof Error && e.message.includes('사진') ? e.message : '사진을 올리지 못했습니다. 인터넷 연결을 확인해 주세요.', 'error');
        } finally {
            setBusy(null);
        }
    }, [orgId, id, readOnly, values.photos.length, showToast]);

    /** 사진 빼기 — 저장한 적 없는 사진은 파일도 바로 지운다(저장한 사진은 저장할 때 지운다) */
    const removePhoto = useCallback((path: string) => {
        if (readOnly) return;
        const fresh = unsaved.current.find((p) => p.path === path);
        if (fresh) {
            removeDisposalPhotoFiles([fresh]);
            unsaved.current = unsaved.current.filter((p) => p.path !== path);
        }
        setValues((prev) => ({ ...prev, photos: prev.photos.filter((p) => p.path !== path) }));
        setDirty(true);
    }, [readOnly]);

    /** 사진 순서 바꾸기 — 첫 사진이 세부현황의 '현재 사진'이 된다 */
    const movePhoto = useCallback((path: string, dir: -1 | 1) => {
        setValues((prev) => {
            const i = prev.photos.findIndex((p) => p.path === path);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= prev.photos.length) return prev;
            const photos = [...prev.photos];
            [photos[i], photos[j]] = [photos[j], photos[i]];
            return { ...prev, photos };
        });
        setDirty(true);
    }, []);

    const save = useCallback(async (): Promise<boolean> => {
        if (!orgId || !asset || readOnly) return false;
        const bad = validateDisposalInput(values);
        if (bad) { setError(bad); return false; }
        setBusy('save');
        setError(null);
        try {
            const clean: DisposalInput = {
                ...values,
                reason: values.reason.trim(), usageHistory: values.usageHistory.trim(), etc: values.etc.trim(),
                unit: values.unit.trim(), otherUse: values.otherUse.trim(),
                conditionNote: values.condition === 'other' ? values.conditionNote.trim() : '',
                disposalMethodNote: values.disposalMethod === 'other' ? values.disposalMethodNote.trim() : '',
            };
            await saveDisposal({
                id, existing, orgId, asset, snapshot: buildDisposalSnapshot(asset, accounting, spaceName),
                approvalLine: org.approvalLine, values: clean, requestId: request?.id ?? null,
            });
            unsaved.current = [];
            setRequest(null);
            const saved = await getDisposal(id);
            setExisting(saved);
            if (saved) setValues(inputOf(saved));
            setDirty(false);
            showToast(existing ? '서류를 저장했습니다.' : '서류를 저장했습니다. [서류 인쇄]로 PDF를 만들어 전자결재에 올리세요.', 'success');
            return true;
        } catch {
            showToast('저장하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.', 'error');
            return false;
        } finally {
            setBusy(null);
        }
    }, [orgId, asset, readOnly, values, id, existing, accounting, spaceName, org.approvalLine, request, showToast]);

    const print = useCallback(() => {
        if (!existing) { showToast('먼저 [저장]을 눌러 주세요.', 'error'); return; }
        if (dirty) { showToast('고친 내용이 있습니다. [저장]한 뒤 인쇄해 주세요.', 'error'); return; }
        printDisposal(existing, org.name, (msg) => showToast(msg, 'error'));
    }, [existing, dirty, org.name, showToast]);

    const complete = useCallback(async (): Promise<boolean> => {
        if (!existing || readOnly) return false;
        if (dirty) { showToast('고친 내용이 있습니다. [저장]한 뒤 결재 완료 처리를 해 주세요.', 'error'); return false; }
        const ok = await confirm({
            title: '결재 완료 처리할까요?',
            message: '기관 전자결재가 끝난 서류만 처리하세요. 재물 상태가 불용으로 바뀌고 변경 이력에 남습니다. 처리한 뒤에는 서류를 고치거나 지울 수 없습니다.',
            confirmText: '결재 완료 처리',
        });
        if (!ok) return false;
        setBusy('complete');
        try {
            // 화면을 연 사이 바뀌었을 수 있어 재물을 다시 읽는다
            const fresh = await getAsset(existing.assetId);
            if (!fresh) throw new Error('재물을 찾지 못함');
            await completeDisposal(existing, fresh);
            showToast('결재 완료 처리했습니다. 희망이음에서도 불용으로 바꾼 뒤 [희망이음 반영 완료]를 눌러 주세요.', 'success');
            // 재물 경로(새 서류 화면)에서 다시 읽으면 재물이 불용이라 '만들 수 없음'이 뜬다 — 화면이 서류 경로로 옮긴다
            if (disposalId) await load();
            return true;
        } catch {
            showToast('처리하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.', 'error');
            return false;
        } finally {
            setBusy(null);
        }
    }, [existing, readOnly, dirty, confirm, showToast, load, disposalId]);

    const remove = useCallback(async (): Promise<boolean> => {
        if (!existing || readOnly) return false;
        const ok = await confirm({
            title: '서류를 지울까요?',
            message: '결재 중인 서류와 올린 사진을 지웁니다. 되돌릴 수 없습니다.',
            confirmText: '지우기', confirmColor: 'danger',
        });
        if (!ok) return false;
        setBusy('delete');
        try {
            await deleteDisposal({ ...existing, photos: [...existing.photos, ...unsaved.current] });
            unsaved.current = [];
            showToast('서류를 지웠습니다.', 'success');
            return true;
        } catch {
            showToast('지우지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
            return false;
        } finally {
            setBusy(null);
        }
    }, [existing, readOnly, confirm, showToast]);

    const toggleSynced = useCallback(async () => {
        if (!existing || !readOnly) return;
        setBusy('sync');
        try {
            await setDisposalSynced(existing, !existing.syncDone);
            await load();
        } catch {
            showToast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
        } finally {
            setBusy(null);
        }
    }, [existing, readOnly, load, showToast]);

    return {
        orgId, asset, accounting, spaceName, org, existing, request, values, dirty, readOnly, loading, loadError, notFound, busy, error,
        set, addPhotos, removePhoto, movePhoto, save, print, complete, remove, toggleSynced, reload: load,
    };
}
