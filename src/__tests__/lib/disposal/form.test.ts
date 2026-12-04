/**
 * 불용 결정 서류 칸 계산 (2026-12-04)
 *
 * 고정하는 계약:
 *   - 장부상가액(단가) = 취득금액 ÷ 취득 수량(없으면 현재 수량), 원 단위 반올림. 금액이 없으면 빈칸(사용자 결정)
 *   - 사용연수는 작성일 기준 만 햇수, 과부족은 사용연수 − 내용연수
 *   - '기타'를 고르면 적은 말이 칸에 들어간다
 */
import { describe, it, expect } from 'vitest';
import {
    unitPrice, usefulLifeRow, diffText, repairDiff, conditionText, methodText, defaultDisposalInput,
} from '../../../lib/disposal/form';

describe('unitPrice', () => {
    it('취득금액을 취득 수량으로 나눈다', () => {
        expect(unitPrice({ amount: 300000, acquiredQuantity: 3, quantity: 2 })).toBe(100000);
    });
    it('취득 수량이 없으면 현재 수량, 그것도 없으면 금액 그대로', () => {
        expect(unitPrice({ amount: 300000, acquiredQuantity: null, quantity: 2 })).toBe(150000);
        expect(unitPrice({ amount: 248200, acquiredQuantity: null, quantity: null })).toBe(248200);
    });
    it('원 단위로 반올림하고, 수량이 0이면 나누지 않는다', () => {
        expect(unitPrice({ amount: 100000, acquiredQuantity: 3, quantity: null })).toBe(33333);
        expect(unitPrice({ amount: 5000, acquiredQuantity: 0, quantity: null })).toBe(5000);
    });
    it('금액이 없으면 null(빈칸)', () => {
        expect(unitPrice({ amount: null, acquiredQuantity: 1, quantity: 1 })).toBeNull();
    });
});

describe('usefulLifeRow', () => {
    it('작성일 기준으로 사용연수와 과부족을 구한다', () => {
        expect(usefulLifeRow({ acquiredAt: '2017-11-01', usefulLife: 5 }, '2026-11-09')).toEqual({ usefulLife: 5, used: 9, diff: 4 });
    });
    it('내용연수나 취득일이 없으면 과부족을 비운다', () => {
        expect(usefulLifeRow({ acquiredAt: '2017-11-01', usefulLife: null }, '2026-11-09')).toEqual({ usefulLife: null, used: 9, diff: null });
        expect(usefulLifeRow({ acquiredAt: null, usefulLife: 5 }, '2026-11-09')).toEqual({ usefulLife: 5, used: null, diff: null });
    });
});

describe('diffText · repairDiff', () => {
    it('양수는 초과, 음수는 부족, 없으면 -', () => {
        expect(diffText(4, '년')).toBe('4년 초과');
        expect(diffText(-2, '년')).toBe('2년 부족');
        expect(diffText(0, '년')).toBe('0년');
        expect(diffText(null, '년')).toBe('-');
        expect(diffText(120000, '원')).toBe('120,000원 초과');
    });
    it('수선비 − 수리 한계비, 하나라도 없으면 null', () => {
        expect(repairDiff({ repairLimit: 100000, repairCost: 220000 })).toBe(120000);
        expect(repairDiff({ repairLimit: null, repairCost: 220000 })).toBeNull();
    });
});

describe('conditionText · methodText', () => {
    it('고른 이름을 쓰고, 기타면 적은 말을 쓴다', () => {
        expect(conditionText({ condition: 'broken', conditionNote: '무시' })).toBe('고장');
        expect(conditionText({ condition: 'other', conditionNote: ' 부품 단종 ' })).toBe('부품 단종');
        expect(conditionText({ condition: 'other', conditionNote: '' })).toBe('기타');
        expect(methodText({ disposalMethod: 'donate', disposalMethodNote: '' })).toBe('기증');
        expect(methodText({ disposalMethod: 'other', disposalMethodNote: '재활용 업체 인계' })).toBe('재활용 업체 인계');
    });
});

describe('defaultDisposalInput', () => {
    it('보관장소를 공간 이름으로 채우고 처분 방법은 폐기, 다른 목적 사용은 없음', () => {
        const v = defaultDisposalInput('3층 특수체육활동실', '2026-12-04');
        expect(v).toMatchObject({ docDate: '2026-12-04', unit: '개', disposalMethod: 'discard', otherUse: '없음', etc: '보관장소: 3층 특수체육활동실', photos: [] });
        expect(defaultDisposalInput(null, '2026-12-04').etc).toBe('');
    });
});
