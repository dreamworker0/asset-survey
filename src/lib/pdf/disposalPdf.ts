/**
 * 불용 결정 서류 PDF (2026-12-04) — A4 세로 3쪽, 브라우저 인쇄
 *
 * ① 불용결정신청서 ② 불용대상 물품사진 ③ 불용결정 세부현황. 담당자가 PDF로 저장해 기관 전자결재에 첨부한다.
 * 칸 구성은 사회복지시설에서 흔히 쓰는 불용결정신청서 양식(화성시아르딤복지관 별지 3호)을 공통 기본으로 따르고,
 * 서명란 칸 이름은 기관 결재선 설정을 쓴다(사람 이름은 찍지 않는다 — 사용자 결정 2026-12-04).
 * 값은 서류에 저장한 스냅샷만 쓴다 — 완료된 서류를 나중에 다시 인쇄해도 그때 값이 나온다.
 * 사람 이름이 없는 서류라 반출 기록(recordExport) 대상이 아니다(개인정보 반출이 아님).
 * 새 창 방식·그림 기다리기는 조사 보고서(surveyReportPdf)와 같다.
 */
import { escapeHtml } from './pdfStyles';
import { printWhenImagesReady } from './surveyReportPdf';
import type { Disposal } from '../../types/disposal';
import { conditionText, methodText, unitPrice, usefulLifeRow, diffText, repairDiff } from '../disposal/form';
import { usefulLifeEnd } from '../usefulLife';

const styles = `
    @page { size: A4 portrait; margin: 16mm 14mm; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Malgun Gothic', '맑은 고딕', 'Noto Sans KR', sans-serif; font-size: 11px; color: #111; background: #fff; }
    .page { page-break-after: always; break-after: page; }
    .page:last-child { page-break-after: auto; break-after: auto; }
    .title { font-size: 20px; font-weight: 800; letter-spacing: 6px; text-align: center; margin: 4px 0 16px; }
    .sub { font-size: 16px; font-weight: 800; letter-spacing: 4px; text-align: center; margin: 4px 0 14px; }
    table.f { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 10px; }
    table.f th, table.f td { border: 1px solid #333; padding: 5px 6px; vertical-align: middle; word-break: break-all; }
    table.f th { background: #f0f0f0; font-weight: 600; text-align: center; font-size: 10.5px; }
    table.f td { text-align: center; }
    table.f td.l { text-align: left; white-space: pre-wrap; }
    table.f td.num { text-align: right; }
    .date { text-align: center; font-size: 13px; margin: 28px 0 22px; letter-spacing: 1px; }
    .signs { width: 48%; margin: 0 auto; font-size: 12px; }
    .signs div { display: flex; padding: 5px 0; }
    .signs span.k { width: 45%; text-align: justify; text-align-last: justify; padding-right: 8px; }
    .photo-cell { height: 58mm; }
    .photo-cell img { max-width: 100%; max-height: 54mm; object-fit: contain; }
    .compare { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 6px; }
    .compare figure { border: 1px solid #333; padding: 6px; text-align: center; }
    .compare figcaption { font-weight: 600; margin-bottom: 6px; }
    .compare img { max-width: 100%; height: 62mm; object-fit: contain; }
    .compare .none { height: 62mm; display: flex; align-items: center; justify-content: center; color: #666; }
    .org { text-align: right; font-size: 10px; color: #444; margin-bottom: 6px; }
    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
    @media screen { body { padding: 24px; background: #eee; } .page { background: #fff; max-width: 820px; margin: 0 auto 24px; padding: 28px; box-shadow: 0 2px 8px rgba(0,0,0,.15); } }
`;

const e = (v: unknown) => escapeHtml(v ?? '');
const won = (n: number | null) => (n == null ? '' : n.toLocaleString('ko-KR'));
const years = (n: number | null) => (n == null ? '-' : `${n.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}년`);
/** 'YYYY-MM-DD' → 'YYYY년 M월 D일' */
const longDate = (s: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : e(s);
};

/** 서류 HTML — 단위 테스트에서 내용을 확인한다 */
export function buildDisposalHtml(d: Disposal, orgName: string): string {
    const s = d.snapshot;
    const life = usefulLifeRow(s, d.docDate);
    const repairGap = repairDiff(d);
    const textRow = (label: string, value: string) =>
        `<tr><th colspan="2">${label}</th><td class="l" colspan="5">${e(value)}</td></tr>`;

    const page1 = `
    <section class="page">
        <h1 class="title">불용결정신청서</h1>
        <table class="f">
            <colgroup><col style="width:15%"><col style="width:17%"><col style="width:18%"><col style="width:8%"><col style="width:8%"><col style="width:17%"><col style="width:17%"></colgroup>
            <tr><th>물품<br/>분류번호</th><th>품명</th><th>규격<br/>(기계제작번호)</th><th>단위</th><th>수량</th><th>장부상가액<br/>(단가)</th><th>취득년월일</th></tr>
            <tr><td>${e(s.code)}</td><td>${e(s.name)}</td><td>${e(s.spec)}</td><td>${e(d.unit)}</td>
                <td>${s.quantity == null ? '' : e(s.quantity)}</td><td class="num">${won(unitPrice(s))}</td><td>${e(s.acquiredAt)}</td></tr>
        </table>
        <table class="f">
            <colgroup><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:14%"><col style="width:16%"><col style="width:13%"><col style="width:18%"></colgroup>
            <tr><th colspan="3">내용연수 초과 여부</th><th colspan="3">수선이 비경제적인 경우</th><th rowspan="2">물품의 상태</th></tr>
            <tr><th>내용연수</th><th>사용연수</th><th>과부족</th><th>수리<br/>한계비</th><th>수선비<br/>(견적금액)</th><th>과부족</th></tr>
            <tr><td>${years(life.usefulLife)}</td><td>${years(life.used)}</td><td>${e(diffText(life.diff, '년'))}</td>
                <td class="num">${d.repairLimit == null ? '-' : won(d.repairLimit)}</td>
                <td class="num">${d.repairCost == null ? '-' : won(d.repairCost)}</td>
                <td>${e(diffText(repairGap, '원'))}</td><td>${e(conditionText(d))}</td></tr>
            ${textRow('사용경위', d.usageHistory)}
            ${textRow('불용결정을 하고자<br/>하는 사유', d.reason)}
            ${textRow('다른 목적으로의<br/>사용가능 여부', d.otherUse)}
            ${textRow('처분 방법', methodText(d))}
            ${textRow('기 타', d.etc)}
        </table>
        <p class="date">${longDate(d.docDate)}</p>
        ${d.approvalLine.length === 0 ? '' : `<div class="signs">${d.approvalLine.map((a) =>
            `<div><span class="k">${e(a.title)}</span><span>:</span></div>`).join('')}</div>`}
    </section>`;

    const page2 = `
    <section class="page">
        <table class="f">
            <colgroup><col style="width:10%"><col style="width:90%"></colgroup>
            <tr><th>순서</th><th>불용대상 물품사진</th></tr>
            ${d.photos.length === 0
                ? '<tr><td>-</td><td class="photo-cell">올린 사진이 없습니다.</td></tr>'
                : d.photos.map((p, i) => `<tr><td>${i + 1}</td><td class="photo-cell"><img src="${e(p.url)}" alt="" /></td></tr>`).join('')}
        </table>
    </section>`;

    const end = usefulLifeEnd(s.acquiredAt, s.usefulLife);
    const pair = (k1: string, v1: string, k2: string, v2: string) =>
        `<tr><th>${k1}</th><td class="l">${e(v1)}</td><th>${k2}</th><td class="l">${e(v2)}</td></tr>`;
    const page3 = `
    <section class="page">
        <h2 class="sub">불용결정 세부현황</h2>
        <p class="org">${e(orgName)}</p>
        <table class="f">
            <colgroup><col style="width:16%"><col style="width:34%"><col style="width:16%"><col style="width:34%"></colgroup>
            ${pair('자산코드', s.code, '품명', s.name ?? '')}
            ${pair('분류', s.category ?? '', '규격', s.spec ?? '')}
            ${pair('공간(위치)', s.spaceName ?? '', '취득일자', s.acquiredAt ?? '')}
            ${pair('수량', s.quantity == null ? '' : String(s.quantity), '취득금액', s.amount == null ? '' : `${won(s.amount)}원`)}
            ${pair('내용연수', years(life.usefulLife), '내용연수 끝', end ?? '-')}
            ${pair('사용연수', years(life.used), '물품의 상태', conditionText(d))}
        </table>
        <div class="compare">
            <figure><figcaption>등록된 대표 사진</figcaption>${s.assetPhotoUrl
                ? `<img src="${e(s.assetPhotoUrl)}" alt="" />` : '<div class="none">등록된 사진 없음</div>'}</figure>
            <figure><figcaption>현재 사진</figcaption>${d.photos[0]
                ? `<img src="${e(d.photos[0].url)}" alt="" />` : '<div class="none">올린 사진 없음</div>'}</figure>
        </div>
    </section>`;

    return `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="UTF-8"><title>불용결정신청서 - ${e(s.name ?? s.code)}</title><style>${styles}</style></head>
<body>${page1}${page2}${page3}</body>
</html>`;
}

/** 새 창에 서류를 열고 인쇄 창을 띄운다(PDF로 저장 가능) */
export function printDisposal(d: Disposal, orgName: string, onError?: (msg: string) => void): boolean {
    const w = window.open('', '_blank', 'width=900,height=900');
    if (!w) {
        onError?.('팝업이 차단되었습니다. 팝업 허용 후 다시 시도해 주세요.');
        return false;
    }
    w.document.write(buildDisposalHtml(d, orgName));
    w.document.close();
    printWhenImagesReady(w);
    return true;
}
