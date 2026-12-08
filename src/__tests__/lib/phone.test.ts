// 기관 신청 휴대폰 판정 — 알림톡(접수·승인·반려)을 받을 번호라 유선·대표번호를 막는다.
// shared/phone.ts는 프론트와 Functions가 함께 쓰므로 여기서 판정 표를 고정한다.
import { describe, it, expect } from 'vitest';
import { isMobilePhone, phoneDigits } from '../../../shared/phone';

describe('isMobilePhone', () => {
    it.each([
        '010-1234-5678',
        '01012345678',
        '010 1234 5678',
        '011-123-4567',
        '016-1234-5678',
        '019-123-4567',
    ])('휴대폰 번호(%s)는 받는다', (v) => {
        expect(isMobilePhone(v)).toBe(true);
    });

    it.each([
        ['02-123-4567', '서울 유선'],
        ['031-123-4567', '경기 유선'],
        ['061-123-4567', '전남 유선'],
        ['1588-1234', '대표번호'],
        ['070-1234-5678', '인터넷 전화'],
        ['010-123-4567', '010은 11자리만'],
        ['010-1234-567', '자릿수 부족'],
        ['012-1234-5678', '없는 01X'],
        ['', '빈 값'],
    ])('%s(%s)는 막는다', (v) => {
        expect(isMobilePhone(v)).toBe(false);
    });
});

describe('phoneDigits', () => {
    it('하이픈·공백을 빼고 숫자만 남긴다', () => {
        expect(phoneDigits(' 010-1234 5678 ')).toBe('01012345678');
    });
});
