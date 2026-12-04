/**
 * useDisposalRequestForm — 직원 불용 신청 한 건 (2026-12-04, 불용 결정 2단계)
 *
 * `/employee/assets/:assetId/disposal-request`에서 연다. 운영 중인 재물만 신청할 수 있고,
 * 이 재물에 내가 낸 신청이 아직 끝나지 않았으면(처리 대기·진행 중) 새로 받지 않는다.
 * 사진은 신청 전에 올린다(신청 ID를 미리 만든다). 신청하지 않고 떠나면 올린 사진을 지운다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import {
    getAsset, newDisposalRequestId, uploadDisposalRequestPhoto, removeDisposalPhotoFiles, createDisposalRequest,
    getMyOpenRequestForAsset,
} from '../lib/firestore';
import { defaultRequestInput, validateRequestInput } from '../lib/disposal/request';
import { DISPOSAL_MAX_PHOTOS } from '../schemas/disposal';
import type { Asset } from '../types/asset';
import type { DisposalPhoto } from '../types/disposal';
import type { DisposalRequest, DisposalRequestInput } from '../types/disposalRequest';

export default function useDisposalRequestForm(assetId: string | undefined) {
    const { user, userData } = useAuth();
    const { showToast } = useToast();
    const orgId = userData?.organizationId ?? null;
    const uid = user?.uid ?? null;

    const [asset, setAsset] = useState<Asset | null>(null);
    const [open, setOpen] = useState<DisposalRequest | null>(null);
    const [id] = useState(() => newDisposalRequestId());
    const [values, setValues] = useState<DisposalRequestInput>(defaultRequestInput);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [notFound, setNotFound] = useState(false);
    const [busy, setBusy] = useState<null | 'upload' | 'submit'>(null);
    const [error, setError] = useState<{ message: string; field: keyof DisposalRequestInput } | null>(null);
    const [submitted, setSubmitted] = useState(false);
    /** 올리고 아직 신청하지 않은 사진 — 떠날 때 지운다 */
    const unsaved = useRef<DisposalPhoto[]>([]);

    const load = useCallback(async () => {
        if (!orgId || !uid || !assetId) return;
        setLoading(true);
        setLoadError(false);
        setNotFound(false);
        try {
            const a = await getAsset(assetId);
            if (!a || a.organizationId !== orgId) { setNotFound(true); return; }
            setAsset(a);
            setOpen(await getMyOpenRequestForAsset(orgId, uid, a.id));
        } catch {
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [orgId, uid, assetId]);

    useEffect(() => { void load(); }, [load]);

    useEffect(() => () => {
        if (unsaved.current.length > 0) removeDisposalPhotoFiles(unsaved.current);
        unsaved.current = [];
    }, []);

    const set = useCallback(<K extends keyof DisposalRequestInput>(key: K, value: DisposalRequestInput[K]) => {
        setValues((prev) => ({ ...prev, [key]: value }));
        setError((prev) => (prev?.field === key ? null : prev));
    }, []);

    const addPhotos = useCallback(async (files: File[]) => {
        if (!orgId) return;
        const room = DISPOSAL_MAX_PHOTOS - values.photos.length;
        if (room <= 0) { showToast(`사진은 ${DISPOSAL_MAX_PHOTOS}장까지 넣을 수 있어요.`, 'error'); return; }
        const picked = files.slice(0, room);
        if (files.length > room) showToast(`사진은 ${DISPOSAL_MAX_PHOTOS}장까지라 앞의 ${room}장만 올립니다.`, 'info');
        setBusy('upload');
        try {
            for (const f of picked) {
                const p = await uploadDisposalRequestPhoto(orgId, id, f);
                unsaved.current.push(p);
                setValues((prev) => ({ ...prev, photos: [...prev.photos, p] }));
            }
        } catch (e) {
            showToast(e instanceof Error && e.message.includes('사진') ? e.message : '사진을 올리지 못했습니다. 인터넷 연결을 확인해 주세요.', 'error');
        } finally {
            setBusy(null);
        }
    }, [orgId, id, values.photos.length, showToast]);

    const removePhoto = useCallback((path: string) => {
        const fresh = unsaved.current.find((p) => p.path === path);
        if (fresh) {
            removeDisposalPhotoFiles([fresh]);
            unsaved.current = unsaved.current.filter((p) => p.path !== path);
        }
        setValues((prev) => ({ ...prev, photos: prev.photos.filter((p) => p.path !== path) }));
    }, []);

    const submit = useCallback(async (): Promise<boolean> => {
        if (!orgId || !asset || open || asset.status !== 'active') return false;
        const bad = validateRequestInput(values);
        if (bad) { setError(bad); return false; }
        setBusy('submit');
        setError(null);
        try {
            await createDisposalRequest({
                id, orgId, asset,
                values: {
                    ...values, reason: values.reason.trim(),
                    conditionNote: values.condition === 'other' ? values.conditionNote.trim() : '',
                },
            });
            unsaved.current = [];
            setSubmitted(true);
            showToast('불용을 신청했습니다. 재물 담당자가 처리하면 알림으로 알려 드려요.', 'success');
            return true;
        } catch {
            showToast('신청하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.', 'error');
            return false;
        } finally {
            setBusy(null);
        }
    }, [orgId, asset, open, values, id, showToast]);

    return {
        asset, open, values, loading, loadError, notFound, busy, error, submitted,
        set, addPhotos, removePhoto, submit, reload: load,
    };
}
