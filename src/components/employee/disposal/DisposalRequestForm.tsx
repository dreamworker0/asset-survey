/**
 * DisposalRequestForm — 직원 불용 신청 (2026-12-04, 불용 결정 2단계)
 *
 * /employee/assets/:assetId/disposal-request — 재물 상세의 [불용 신청]에서 연다.
 * 물품 상태·사유·사진(최대 4장)을 받아 재물 담당자(기관 관리자)에게 보낸다. 상태와 저장은 useDisposalRequestForm.
 */
import { useEffect, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useDisposalRequestForm from '../../../hooks/useDisposalRequestForm';
import { DISPOSAL_CONDITION_LABEL } from '../../../lib/disposal/form';
import { REQUEST_STATUS_LABEL } from '../../../lib/disposal/request';
import { ASSET_STATUS_LABEL } from '../../../lib/import/values';
import { DISPOSAL_LONG_MAX, DISPOSAL_MAX_PHOTOS, DISPOSAL_SHORT_MAX } from '../../../schemas/disposal';
import type { DisposalCondition } from '../../../types/disposal';

const sub = 'text-xs text-surface-600 dark:text-surface-400';
const labelCls = 'block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1';

export default function DisposalRequestForm() {
    const { assetId } = useParams<{ assetId: string }>();
    const navigate = useNavigate();
    const f = useDisposalRequestForm(assetId);
    const v = f.values;
    const fileRef = useRef<HTMLInputElement>(null);
    const busy = f.busy !== null;

    useEffect(() => {
        if (f.error?.field) document.getElementById(`request-${f.error.field}`)?.focus();
    }, [f.error]);

    if (f.loading) return <div className="flex justify-center py-20" role="status" aria-label="불러오는 중"><div className="w-8 h-8 spinner" aria-hidden="true" /></div>;

    const back = assetId ? `/employee/assets/${encodeURIComponent(assetId)}` : '/employee/assets';
    const notice = (text: string, action?: { to: string; label: string }) => (
        <div className="max-w-lg mx-auto glass-card p-6 text-center">
            <p className="text-surface-700 dark:text-surface-300 mb-4 break-keep" role="alert">{text}</p>
            <div className="flex flex-wrap justify-center gap-2">
                {f.loadError && <button type="button" className="btn-secondary min-h-[48px] px-4" onClick={() => void f.reload()}>다시 불러오기</button>}
                <Link to={action?.to ?? back} className="btn-primary min-h-[48px] px-5 inline-flex items-center">{action?.label ?? '재물 정보로'}</Link>
            </div>
        </div>
    );

    if (f.loadError) return notice('불러오지 못했습니다. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.');
    if (f.notFound || !f.asset) return notice('이 기관에 없는 재물입니다.', { to: '/employee/assets', label: '재물 목록' });
    const a = f.asset;
    if (f.open) {
        return notice(`이 재물은 이미 불용을 신청했습니다(${REQUEST_STATUS_LABEL[f.open.status]}). 처리되면 알림으로 알려 드려요.`,
            { to: '/employee/disposal-requests', label: '내 불용 신청' });
    }
    if (a.status !== 'active') return notice(`이 재물은 이미 '${ASSET_STATUS_LABEL[a.status]}' 상태라 불용을 신청할 수 없습니다.`);

    const onSubmit = async () => {
        if (await f.submit()) navigate('/employee/disposal-requests', { replace: true });
    };

    return (
        <div className="max-w-lg mx-auto animate-fade-in space-y-4">
            <Link to={back} className="inline-flex items-center gap-1 text-sm font-medium text-primary-700 dark:text-primary-300 min-h-[48px] pr-2">
                <span aria-hidden="true">←</span> 재물 정보
            </Link>
            <div>
                <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100">불용 신청</h1>
                <p className="text-sm text-surface-700 dark:text-surface-300 mt-1">
                    <span className="font-medium">{a.name ?? '(품명 없음)'}</span> <span className="font-mono">{a.code}</span>
                </p>
                <p className={`${sub} mt-1 break-keep`}>
                    고장·노후로 더 쓸 수 없는 물건이면 신청해 주세요. 재물 담당자가 확인해 불용 결정 서류로 진행하거나, 사유를 적어 반려합니다.
                </p>
            </div>

            <form className="glass-card p-5" noValidate onSubmit={(e) => { e.preventDefault(); void onSubmit(); }}>
                <fieldset disabled={busy} className="space-y-4">
                    <legend className="sr-only">신청 내용</legend>
                    <div>
                        <label htmlFor="request-condition" className={labelCls}>물품의 상태</label>
                        <select id="request-condition" className="input w-full min-h-[48px]" value={v.condition}
                            onChange={(e) => f.set('condition', e.target.value as DisposalCondition)}>
                            {(Object.keys(DISPOSAL_CONDITION_LABEL) as DisposalCondition[]).map((c) => <option key={c} value={c}>{DISPOSAL_CONDITION_LABEL[c]}</option>)}
                        </select>
                    </div>
                    {v.condition === 'other' && (
                        <div>
                            <label htmlFor="request-conditionNote" className={labelCls}>상태(직접 적기)</label>
                            <input id="request-conditionNote" type="text" className="input w-full min-h-[48px]" value={v.conditionNote} maxLength={DISPOSAL_SHORT_MAX}
                                placeholder="예: 부품 단종" onChange={(e) => f.set('conditionNote', e.target.value)}
                                aria-invalid={f.error?.field === 'conditionNote' || undefined} />
                        </div>
                    )}
                    <div>
                        <label htmlFor="request-reason" className={labelCls}>신청 사유 <span className="text-red-600" aria-hidden="true">*</span></label>
                        <textarea id="request-reason" rows={4} className="input w-full" value={v.reason} maxLength={DISPOSAL_LONG_MAX}
                            placeholder="예: 다리 이음새가 부러져 흔들리고, 수리해도 오래 쓰기 어려워 보입니다."
                            aria-required="true" aria-invalid={f.error?.field === 'reason' || undefined}
                            aria-describedby={f.error ? 'request-error' : undefined}
                            onChange={(e) => f.set('reason', e.target.value)} />
                    </div>
                    {f.error && <p id="request-error" className="text-sm text-red-700 dark:text-red-300" role="alert">{f.error.message}</p>}
                </fieldset>
            </form>

            <section className="glass-card p-5" aria-labelledby="request-photos">
                <h2 id="request-photos" className="font-semibold text-surface-900 dark:text-surface-100 mb-1">물품 사진 <span className="text-xs font-normal text-surface-600 dark:text-surface-400">(선택)</span></h2>
                <p className={`${sub} mb-3`}>
                    고장 난 곳이 보이게 {DISPOSAL_MAX_PHOTOS}장까지 올립니다. 사람이나 개인정보(명단·화면)가 찍히지 않게 물건만 찍어 주세요.
                </p>
                <div className="grid grid-cols-2 gap-3">
                    {v.photos.map((p, i) => (
                        <figure key={p.path} className="space-y-1">
                            <img src={p.thumbUrl || p.url} alt={`물품 사진 ${i + 1}`} className="w-full aspect-square object-cover rounded-xl border border-surface-200 dark:border-surface-700" />
                            <button type="button" className="btn-secondary btn-sm min-h-[48px] w-full" disabled={busy} onClick={() => f.removePhoto(p.path)}>빼기</button>
                        </figure>
                    ))}
                    {v.photos.length < DISPOSAL_MAX_PHOTOS && (
                        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
                            className="aspect-square rounded-xl border-2 border-dashed border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:border-primary-400 hover:text-primary-600 dark:hover:text-primary-300 flex flex-col items-center justify-center gap-1">
                            <span className="text-2xl" aria-hidden="true">📷</span>
                            <span className="font-medium text-sm">{f.busy === 'upload' ? '올리는 중…' : '사진 더하기'}</span>
                        </button>
                    )}
                </div>
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" aria-label="물품 사진 고르기"
                    onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) void f.addPhotos(files); }} />
            </section>

            <button type="button" className="btn-primary min-h-[52px] w-full" disabled={busy} onClick={() => void onSubmit()}>
                {f.busy === 'submit' ? '신청하는 중…' : '불용 신청하기'}
            </button>
        </div>
    );
}
