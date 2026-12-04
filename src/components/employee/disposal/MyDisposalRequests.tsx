/**
 * MyDisposalRequests — 내 불용 신청 (직원, 2026-12-04 불용 결정 2단계)
 *
 * /employee/disposal-requests — 더보기 메뉴와 처리 알림에서 연다. 상태(처리 대기·진행 중·완료·반려)와
 * 반려 사유를 보여 주고, 처리 대기 신청은 취소할 수 있다.
 */
import { Link } from 'react-router-dom';
import useMyDisposalRequests from '../../../hooks/useMyDisposalRequests';
import { DISPOSAL_CONDITION_LABEL } from '../../../lib/disposal/form';
import { REQUEST_STATUS_LABEL } from '../../../lib/disposal/request';
import { toDateOrNull, toLocalDateStr } from '../../../lib/dateUtils';
import type { DisposalRequestStatus } from '../../../types/disposalRequest';

const BADGE: Record<DisposalRequestStatus, string> = {
    requested: 'bg-surface-100 text-surface-700 dark:bg-surface-800 dark:text-surface-200',
    accepted: 'bg-primary-50 text-primary-800 dark:bg-primary-900/30 dark:text-primary-200',
    done: 'bg-accent-50 text-accent-800 dark:bg-accent-900/30 dark:text-accent-300',
    rejected: 'bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-300',
};

const dateOf = (ts: unknown) => {
    const d = toDateOrNull(ts ?? null);
    return d ? toLocalDateStr(d) : '';
};

export default function MyDisposalRequests() {
    const { items, loading, loadError, busyId, cancel, reload } = useMyDisposalRequests();

    return (
        <div className="max-w-lg mx-auto animate-fade-in space-y-3">
            <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100">내 불용 신청</h1>
            <p className="text-sm text-surface-700 dark:text-surface-300 break-keep">
                재물 화면에서 [불용 신청]을 누르면 여기에 쌓입니다. 재물 담당자가 처리하면 알림으로 알려 드려요.
            </p>

            {loading ? (
                <div className="flex justify-center py-12" role="status" aria-label="불러오는 중"><div className="w-8 h-8 spinner" aria-hidden="true" /></div>
            ) : loadError ? (
                <div className="glass-card p-5 text-center">
                    <p className="text-sm text-surface-700 dark:text-surface-300 mb-3" role="alert">불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</p>
                    <button type="button" className="btn-secondary min-h-[48px] px-4" onClick={() => void reload()}>다시 불러오기</button>
                </div>
            ) : items.length === 0 ? (
                <div className="glass-card p-5 text-center">
                    <p className="text-sm text-surface-700 dark:text-surface-300 mb-3">아직 낸 신청이 없습니다.</p>
                    <Link to="/employee/assets" className="btn-secondary min-h-[48px] px-4 inline-flex items-center">재물 목록</Link>
                </div>
            ) : (
                <ul className="space-y-3">
                    {items.map((r) => (
                        <li key={r.id} className="glass-card p-4 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                                <Link to={`/employee/assets/${encodeURIComponent(r.assetId)}`} className="min-w-0 font-medium text-surface-900 dark:text-surface-100 hover:underline">
                                    {r.assetName ?? '(품명 없음)'} <span className="font-mono text-sm text-surface-600 dark:text-surface-400">{r.assetCode}</span>
                                </Link>
                                <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${BADGE[r.status]}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
                            </div>
                            <p className="text-xs text-surface-600 dark:text-surface-400">
                                {dateOf(r.createdAt)} 신청 · {r.condition === 'other' && r.conditionNote ? r.conditionNote : DISPOSAL_CONDITION_LABEL[r.condition]}
                            </p>
                            <p className="text-sm text-surface-700 dark:text-surface-300 break-words whitespace-pre-line">{r.reason}</p>
                            {r.status === 'rejected' && r.rejectReason && (
                                <p className="text-sm rounded-xl p-3 text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-900/20 break-words">반려 사유: {r.rejectReason}</p>
                            )}
                            {r.status === 'requested' && (
                                <button type="button" className="btn-secondary btn-sm min-h-[48px] px-4" disabled={busyId === r.id} onClick={() => void cancel(r)}>
                                    {busyId === r.id ? '취소하는 중…' : '신청 취소'}
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
