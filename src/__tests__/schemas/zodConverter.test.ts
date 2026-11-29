/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { createZodConverter } from '../../schemas/index';
import { captureError } from '../../lib/monitoring';

// Sentry captureError 함수 Mocking
vi.mock('../../lib/monitoring', () => ({
    captureError: vi.fn(),
}));

describe('createZodConverter', () => {
    // 테스트용 임시 스키마
    const testSchema = z.object({
        name: z.string(),
        age: z.number().catch(20),
    });

    const converter = createZodConverter(testSchema);

    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('toFirestore', () => {
        it('저장 시 id 필드를 제외하고 순수 데이터만 직렬화하여 반환한다', () => {
            const dataToSave = { id: 'doc-123', name: '홍길동', age: 30 };
            const result = converter.toFirestore(dataToSave);
            
            expect(result).toEqual({ name: '홍길동', age: 30 });
            expect(result).not.toHaveProperty('id');
        });
    });

    describe('fromFirestore', () => {
        it('정상적인 Firestore 스냅샷 데이터 수신 시, 스키마 파싱 및 id를 결합하여 반환한다', () => {
            const mockSnapshot = {
                id: 'doc-success',
                ref: { path: 'test-collection/doc-success' },
                data: () => ({ name: '이순신', age: 45 }),
            } as any;

            const result = converter.fromFirestore(mockSnapshot);
            
            expect(result).toEqual({
                id: 'doc-success',
                name: '이순신',
                age: 45,
            });
            expect(captureError).not.toHaveBeenCalled();
        });

        it('데이터가 유효하지 않아 Zod 스키마 파싱에 실패하면, Sentry에 에러를 기록하고 원시 데이터에 id만 추가하여 강제 캐스팅 반환한다(UI 장애 방지)', () => {
            const mockBadSnapshot = {
                id: 'doc-fail',
                ref: { path: 'test-collection/doc-fail' },
                data: () => ({ name: 123, age: 'invalid-age-type' }), // 스키마 형식 불일치
            } as any;

            const result = converter.fromFirestore(mockBadSnapshot);
            
            // UI 크래시를 막기 위해 파싱은 안 됐더라도 원시 정보가 그대로 들어가서 반환되는지 검증
            expect(result).toEqual({
                id: 'doc-fail',
                name: 123,
                age: 'invalid-age-type',
            });
            
            // Sentry captureError 로깅이 제대로 트리거 되었는지 검증
            expect(captureError).toHaveBeenCalledTimes(1);
            
            // 첫 번째 인자로 전달된 Error 메시지에 Zod 파싱 실패 관련 상세 경로가 포함되어 있는지 검증
            const loggedError = vi.mocked(captureError).mock.calls[0][0] as Error;
            expect(loggedError.message).toContain('[Zod] Parsing failed for test-collection/doc-fail');
            
            // 두 번째 인자로 전달된 메타데이터에 상세 raw 데이터 및 에러 포맷이 포함되어 있는지 검증
            const errorMeta = vi.mocked(captureError).mock.calls[0][1];
            expect(errorMeta).toEqual(
                expect.objectContaining({
                    docId: 'doc-fail',
                    path: 'test-collection/doc-fail',
                    rawData: { name: 123, age: 'invalid-age-type' },
                })
            );
        });
    });

    // ── 2026-11-29: 살릴 수 있는 필드는 살리고, 같은 문제는 한 번만 보고한다 ──
    describe('틀린 문서 처리 보강', () => {
        const schema = z.object({
            name: z.string(),
            note: z.string().optional(),
            tags: z.array(z.string()).default([]),
        });
        const conv = createZodConverter(schema);
        const snap = (path: string, data: Record<string, unknown>) => ({ id: path.split('/').pop(), ref: { path }, data: () => data }) as any;

        it('선택 필드만 틀렸으면 그 필드를 빼고 기본값을 채운 값을 돌려준다', () => {
            const r = conv.fromFirestore(snap('salvage/a1', { name: '책상', note: 42, tags: 'x' }));
            expect(r).toEqual({ id: 'a1', name: '책상', tags: [] });
        });

        it('필수 필드가 틀렸으면 살리지 못하고 예전처럼 원본을 돌려준다', () => {
            const r = conv.fromFirestore(snap('salvage/a2', { name: 7, note: 'ok' }));
            expect(r).toEqual({ id: 'a2', name: 7, note: 'ok' });
        });

        it('같은 컬렉션·같은 필드 문제는 한 번만 보고하고, 다른 필드·컬렉션은 따로 보고한다', () => {
            conv.fromFirestore(snap('dedup/d1', { name: 'a', note: 1 }));
            conv.fromFirestore(snap('dedup/d2', { name: 'b', note: 2 }));
            conv.fromFirestore(snap('dedup/d3', { name: 'c', note: 3 }));
            expect(captureError).toHaveBeenCalledTimes(1);
            expect(vi.mocked(captureError).mock.calls[0][1]).toMatchObject({ context: 'zodConverter', path: 'dedup/d1' });

            conv.fromFirestore(snap('dedup/d4', { name: 9 }));            // 다른 필드
            conv.fromFirestore(snap('dedup-other/e1', { name: 'x', note: 1 })); // 다른 컬렉션
            expect(captureError).toHaveBeenCalledTimes(3);
        });
    });
});
