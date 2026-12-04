/**
 * useMyDisposalRequests — 내가 낸 불용 신청 목록 (직원, 2026-12-04 불용 결정 2단계)
 *
 * 처리 전(처리 대기) 신청은 취소할 수 있다(사진도 지운다). 진행 중·완료·반려는 기록으로 남는다.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { useConfirm } from './useConfirm';
import { listMyDisposalRequests, cancelDisposalRequest } from '../lib/firestore';
import type { DisposalRequest } from '../types/disposalRequest';

export default function useMyDisposalRequests() {
    const { user, userData } = useAuth();
    const { showToast } = useToast();
    const { confirm } = useConfirm();
    const orgId = userData?.organizationId ?? null;
    const uid = user?.uid ?? null;

    const [items, setItems] = useState<DisposalRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!orgId || !uid) return;
        setLoading(true);
        setLoadError(false);
        try {
            setItems(await listMyDisposalRequests(orgId, uid));
        } catch {
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [orgId, uid]);

    useEffect(() => { void load(); }, [load]);

    const cancel = useCallback(async (r: DisposalRequest) => {
        if (r.status !== 'requested') return;
        const ok = await confirm({
            title: '신청을 취소할까요?',
            message: '아직 처리하지 않은 신청과 올린 사진을 지웁니다.',
            confirmText: '신청 취소', confirmColor: 'danger',
        });
        if (!ok) return;
        setBusyId(r.id);
        try {
            await cancelDisposalRequest(r);
            setItems((prev) => prev.filter((x) => x.id !== r.id));
            showToast('신청을 취소했습니다.', 'success');
        } catch {
            // 그사이 담당자가 처리했으면 Rules가 막는다 — 다시 불러와 지금 상태를 보여 준다
            showToast('취소하지 못했습니다. 그사이 처리됐을 수 있어 목록을 다시 불러옵니다.', 'error');
            void load();
        } finally {
            setBusyId(null);
        }
    }, [confirm, showToast, load]);

    return { items, loading, loadError, busyId, cancel, reload: load };
}
