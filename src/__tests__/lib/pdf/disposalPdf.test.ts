/**
 * 불용 결정 서류 PDF (2026-12-04)
 *
 * 고정하는 계약:
 *   - 3쪽(신청서·물품사진·세부현황)을 쪽 나눔으로 잇는다
 *   - 신청서 칸은 서류에 저장한 스냅샷으로 채운다(단가 = 취득금액 ÷ 수량)
 *   - 서명란은 결재선 칸 이름이고, 결재선을 숨긴 기관(빈 목록)은 서명란이 없다
 *   - 사진이 없으면 빈 자리 문구, 대표 사진이 없으면 '등록된 사진 없음'
 *   - 사람이 적은 글은 이스케이프한다
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../../lib/pdf/surveyReportPdf', () => ({ printWhenImagesReady: vi.fn() }));

import { buildDisposalHtml, printDisposal } from '../../../lib/pdf/disposalPdf';
import { printWhenImagesReady } from '../../../lib/pdf/surveyReportPdf';
import type { Disposal } from '../../../types/disposal';

const base: Disposal = {
    id: 'd1', organizationId: 'org1', assetId: 'org1__A-1', status: 'pending',
    snapshot: {
        code: 'A-1', name: '발란스바', spec: '원목', category: '치료장비', quantity: 1, acquiredQuantity: 1,
        acquiredAt: '2017-11-01', usefulLife: 5, amount: 248200, spaceName: '3층 특수체육활동실', assetPhotoUrl: 'https://x/asset.jpg',
    },
    approvalLine: [{ title: '작성자' }, { title: '물품관리원' }, { title: '물품관리관' }, { title: '확인자' }],
    docDate: '2026-11-09', unit: '개', condition: 'broken', conditionNote: '', usageHistory: '', reason: '오래 사용으로 마모',
    otherUse: '없음', disposalMethod: 'discard', disposalMethodNote: '', etc: '보관장소: 3층 특수체육활동실',
    repairLimit: null, repairCost: null,
    photos: [{ url: 'https://x/p1.jpg', thumbUrl: 'https://x/t1.jpg', path: 'p1', thumbPath: 't1' }],
    createdByUid: 'admin-1', doneByUid: null, doneAt: null, syncDone: false, syncDoneByUid: null, syncDoneAt: null,
};

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('buildDisposalHtml', () => {
    it('3쪽을 잇고 신청서 칸을 스냅샷으로 채운다', () => {
        const doc = parse(buildDisposalHtml(base, '아르딤복지관'));
        expect(doc.querySelectorAll('section.page')).toHaveLength(3);
        const text = doc.body.textContent ?? '';
        expect(text).toContain('불용결정신청서');
        expect(text).toContain('불용대상 물품사진');
        expect(text).toContain('불용결정 세부현황');
        expect(text).toContain('248,200');
        expect(text).toContain('9년');
        expect(text).toContain('4년 초과');
        expect(text).toContain('고장');
        expect(text).toContain('폐기');
        expect(text).toContain('2026년 11월 9일');
        expect(text).toContain('아르딤복지관');
    });

    it('서명란은 결재선 칸 이름, 결재선이 비면 서명란이 없다', () => {
        const signs = parse(buildDisposalHtml(base, '기관')).querySelectorAll('.signs .k');
        expect(Array.from(signs).map((s) => s.textContent)).toEqual(['작성자', '물품관리원', '물품관리관', '확인자']);
        expect(parse(buildDisposalHtml({ ...base, approvalLine: [] }, '기관')).querySelector('.signs')).toBeNull();
    });

    it('사진이 없으면 빈 자리 문구, 대표 사진이 없으면 없다고 적는다', () => {
        const doc = parse(buildDisposalHtml({ ...base, photos: [], snapshot: { ...base.snapshot, assetPhotoUrl: null } }, '기관'));
        const text = doc.body.textContent ?? '';
        expect(text).toContain('올린 사진이 없습니다.');
        expect(text).toContain('등록된 사진 없음');
        expect(text).toContain('올린 사진 없음');
        expect(doc.querySelectorAll('img')).toHaveLength(0);
    });

    it('금액이 없으면 단가 칸을 비운다', () => {
        const html = buildDisposalHtml({ ...base, snapshot: { ...base.snapshot, amount: null } }, '기관');
        expect(html).not.toContain('248,200');
    });

    it('재물 값이 비어 있으면 빈칸이나 -로 채우고, 수리비를 적으면 과부족을 계산한다', () => {
        const empty = {
            ...base.snapshot, name: null, spec: null, category: null, spaceName: null, acquiredAt: null,
            quantity: null, acquiredQuantity: null, usefulLife: null,
        };
        const doc = parse(buildDisposalHtml({ ...base, snapshot: empty, repairLimit: 100000, repairCost: 220000 }, '기관'));
        const text = doc.body.textContent ?? '';
        expect(doc.title).toContain('A-1');
        expect(text).toContain('120,000원 초과');
        expect(text).toContain('220,000');
        expect(text).not.toContain('4년 초과');
    });

    it('작성일 형식이 틀리면 적힌 그대로 둔다', () => {
        expect(parse(buildDisposalHtml({ ...base, docDate: '언젠가' }, '기관')).body.textContent).toContain('언젠가');
    });

    it('사람이 적은 글은 이스케이프한다', () => {
        const html = buildDisposalHtml({ ...base, reason: '<script>alert(1)</script>' }, '기관');
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;script&gt;');
    });
});

describe('printDisposal', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('새 창에 서류를 쓰고 사진이 다 뜨면 인쇄한다', () => {
        const write = vi.fn();
        const close = vi.fn();
        const fake = { document: { write, close } } as unknown as Window;
        vi.spyOn(window, 'open').mockReturnValue(fake);
        expect(printDisposal(base, '기관')).toBe(true);
        expect(write).toHaveBeenCalledWith(expect.stringContaining('불용결정신청서'));
        expect(close).toHaveBeenCalled();
        expect(printWhenImagesReady).toHaveBeenCalledWith(fake);
    });

    it('팝업이 막혀도 알림 함수가 없으면 false만 돌려준다', () => {
        vi.spyOn(window, 'open').mockReturnValue(null);
        expect(printDisposal(base, '기관')).toBe(false);
    });

    it('팝업이 막히면 알리고 false', () => {
        vi.spyOn(window, 'open').mockReturnValue(null);
        const onError = vi.fn();
        expect(printDisposal(base, '기관', onError)).toBe(false);
        expect(onError).toHaveBeenCalledWith(expect.stringContaining('팝업'));
    });
});
