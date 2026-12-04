/**
 * DisposalList — 불용 결정 목록 (관리자, 2026-12-04 불용 결정 1단계)
 *
 * /admin/disposals — 결재 중 · 희망이음 반영 전 · 끝남. 새 서류는 재물 상세의 [불용 결정 서류 만들기]에서 만든다.
 * 2단계(2026-12-04): 맨 위에 직원의 새 불용 신청(DisposalRequestSection).
 */
import { Link } from 'react-router-dom';
import useDisposalList from '../../../hooks/useDisposalList';
import DisposalRequestSection from './DisposalRequestSection';
import { conditionText } from '../../../lib/disposal/form';
import { toDateOrNull, toLocalDateStr } from '../../../lib/dateUtils';
import type { Disposal } from '../../../types/disposal';

const sub = 'text-xs text-surface-600 dark:text-surface-400';

export default function DisposalList() {
    const l = useDisposalList();

    if (l.loading) return <div className="flex justify-center py-20" role="status" aria-label="불용 결정 목록을 불러오는 중"><div className="w-8 h-8 spinner" aria-hidden="true" /></div>;
    if (l.error) {
        return (
            <div className="max-w-lg mx-auto glass-card p-6 text-center">
                <p className="text-surface-700 dark:text-surface-300 mb-4 break-keep" role="alert">목록을 불러오지 못했습니다. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.</p>
                <button type="button" className="btn-secondary min-h-[48px] px-4" onClick={() => void l.reload()}>다시 불러오기</button>
            </div>
        );
    }

    const section = (key: string, title: string, help: string, items: Disposal[], empty: string, sync: boolean) => (
        <section className="glass-card p-5" aria-labelledby={`disposal-${key}`}>
            <h2 id={`disposal-${key}`} className="font-semibold text-surface-900 dark:text-surface-100">{title} <span className={sub}>({items.length}건)</span></h2>
            <p className={`${sub} mb-3`}>{help}</p>
            {items.length === 0 ? <p className="text-sm text-surface-600 dark:text-surface-400">{empty}</p> : (
                <ul className="divide-y divide-surface-200 dark:divide-surface-700">
                    {items.map((d) => (
                        <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
                            <Link to={`/admin/disposals/${encodeURIComponent(d.id)}`} className="flex-1 min-w-[12rem] min-h-[48px] flex flex-col justify-center hover:text-primary-700 dark:hover:text-primary-300">
                                <span className="font-medium text-surface-900 dark:text-surface-100">{d.snapshot.name ?? '(품명 없음)'} <span className="font-mono text-sm text-surface-600 dark:text-surface-400">{d.snapshot.code}</span></span>
                                <span className={sub}>
                                    작성일 {d.docDate} · {conditionText(d)}
                                    {d.status === 'done' && toDateOrNull(d.doneAt ?? null) ? ` · 결재 완료 ${toLocalDateStr(toDateOrNull(d.doneAt ?? null)!)}` : ''}
                                </span>
                            </Link>
                            {sync && (
                                <button type="button" className={`${d.syncDone ? 'btn-secondary' : 'btn-primary'} btn-sm min-h-[48px] px-3`} disabled={l.busyId === d.id}
                                    aria-pressed={d.syncDone} onClick={() => void l.toggleSynced(d)}>
                                    {d.syncDone ? '반영 취소' : '희망이음 반영 완료'}
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );

    return (
        <div className="max-w-3xl mx-auto animate-fade-in space-y-4">
            <div>
                <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100">불용 결정</h1>
                <p className="text-sm text-surface-600 dark:text-surface-400 mt-1 break-keep">
                    불용결정신청서·물품사진·세부현황을 만들어 인쇄하고, 결재가 끝나면 재물을 불용으로 바꿉니다.
                    새 서류는 <Link to="/admin/assets" className="text-primary-700 dark:text-primary-300 underline">재물 목록</Link>에서 재물을 열고 [불용 결정 서류 만들기]를 누르세요.
                </p>
            </div>
            <DisposalRequestSection requests={l.requests} nameOf={l.nameOf} busyId={l.busyId} onReject={l.reject} />
            {section('pending', '결재 중', '기관 전자결재에 올린 서류입니다. 결재가 끝나면 서류를 열어 [결재 완료 처리]를 누르세요.', l.groups.pending, '결재 중인 서류가 없습니다.', false)}
            {section('tosync', '희망이음 반영 전', '재물은 앱에서 불용이 됐습니다. 희망이음에서도 불용으로 바꾼 뒤 체크하세요. 바꾸기 전에 대장을 다시 가져오면 운영으로 되돌아갑니다.', l.groups.toSync, '반영할 서류가 없습니다.', true)}
            {section('finished', '끝남', '결재와 희망이음 반영을 모두 마친 서류입니다. 열어서 다시 인쇄할 수 있습니다.', l.groups.finished, '아직 없습니다.', true)}
        </div>
    );
}
