/**
 * DisposalRequestEntry — 직원 재물 상세의 '불용 신청' 칸 (2026-12-04, 불용 결정 2단계)
 *
 * 운영 중인 재물: 내가 낸 신청이 끝나지 않았으면 그 상태와 [내 불용 신청], 아니면 [불용 신청].
 * 이미 불용·폐기인 재물: 끝나지 않은 내 신청이 있을 때만 보여 준다.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../hooks/useAuth';
import { getMyOpenRequestForAsset } from '../../../lib/firestore';
import { REQUEST_STATUS_LABEL } from '../../../lib/disposal/request';
import type { Asset } from '../../../types/asset';
import type { DisposalRequest } from '../../../types/disposalRequest';

export default function DisposalRequestEntry({ asset }: { asset: Asset }) {
    const { user } = useAuth();
    const uid = user?.uid ?? null;
    const [open, setOpen] = useState<DisposalRequest | null | undefined>(undefined);

    useEffect(() => {
        if (!uid) return;
        let alive = true;
        getMyOpenRequestForAsset(asset.organizationId, uid, asset.id)
            .then((r) => { if (alive) setOpen(r); })
            .catch(() => { if (alive) setOpen(null); });
        return () => { alive = false; };
    }, [asset.organizationId, asset.id, uid]);

    if (open === undefined) return null;
    if (!open && asset.status !== 'active') return null;

    return (
        <section className="glass-card p-5" aria-labelledby="asset-disposal-request">
            <h2 id="asset-disposal-request" className="font-semibold text-surface-900 dark:text-surface-100 mb-1">불용 신청</h2>
            <p className="text-sm text-surface-700 dark:text-surface-300 break-keep">
                {open
                    ? `이 재물은 불용을 신청했습니다(${REQUEST_STATUS_LABEL[open.status]}). 처리되면 알림으로 알려 드려요.`
                    : '고장·노후로 더 쓸 수 없는 물건이면 재물 담당자에게 불용을 신청할 수 있습니다.'}
            </p>
            <Link to={open ? '/employee/disposal-requests' : `/employee/assets/${encodeURIComponent(asset.id)}/disposal-request`}
                className="btn-secondary min-h-[48px] px-4 mt-3 inline-flex items-center">
                {open ? '내 불용 신청' : '불용 신청'}
            </Link>
        </section>
    );
}
