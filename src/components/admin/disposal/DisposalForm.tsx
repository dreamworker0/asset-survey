/**
 * DisposalForm — 불용 결정 서류 (관리자, 2026-12-04 불용 결정 1단계)
 *
 * /admin/assets/:assetId/disposal — 재물에서 새로 만들거나, 결재 중인 서류를 이어서 쓴다.
 * /admin/disposals/:disposalId — 목록에서 연다. 결재를 마친 서류는 읽기만 된다.
 *
 * 재물에서 채울 수 있는 칸(품명·단가·취득일·사용연수 등)은 자동으로 보여 주고, 사람이 정할 칸만 받는다.
 * 저장 → 인쇄(PDF로 저장해 기관 전자결재에 첨부) → 결재가 끝나면 [결재 완료 처리](재물이 불용으로 바뀜).
 * 상태와 저장은 useDisposalForm이 맡는다.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import useDisposalForm from '../../../hooks/useDisposalForm';
import { formatAmountInput } from '../../../hooks/useAssetForm';
import { buildDisposalSnapshot } from '../../../lib/firestore';
import {
    DISPOSAL_CONDITION_LABEL, DISPOSAL_METHOD_LABEL, unitPrice, usefulLifeRow, diffText, repairDiff,
} from '../../../lib/disposal/form';
import { ASSET_STATUS_LABEL } from '../../../lib/import/values';
import { DISPOSAL_LONG_MAX, DISPOSAL_MAX_PHOTOS, DISPOSAL_SHORT_MAX } from '../../../schemas/disposal';
import type { DisposalCondition, DisposalInput, DisposalMethod } from '../../../types/disposal';

const sub = 'text-xs text-surface-600 dark:text-surface-400';
const labelCls = 'block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1';
const won = (n: number | null) => (n == null ? '-' : `${n.toLocaleString('ko-KR')}원`);
const yearsText = (n: number | null) => (n == null ? '-' : `${n.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}년`);
const toAmount = (s: string): number | null => {
    const digits = s.replace(/[^0-9]/g, '');
    return digits === '' ? null : Number(digits);
};

export default function DisposalForm() {
    const { assetId, disposalId } = useParams<{ assetId?: string; disposalId?: string }>();
    const navigate = useNavigate();
    const [search] = useSearchParams();
    const f = useDisposalForm({ assetId, disposalId, requestId: search.get('request') });
    const v = f.values;
    const fileRef = useRef<HTMLInputElement>(null);

    // 저장이 막히면 틀린 칸으로 초점을 옮긴다
    useEffect(() => {
        if (f.error?.field) document.getElementById(`disposal-${f.error.field}`)?.focus();
    }, [f.error]);

    if (f.loading) return <div className="flex justify-center py-20" role="status" aria-label="서류를 불러오는 중"><div className="w-8 h-8 spinner" aria-hidden="true" /></div>;
    if (f.loadError || f.notFound || !f.asset) {
        return (
            <div className="max-w-lg mx-auto glass-card p-6 text-center">
                <p className="text-surface-700 dark:text-surface-300 mb-4 break-keep" role="alert">
                    {f.notFound
                        ? '이 기관에 없는 서류이거나 재물입니다. 불용 결정 목록에서 찾아보세요.'
                        : '서류를 불러오지 못했습니다. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                    {!f.notFound && <button type="button" className="btn-secondary min-h-[48px] px-4" onClick={() => void f.reload()}>다시 불러오기</button>}
                    <Link to="/admin/disposals" className="btn-primary min-h-[48px] px-5">불용 결정 목록</Link>
                </div>
            </div>
        );
    }

    const a = f.asset;
    const detailPath = `/admin/assets/${encodeURIComponent(a.id)}`;
    // 새 서류는 재물 값이 아직 운영이어야 한다 — 이미 불용·폐기면 만들지 않는다
    if (!f.existing && a.status !== 'active') {
        return (
            <div className="max-w-lg mx-auto glass-card p-6 text-center">
                <p className="text-surface-700 dark:text-surface-300 mb-4 break-keep" role="alert">
                    이 재물은 이미 '{ASSET_STATUS_LABEL[a.status]}' 상태라 불용 결정 서류를 새로 만들 수 없습니다.
                </p>
                <Link to={detailPath} className="btn-primary min-h-[48px] px-5">재물 정보로</Link>
            </div>
        );
    }

    // 결재 중에는 지금 재물 값으로(저장할 때 다시 옮겨 적는다), 결재를 마친 서류는 그때 값으로 보여 준다
    const snap = f.readOnly && f.existing ? f.existing.snapshot : buildDisposalSnapshot(a, f.accounting, f.spaceName);
    const life = usefulLifeRow(snap, v.docDate);
    const busy = f.busy !== null;
    const statusText = !f.existing ? '새 서류' : f.existing.status === 'pending' ? '결재 중' : f.existing.syncDone ? '결재 완료 · 희망이음 반영 완료' : '결재 완료 · 희망이음 반영 전';

    const textInput = (key: keyof DisposalInput, label: string, placeholder = '') => (
        <Field id={`disposal-${key}`} label={label}>
            <input id={`disposal-${key}`} type="text" className="input w-full min-h-[48px]" value={String(v[key] ?? '')} maxLength={DISPOSAL_SHORT_MAX}
                placeholder={placeholder} onChange={(e) => f.set(key, e.target.value as never)} aria-invalid={f.error?.field === key || undefined} />
        </Field>
    );
    const textArea = (key: 'reason' | 'usageHistory' | 'etc', label: string, placeholder: string, required = false) => (
        <Field id={`disposal-${key}`} label={label} required={required}>
            <textarea id={`disposal-${key}`} rows={key === 'reason' ? 3 : 2} className="input w-full" value={v[key]} maxLength={DISPOSAL_LONG_MAX}
                placeholder={placeholder} onChange={(e) => f.set(key, e.target.value)}
                aria-required={required || undefined} aria-invalid={f.error?.field === key || undefined} />
        </Field>
    );
    const amountInput = (key: 'repairLimit' | 'repairCost', label: string) => (
        <Field id={`disposal-${key}`} label={label}>
            <input id={`disposal-${key}`} type="text" inputMode="numeric" className="input w-full min-h-[48px] tabular-nums"
                value={v[key] == null ? '' : formatAmountInput(String(v[key]))} placeholder="모르면 비워 두세요"
                onChange={(e) => f.set(key, toAmount(e.target.value))} />
        </Field>
    );

    return (
        <div className="max-w-3xl mx-auto animate-fade-in space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={detailPath} className="inline-flex items-center gap-1 text-sm font-medium text-primary-700 dark:text-primary-300 min-h-[48px] pr-2">
                    <span aria-hidden="true">←</span> 재물 정보
                </Link>
                <Link to="/admin/disposals" className="text-sm font-medium text-primary-700 dark:text-primary-300 min-h-[48px] inline-flex items-center px-2">불용 결정 목록</Link>
            </div>
            <div>
                <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100">불용 결정 서류</h1>
                <p className="text-sm text-surface-700 dark:text-surface-300 mt-1">
                    <span className="font-medium">{a.name ?? '(품명 없음)'}</span> <span className="font-mono">{a.code}</span> · {statusText}
                </p>
            </div>

            {f.readOnly ? (
                <p className={`text-sm rounded-xl p-3 ${f.existing?.syncDone
                    ? 'text-accent-800 dark:text-accent-300 bg-accent-50 dark:bg-accent-900/20'
                    : 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20'}`}>
                    {f.existing?.syncDone
                        ? '결재 완료 처리와 희망이음 반영을 모두 마친 서류입니다. 다시 인쇄할 수 있습니다.'
                        : '결재 완료 처리한 서류입니다. 희망이음에서도 이 재물을 불용으로 바꾼 뒤 [희망이음 반영 완료]를 눌러 주세요. 바꾸기 전에 대장을 다시 가져오면 재물 상태가 운영으로 되돌아갑니다.'}
                </p>
            ) : (
                <ol className="text-sm text-surface-700 dark:text-surface-300 list-decimal pl-5 space-y-0.5">
                    <li>사람이 정할 칸을 채우고 사진을 올린 뒤 [저장]합니다.</li>
                    <li>[서류 인쇄]로 불용결정신청서·물품사진·세부현황 3쪽을 PDF로 저장해 기관 전자결재에 올립니다.</li>
                    <li>결재가 끝나면 [결재 완료 처리]를 누릅니다. 재물 상태가 불용으로 바뀝니다.</li>
                </ol>
            )}
            {f.request && (
                <p className="text-sm rounded-xl p-3 text-primary-800 dark:text-primary-200 bg-primary-50 dark:bg-primary-900/20 break-keep" role="status">
                    {f.existing
                        ? '직원 불용 신청을 이 결재 중 서류에 붙입니다. 신청 내용(사유·사진)은 아래 칸에 직접 옮겨 적고 [저장]하세요.'
                        : '직원 불용 신청의 물품 상태·사유·사진으로 칸을 채웠습니다. 고칠 곳을 고친 뒤 [저장]하면 신청한 직원에게 진행 중이라고 알립니다.'}
                    {f.existing && <span className="block mt-1">신청 사유: {f.request.reason}</span>}
                </p>
            )}

            <section className="glass-card p-5" aria-labelledby="disposal-auto">
                <h2 id="disposal-auto" className="font-semibold text-surface-900 dark:text-surface-100 mb-1">재물에서 채우는 칸</h2>
                <p className={`${sub} mb-3`}>
                    {f.readOnly ? '저장할 때의 재물 값입니다.' : '재물 정보로 자동으로 채웁니다. 틀리면 재물 정보에서 고친 뒤 이 서류를 다시 저장하세요.'}
                </p>
                <dl className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto_1fr] gap-x-4 gap-y-2 text-sm">
                    {([
                        ['물품분류번호', snap.code],
                        ['품명', snap.name ?? '-'],
                        ['규격', snap.spec ?? '-'],
                        ['수량', snap.quantity == null ? '-' : String(snap.quantity)],
                        ['장부상가액(단가)', won(unitPrice(snap))],
                        ['취득년월일', snap.acquiredAt ?? '-'],
                        ['내용연수', yearsText(life.usefulLife)],
                        ['사용연수', `${yearsText(life.used)}${life.diff == null ? '' : ` (${diffText(life.diff, '년')})`}`],
                        ['공간', snap.spaceName ?? '미지정'],
                    ] as const).map(([k, val]) => (
                        <div key={k} className="contents">
                            <dt className="text-surface-600 dark:text-surface-400">{k}</dt>
                            <dd className="text-surface-900 dark:text-surface-100 break-words tabular-nums">{val}</dd>
                        </div>
                    ))}
                </dl>
                {snap.amount == null && <p className={`${sub} mt-2`}>자산금액이 없어 장부상가액 칸은 비워 둡니다.</p>}
            </section>

            <form className="glass-card p-5" noValidate onSubmit={(e) => { e.preventDefault(); void f.save(); }}>
                <fieldset disabled={f.readOnly || busy} className="space-y-4">
                    <legend className="font-semibold text-surface-900 dark:text-surface-100 mb-1">사람이 정하는 칸</legend>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field id="disposal-docDate" label="작성일" required>
                            <input id="disposal-docDate" type="date" className="input w-full min-h-[48px]" value={v.docDate}
                                aria-required="true" aria-invalid={f.error?.field === 'docDate' || undefined} onChange={(e) => f.set('docDate', e.target.value)} />
                        </Field>
                        {textInput('unit', '단위', '예: 개, 대, 세트')}
                        <Field id="disposal-condition" label="물품의 상태">
                            <select id="disposal-condition" className="input w-full min-h-[48px]" value={v.condition}
                                onChange={(e) => f.set('condition', e.target.value as DisposalCondition)}>
                                {(Object.keys(DISPOSAL_CONDITION_LABEL) as DisposalCondition[]).map((c) => <option key={c} value={c}>{DISPOSAL_CONDITION_LABEL[c]}</option>)}
                            </select>
                        </Field>
                        {v.condition === 'other' ? textInput('conditionNote', '상태(직접 적기)', '예: 부품 단종') : <div className="hidden sm:block" />}
                        <Field id="disposal-disposalMethod" label="처분 방법">
                            <select id="disposal-disposalMethod" className="input w-full min-h-[48px]" value={v.disposalMethod}
                                onChange={(e) => f.set('disposalMethod', e.target.value as DisposalMethod)}>
                                {(Object.keys(DISPOSAL_METHOD_LABEL) as DisposalMethod[]).map((m) => <option key={m} value={m}>{DISPOSAL_METHOD_LABEL[m]}</option>)}
                            </select>
                        </Field>
                        {v.disposalMethod === 'other' ? textInput('disposalMethodNote', '처분 방법(직접 적기)', '예: 재활용 업체 인계') : <div className="hidden sm:block" />}
                    </div>
                    {textArea('reason', '불용결정을 하고자 하는 사유', '예: 취득 후 약 9년 오래 사용으로 원목이 자연 마모, 손상됨', true)}
                    {textArea('usageHistory', '사용경위', '선택 — 어디에서 어떻게 써 왔는지')}
                    {textInput('otherUse', '다른 목적으로의 사용가능 여부', '예: 없음')}
                    <div>
                        <p className={labelCls}>수선이 비경제적인 경우 <span className="text-xs font-normal text-surface-600 dark:text-surface-400">(선택)</span></p>
                        <div className="grid gap-4 sm:grid-cols-2">
                            {amountInput('repairLimit', '수리 한계비(원)')}
                            {amountInput('repairCost', '수선비·견적금액(원)')}
                        </div>
                        {repairDiff(v) != null && <p className={`${sub} mt-1`}>과부족: {diffText(repairDiff(v), '원')}</p>}
                    </div>
                    {textArea('etc', '기타', '예: 보관장소: 3층 특수체육활동실')}
                </fieldset>
            </form>

            <section className="glass-card p-5" aria-labelledby="disposal-photos">
                <h2 id="disposal-photos" className="font-semibold text-surface-900 dark:text-surface-100 mb-1">불용대상 물품사진</h2>
                <p className={`${sub} mb-3`}>
                    지금 모습을 {DISPOSAL_MAX_PHOTOS}장까지 올립니다. 첫 사진은 세부현황에서 대표 사진과 나란히 찍힙니다. 사람이나 개인정보(명단·화면)가 찍히지 않게 물건만 찍어 주세요.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {v.photos.map((p, i) => (
                        <figure key={p.path} className="space-y-1">
                            <img src={p.thumbUrl || p.url} alt={`물품사진 ${i + 1}`} className="w-full aspect-square object-cover rounded-xl border border-surface-200 dark:border-surface-700" />
                            {!f.readOnly && (
                                <div className="flex gap-1">
                                    <button type="button" className="btn-secondary btn-sm min-h-[48px] min-w-[48px] px-2" disabled={busy || i === 0}
                                        aria-label={`${i + 1}번 사진을 앞으로`} onClick={() => f.movePhoto(p.path, -1)}>←</button>
                                    <button type="button" className="btn-secondary btn-sm min-h-[48px] min-w-[48px] px-2" disabled={busy || i === v.photos.length - 1}
                                        aria-label={`${i + 1}번 사진을 뒤로`} onClick={() => f.movePhoto(p.path, 1)}>→</button>
                                    <button type="button" className="btn-secondary btn-sm min-h-[48px] flex-1 px-2" disabled={busy}
                                        onClick={() => f.removePhoto(p.path)}>빼기</button>
                                </div>
                            )}
                        </figure>
                    ))}
                    {!f.readOnly && v.photos.length < DISPOSAL_MAX_PHOTOS && (
                        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
                            className="aspect-square rounded-xl border-2 border-dashed border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:border-primary-400 hover:text-primary-600 dark:hover:text-primary-300 flex flex-col items-center justify-center gap-1">
                            <span className="text-2xl" aria-hidden="true">📷</span>
                            <span className="font-medium text-sm">{f.busy === 'upload' ? '올리는 중…' : '사진 더하기'}</span>
                        </button>
                    )}
                </div>
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" aria-label="물품사진 고르기"
                    onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) void f.addPhotos(files); }} />
                <div className="mt-4">
                    <p className={labelCls}>등록된 대표 사진 <span className="text-xs font-normal text-surface-600 dark:text-surface-400">(세부현황의 비교용)</span></p>
                    {snap.assetPhotoUrl
                        ? <img src={snap.assetPhotoUrl} alt="재물 대표 사진" className="w-32 h-32 object-cover rounded-xl border border-surface-200 dark:border-surface-700" />
                        : <p className={sub}>등록된 대표 사진이 없습니다. 세부현황에는 '등록된 사진 없음'으로 찍힙니다.</p>}
                </div>
            </section>

            {f.error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{f.error.message}</p>}
            {f.dirty && !f.readOnly && <p className={sub} role="status">저장하지 않은 내용이 있습니다.</p>}

            <div className="flex flex-col sm:flex-row flex-wrap gap-2 justify-end">
                {!f.readOnly && f.existing && (
                    <button type="button" className="btn-danger min-h-[48px] px-4 sm:mr-auto" disabled={busy}
                        onClick={async () => { if (await f.remove()) navigate(detailPath); }}>지우기</button>
                )}
                {!f.readOnly && (
                    <button type="button" className="btn-primary min-h-[48px] px-5" disabled={busy} onClick={() => void f.save()}>
                        {f.busy === 'save' ? '저장하는 중…' : '저장'}
                    </button>
                )}
                <button type="button" className="btn-secondary min-h-[48px] px-4" disabled={busy || !f.existing} onClick={f.print}>서류 인쇄(PDF)</button>
                {!f.readOnly && (
                    <button type="button" className="btn-secondary min-h-[48px] px-4" disabled={busy || !f.existing} onClick={async () => {
                            const doneId = f.existing?.id;
                            // 재물에서 연 화면이면 완료 뒤 서류 화면으로 옮겨 희망이음 안내·체크를 보여 준다
                            if (await f.complete() && !disposalId && doneId) navigate(`/admin/disposals/${doneId}`, { replace: true });
                        }}>
                        {f.busy === 'complete' ? '처리하는 중…' : '결재 완료 처리'}
                    </button>
                )}
                {f.readOnly && (
                    <button type="button" className={`${f.existing?.syncDone ? 'btn-secondary' : 'btn-primary'} min-h-[48px] px-4`} disabled={busy}
                        aria-pressed={f.existing?.syncDone ?? false} onClick={() => void f.toggleSynced()}>
                        {f.existing?.syncDone ? '희망이음 반영 취소' : '희망이음 반영 완료'}
                    </button>
                )}
            </div>
            {!f.existing && <p className={`${sub} text-right`}>[저장]한 뒤 인쇄와 결재 완료 처리를 할 수 있어요.</p>}
        </div>
    );
}

function Field({ id, label, required, children }: { id: string; label: string; required?: boolean; children: ReactNode }) {
    return (
        <div>
            <label htmlFor={id} className={labelCls}>
                {label}{required && <span className="text-red-700 dark:text-red-300" aria-hidden="true"> *</span>}
            </label>
            {children}
        </div>
    );
}
