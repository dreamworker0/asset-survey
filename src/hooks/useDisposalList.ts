/**
 * useDisposalList — 불용 결정 목록 (2026-12-04, 불용 결정 1단계)
 *
 * 기관의 불용 결정 서류를 결재 중 · 희망이음 반영 전 · 끝남으로 나눠 보여 준다.
 * 희망이음 반영 체크는 여기서도 바로 한다(조사 보고서의 희망이음 반영 목록과 같은 역할).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { listDisposals, setDisposalSynced } from '../lib/firestore';
import type { Disposal } from '../types/disposal';

export interface DisposalGroups {
    pending: Disposal[];
    toSync: Disposal[];
    finished: Disposal[];
}

/** 결재 중 · 희망이음 반영 전(결재 완료) · 끝남(반영까지 마침) */
export function groupDisposals(list: Disposal[]): DisposalGroups {
    return {
        pending: list.filter((d) => d.status === 'pending'),
        toSync: list.filter((d) => d.status === 'done' && !d.syncDone),
        finished: list.filter((d) => d.status === 'done' && d.syncDone),
    };
}

export default function useDisposalList() {
    const { userData } = useAuth();
    const { showToast } = useToast();
    const orgId = userData?.organizationId ?? null;
    const [list, setList] = useState<Disposal[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!orgId) return;
        setLoading(true);
        setError(false);
        try {
            setList(await listDisposals(orgId));
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    }, [orgId]);

    useEffect(() => { void load(); }, [load]);

    const toggleSynced = useCallback(async (d: Disposal) => {
        setBusyId(d.id);
        try {
            await setDisposalSynced(d, !d.syncDone);
            setList((prev) => prev.map((x) => (x.id === d.id ? { ...x, syncDone: !d.syncDone } : x)));
        } catch {
            showToast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
        } finally {
            setBusyId(null);
        }
    }, [showToast]);

    const groups = useMemo(() => groupDisposals(list), [list]);
    return { groups, total: list.length, loading, error, busyId, toggleSynced, reload: load };
}
