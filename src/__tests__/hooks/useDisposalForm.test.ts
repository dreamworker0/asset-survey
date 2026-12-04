/**
 * 불용 결정 서류 화면의 순수 로직 (2026-12-04) — 저장 전 검사와 목록 나누기
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../lib/firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { uid: 'admin-1' } } }));
vi.mock('../../lib/monitoring', () => ({ captureError: vi.fn() }));

import { validateDisposalInput } from '../../hooks/useDisposalForm';
import { groupDisposals } from '../../hooks/useDisposalList';
import { defaultDisposalInput } from '../../lib/disposal/form';
import type { Disposal } from '../../types/disposal';

describe('validateDisposalInput', () => {
    const ok = { ...defaultDisposalInput('3층', '2026-12-04'), reason: '마모' };

    it('사유와 작성일이 있으면 통과', () => {
        expect(validateDisposalInput(ok)).toBeNull();
    });
    it('사유가 비면 사유 칸을 가리킨다', () => {
        expect(validateDisposalInput({ ...ok, reason: '  ' })).toMatchObject({ field: 'reason' });
    });
    it('작성일 형식이 틀리면 작성일 칸을 가리킨다', () => {
        expect(validateDisposalInput({ ...ok, docDate: '' })).toMatchObject({ field: 'docDate' });
    });
    it('글자 수 상한을 넘으면 그 칸을 가리킨다(Rules와 같은 값)', () => {
        expect(validateDisposalInput({ ...ok, reason: 'a'.repeat(501) })).toMatchObject({ field: 'reason' });
        expect(validateDisposalInput({ ...ok, unit: 'a'.repeat(101) })).toMatchObject({ field: 'unit' });
    });
});

describe('groupDisposals', () => {
    it('결재 중 · 희망이음 반영 전 · 끝남으로 나눈다', () => {
        const d = (id: string, status: 'pending' | 'done', syncDone = false) => ({ id, status, syncDone }) as unknown as Disposal;
        const g = groupDisposals([d('a', 'pending'), d('b', 'done'), d('c', 'done', true)]);
        expect(g.pending.map((x) => x.id)).toEqual(['a']);
        expect(g.toSync.map((x) => x.id)).toEqual(['b']);
        expect(g.finished.map((x) => x.id)).toEqual(['c']);
    });
});
