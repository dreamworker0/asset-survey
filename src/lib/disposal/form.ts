/**
 * 불용 결정 서류의 이름표와 계산 (2026-12-04) — 서류 화면(DisposalForm)과 인쇄(disposalPdf)가 함께 쓴다.
 *
 * 앱은 회계 값을 계산하지 않는다(희망이음 값 보관·표시만). 여기 계산은 서류 칸을 채우는 산수뿐이다:
 * 장부상가액 단가(취득금액 ÷ 수량, 사용자 결정 2026-12-04), 사용연수·과부족, 수선비 과부족.
 */
import type { DisposalCondition, DisposalInput, DisposalMethod, DisposalSnapshot } from '../../types/disposal';
import { elapsedYears, todayText } from '../usefulLife';

export const DISPOSAL_CONDITION_LABEL: Record<DisposalCondition, string> = {
    broken: '고장', worn: '노후', damaged: '파손', other: '기타',
};
export const DISPOSAL_METHOD_LABEL: Record<DisposalMethod, string> = {
    discard: '폐기', sell: '매각', donate: '기증', other: '기타',
};

/** 물품의 상태 칸 — '기타'면 적은 말을 쓴다 */
export function conditionText(d: Pick<DisposalInput, 'condition' | 'conditionNote'>): string {
    return d.condition === 'other' && d.conditionNote.trim() ? d.conditionNote.trim() : DISPOSAL_CONDITION_LABEL[d.condition];
}

/** 처분 방법 칸 — '기타'면 적은 말을 쓴다 */
export function methodText(d: Pick<DisposalInput, 'disposalMethod' | 'disposalMethodNote'>): string {
    return d.disposalMethod === 'other' && d.disposalMethodNote.trim()
        ? d.disposalMethodNote.trim() : DISPOSAL_METHOD_LABEL[d.disposalMethod];
}

/**
 * 장부상가액(단가) — 취득금액 ÷ 취득 수량(없으면 현재 수량, 그것도 없으면 1), 원 단위 반올림.
 * 금액이 없으면 null(빈칸).
 */
export function unitPrice(s: Pick<DisposalSnapshot, 'amount' | 'acquiredQuantity' | 'quantity'>): number | null {
    if (s.amount == null) return null;
    const q = s.acquiredQuantity ?? s.quantity ?? 1;
    return Math.round(q > 0 ? s.amount / q : s.amount);
}

/** 내용연수 초과 여부 칸 — 내용연수·사용연수·과부족(사용연수 − 내용연수) */
export function usefulLifeRow(s: Pick<DisposalSnapshot, 'acquiredAt' | 'usefulLife'>, docDate: string): {
    usefulLife: number | null; used: number | null; diff: number | null;
} {
    const used = elapsedYears(s.acquiredAt, docDate || todayText());
    const usefulLife = s.usefulLife ?? null;
    return { usefulLife, used, diff: used != null && usefulLife != null ? used - usefulLife : null };
}

/** 과부족 글자 — 양수는 '초과', 음수는 '부족', 0은 '0' */
export function diffText(n: number | null, unit: string): string {
    if (n == null) return '-';
    if (n === 0) return `0${unit}`;
    const v = Number.isInteger(n) ? Math.abs(n).toLocaleString('ko-KR') : Math.abs(n).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
    return n > 0 ? `${v}${unit} 초과` : `${v}${unit} 부족`;
}

/** 수선비 과부족(수선비 − 수리 한계비) — 둘 중 하나라도 없으면 null */
export function repairDiff(d: Pick<DisposalInput, 'repairLimit' | 'repairCost'>): number | null {
    return d.repairLimit != null && d.repairCost != null ? d.repairCost - d.repairLimit : null;
}

/** 새 서류의 처음 값 — 보관장소는 재물의 공간 이름으로 채운다 */
export function defaultDisposalInput(spaceName: string | null, today: string = todayText()): DisposalInput {
    return {
        docDate: today, unit: '개', condition: 'broken', conditionNote: '', usageHistory: '', reason: '',
        otherUse: '없음', disposalMethod: 'discard', disposalMethodNote: '',
        etc: spaceName ? `보관장소: ${spaceName}` : '', repairLimit: null, repairCost: null, photos: [],
    };
}
