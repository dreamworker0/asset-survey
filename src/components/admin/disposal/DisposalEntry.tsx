/**
 * DisposalEntry — 재물 상세의 '불용 결정' 칸 (관리자, 2026-12-04 불용 결정 1단계)
 *
 * 운영 중인 재물: 결재 중인 서류가 없으면 [불용 결정 서류 만들기], 있으면 [이어서 하기].
 * 이미 불용·폐기인 재물: 결재 중 서류가 남아 있으면 이어서 하기만, 아니면 칸을 보이지 않는다.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPendingDisposalForAsset } from '../../../lib/firestore';
import type { Asset } from '../../../types/asset';
import type { Disposal } from '../../../types/disposal';

export default function DisposalEntry({ asset }: { asset: Asset }) {
    const [pending, setPending] = useState<Disposal | null | undefined>(undefined);

    useEffect(() => {
        let alive = true;
        getPendingDisposalForAsset(asset.organizationId, asset.id)
            .then((d) => { if (alive) setPending(d); })
            .catch(() => { if (alive) setPending(null); });
        return () => { alive = false; };
    }, [asset.organizationId, asset.id]);

    if (pending === undefined) return null;
    if (!pending && asset.status !== 'active') return null;
    const to = `/admin/assets/${encodeURIComponent(asset.id)}/disposal`;

    return (
        <section className="glass-card p-5" aria-labelledby="asset-disposal">
            <h2 id="asset-disposal" className="font-semibold text-surface-900 dark:text-surface-100 mb-1">불용 결정</h2>
            <p className="text-sm text-surface-700 dark:text-surface-300 break-keep">
                {pending
                    ? `결재 중인 불용 결정 서류가 있습니다(작성일 ${pending.docDate}). 결재가 끝나면 [결재 완료 처리]를 눌러 주세요.`
                    : '고장·노후로 더 쓸 수 없는 재물이면 불용결정신청서·물품사진·세부현황을 만들어 인쇄할 수 있습니다.'}
            </p>
            <Link to={to} className={`${pending ? 'btn-primary' : 'btn-secondary'} min-h-[48px] px-4 mt-3 inline-flex items-center`}>
                {pending ? '불용 결정 이어서 하기' : '불용 결정 서류 만들기'}
            </Link>
        </section>
    );
}
