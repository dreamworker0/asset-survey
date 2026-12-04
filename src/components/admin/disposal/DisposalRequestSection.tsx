/**
 * DisposalRequestSection — [불용 결정] 목록의 '새 신청' 묶음 (관리자, 2026-12-04 불용 결정 2단계)
 *
 * 직원이 낸 처리 전 신청을 보여 준다. [서류 만들기]는 신청 내용(상태·사유·사진)으로 채운 서류 화면을 열고,
 * [반려]는 사유를 받아 신청한 직원에게 알린다(알림은 Functions 트리거).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import Modal from '../../common/Modal';
import { DISPOSAL_CONDITION_LABEL } from '../../../lib/disposal/form';
import { validateRejectReason } from '../../../lib/disposal/request';
import { toDateOrNull, toLocalDateStr } from '../../../lib/dateUtils';
import { DISPOSAL_REJECT_MAX } from '../../../schemas/disposalRequest';
import type { DisposalRequest } from '../../../types/disposalRequest';

const sub = 'text-xs text-surface-600 dark:text-surface-400';

interface Props {
    requests: DisposalRequest[];
    nameOf: (uid: string) => string;
    busyId: string | null;
    onReject: (r: DisposalRequest, reason: string) => Promise<boolean>;
}

export default function DisposalRequestSection({ requests, nameOf, busyId, onReject }: Props) {
    const [rejecting, setRejecting] = useState<DisposalRequest | null>(null);
    const [reason, setReason] = useState('');
    const [error, setError] = useState<string | null>(null);

    const openReject = (r: DisposalRequest) => { setRejecting(r); setReason(''); setError(null); };
    const submitReject = async () => {
        if (!rejecting) return;
        const bad = validateRejectReason(reason);
        if (bad) { setError(bad); return; }
        if (await onReject(rejecting, reason)) setRejecting(null);
    };

    return (
        <section className="glass-card p-5" aria-labelledby="disposal-requests">
            <h2 id="disposal-requests" className="font-semibold text-surface-900 dark:text-surface-100">새 신청 <span className={sub}>({requests.length}건)</span></h2>
            <p className={`${sub} mb-3`}>직원이 재물 화면에서 낸 불용 신청입니다. [서류 만들기]로 진행하거나 사유를 적어 반려하세요. 처리하면 신청한 직원에게 알림이 갑니다.</p>
            {requests.length === 0 ? <p className="text-sm text-surface-600 dark:text-surface-400">처리할 신청이 없습니다.</p> : (
                <ul className="divide-y divide-surface-200 dark:divide-surface-700">
                    {requests.map((r) => {
                        const at = toDateOrNull(r.createdAt ?? null);
                        return (
                            <li key={r.id} className="py-3 space-y-2">
                                <div>
                                    <Link to={`/admin/assets/${encodeURIComponent(r.assetId)}`} className="font-medium text-surface-900 dark:text-surface-100 hover:underline">
                                        {r.assetName ?? '(품명 없음)'} <span className="font-mono text-sm text-surface-600 dark:text-surface-400">{r.assetCode}</span>
                                    </Link>
                                    <p className={sub}>
                                        {nameOf(r.requestedByUid)}{at ? ` · ${toLocalDateStr(at)} 신청` : ''} · {r.condition === 'other' && r.conditionNote ? r.conditionNote : DISPOSAL_CONDITION_LABEL[r.condition]}
                                    </p>
                                </div>
                                <p className="text-sm text-surface-700 dark:text-surface-300 break-words whitespace-pre-line">{r.reason}</p>
                                {r.photos.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                        {r.photos.map((p, i) => (
                                            <a key={p.path} href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`신청 사진 ${i + 1} 크게 보기`}>
                                                <img src={p.thumbUrl || p.url} alt="" className="w-20 h-20 object-cover rounded-lg border border-surface-200 dark:border-surface-700" />
                                            </a>
                                        ))}
                                    </div>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    <Link to={`/admin/assets/${encodeURIComponent(r.assetId)}/disposal?request=${encodeURIComponent(r.id)}`}
                                        className="btn-primary btn-sm min-h-[48px] px-4 inline-flex items-center">서류 만들기</Link>
                                    <button type="button" className="btn-secondary btn-sm min-h-[48px] px-4" disabled={busyId === r.id} onClick={() => openReject(r)}>반려</button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            <Modal open={rejecting !== null} title="불용 신청 반려" titleId="reject-request-title" onClose={() => setRejecting(null)}>
                <form noValidate onSubmit={(e) => { e.preventDefault(); void submitReject(); }} className="space-y-3">
                    <p className="text-sm text-surface-700 dark:text-surface-300 break-keep">
                        {rejecting ? `${rejecting.assetName ?? rejecting.assetCode} 신청을 반려합니다. ` : ''}사유는 신청한 직원에게 그대로 보입니다.
                    </p>
                    <label htmlFor="reject-reason" className="block text-sm font-medium text-surface-700 dark:text-surface-300">반려 사유 <span className="text-red-600" aria-hidden="true">*</span></label>
                    <textarea id="reject-reason" rows={3} className="input w-full" value={reason} maxLength={DISPOSAL_REJECT_MAX}
                        placeholder="예: 수리하면 더 쓸 수 있어 수리를 맡기겠습니다."
                        aria-required="true" aria-invalid={error ? true : undefined} aria-describedby={error ? 'reject-error' : undefined}
                        onChange={(e) => { setReason(e.target.value); setError(null); }} />
                    {error && <p id="reject-error" className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
                    <div className="flex justify-end gap-2">
                        <button type="button" className="btn-secondary min-h-[48px] px-4" onClick={() => setRejecting(null)}>닫기</button>
                        <button type="submit" className="btn-danger min-h-[48px] px-4" disabled={rejecting !== null && busyId === rejecting.id}>반려하기</button>
                    </div>
                </form>
            </Modal>
        </section>
    );
}
