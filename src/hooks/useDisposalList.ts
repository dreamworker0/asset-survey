/**
 * useDisposalList — 불용 결정 목록 (2026-12-04, 불용 결정 1단계)
 *
 * 기관의 불용 결정 서류를 결재 중 · 희망이음 반영 전 · 끝남으로 나눠 보여 준다.
 * 희망이음 반영 체크는 여기서도 바로 한다(조사 보고서의 희망이음 반영 목록과 같은 역할).
 * 2단계(2026-12-04): 직원의 새 불용 신청을 맨 위에 보이고, 사유를 적어 반려한다. 신청자 이름은 기관 구성원 목록으로 바꾼다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { listDisposals, setDisposalSynced, listOpenDisposalRequests, rejectDisposalRequest, getOrganizationMembers } from '../lib/firestore';
import type { Disposal } from '../types/disposal';
import type { DisposalRequest } from '../types/disposalRequest';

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
    const [requests, setRequests] = useState<DisposalRequest[]>([]);
    const [names, setNames] = useState<Map<string, string>>(new Map());
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!orgId) return;
        setLoading(true);
        setError(false);
        try {
            const [ds, rs, members] = await Promise.all([
                listDisposals(orgId),
                listOpenDisposalRequests(orgId),
                // 이름을 못 읽어도 목록은 보여 준다
                getOrganizationMembers(orgId).catch(() => []),
            ]);
            setList(ds);
            setRequests(rs);
            setNames(new Map(members.map((m) => [m.uid ?? m.id, m.name ?? ''])));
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

    /** 반려 — 성공하면 목록에서 뺀다 */
    const reject = useCallback(async (r: DisposalRequest, reason: string): Promise<boolean> => {
        setBusyId(r.id);
        try {
            await rejectDisposalRequest(r, reason);
            setRequests((prev) => prev.filter((x) => x.id !== r.id));
            showToast('반려했습니다. 신청한 직원에게 사유와 함께 알립니다.', 'success');
            return true;
        } catch {
            showToast('반려하지 못했습니다. 그사이 처리됐을 수 있어 목록을 다시 불러옵니다.', 'error');
            void load();
            return false;
        } finally {
            setBusyId(null);
        }
    }, [showToast, load]);

    /** 신청자 이름 — 기관을 떠난 사람은 표시만 바꾼다 */
    const nameOf = useCallback((uid: string) => names.get(uid) || '기관을 떠난 직원', [names]);

    const groups = useMemo(() => groupDisposals(list), [list]);
    return { groups, requests, nameOf, total: list.length, loading, error, busyId, toggleSynced, reject, reload: load };
}
