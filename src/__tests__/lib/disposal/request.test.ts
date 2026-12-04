/**
 * lib/disposal/request — 불용 신청 화면의 검사 (2026-12-04, 불용 결정 2단계)
 * 글자 수 상한은 firestore.rules와 같은 값이어야 한다.
 */
import { describe, it, expect } from 'vitest';
import { REQUEST_STATUS_LABEL, defaultRequestInput, validateRequestInput, validateRejectReason } from '../../../lib/disposal/request';

describe('validateRequestInput', () => {
    const ok = { ...defaultRequestInput(), reason: '다리가 부러짐' };

    it('기본값은 고장, 사진 없음', () => {
        expect(defaultRequestInput()).toEqual({ condition: 'broken', conditionNote: '', reason: '', photos: [] });
    });
    it('사유가 있으면 통과', () => {
        expect(validateRequestInput(ok)).toBeNull();
    });
    it('사유가 비거나 500자를 넘으면 사유 칸을 가리킨다', () => {
        expect(validateRequestInput({ ...ok, reason: '   ' })).toMatchObject({ field: 'reason' });
        expect(validateRequestInput({ ...ok, reason: 'a'.repeat(501) })).toMatchObject({ field: 'reason' });
        expect(validateRequestInput({ ...ok, reason: 'a'.repeat(500) })).toBeNull();
    });
    it('기타 메모는 100자까지', () => {
        expect(validateRequestInput({ ...ok, conditionNote: 'a'.repeat(101) })).toMatchObject({ field: 'conditionNote' });
    });
});

describe('validateRejectReason', () => {
    it('비면 안내, 200자를 넘으면 안내, 그 밖에는 통과', () => {
        expect(validateRejectReason(' ')).toContain('반려 사유');
        expect(validateRejectReason('a'.repeat(201))).toContain('200자');
        expect(validateRejectReason(` ${'a'.repeat(200)} `)).toBeNull();
    });
});

it('상태 이름표는 네 가지 모두 있다', () => {
    expect(Object.keys(REQUEST_STATUS_LABEL).sort()).toEqual(['accepted', 'done', 'rejected', 'requested']);
});
