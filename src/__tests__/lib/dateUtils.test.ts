import { describe, it, expect } from 'vitest';
import { 
    toLocalDateStr, 
    formatTimestampFull, 
    formatDateKr 
} from '../../lib/dateUtils';

describe('dateUtils', () => {
    describe('toLocalDateStr', () => {
        it('Date 객체를 YYYY-MM-DD 형식으로 변환한다', () => {
            const date = new Date(2026, 1, 24); // 2026-02-24
            expect(toLocalDateStr(date)).toBe('2026-02-24');
        });

        it('월/일이 한 자리여도 0-패딩한다', () => {
            const date = new Date(2026, 0, 5); // 2026-01-05
            expect(toLocalDateStr(date)).toBe('2026-01-05');
        });

        it('인자 없이 호출하면 오늘 날짜를 반환한다', () => {
            const result = toLocalDateStr();
            expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        });
    });

    describe('formatTimestampFull', () => {
        it('TimestampLike 객체를 YYYY.MM.DD HH:MM 형식으로 변환한다', () => {
            const mockTimestamp = { toDate: () => new Date(2026, 4, 5, 9, 5) }; // 2026년 5월 5일 09:05
            const result = formatTimestampFull(mockTimestamp);
            expect(result).toBe('2026.05.05 09:05');
        });

        it('Date 객체가 인입되었을 때 정상 작동한다', () => {
            const date = new Date(2026, 4, 5, 23, 59);
            const result = formatTimestampFull(date);
            expect(result).toBe('2026.05.05 23:59');
        });

        it('문자열 또는 숫자 타임스탬프 인입 시 정상 작동한다', () => {
            const dateStr = '2026-05-05T09:05:00';
            const result = formatTimestampFull(dateStr);
            expect(result).toBe('2026.05.05 09:05');
        });

        it('빈 값이 전달되면 null을 반환한다', () => {
            expect(formatTimestampFull(null)).toBeNull();
            expect(formatTimestampFull(undefined)).toBeNull();
        });

        it('유효하지 않은 날짜인 경우 null을 반환한다', () => {
            expect(formatTimestampFull('invalid-date')).toBeNull();
        });
    });

    describe('formatDateKr', () => {
        it('YYYY-MM-DD 형식 문자열을 M월 D일 (요일) 형식으로 변환한다', () => {
            const result = formatDateKr('2026-05-05'); // 2026년 5월 5일은 화요일
            expect(result).toContain('5월 5일');
            expect(result).toContain('화');
        });
    });
});
