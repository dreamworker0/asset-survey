// 서식 단추 동작 — 선택 범위 계산이 틀리기 쉬워 순수 함수로 고정한다.
import { describe, it, expect } from 'vitest';
import { toggleWrap, toggleLinePrefix, insertLink } from '@/lib/markdownEditing';

/** '|'로 선택 범위를 표시한 글을 [글, 시작, 끝]으로 */
function sel(marked: string): [string, number, number] {
    const a = marked.indexOf('|');
    const b = marked.indexOf('|', a + 1);
    if (b === -1) return [marked.replace('|', ''), a, a];
    return [marked.slice(0, a) + marked.slice(a + 1, b) + marked.slice(b + 1), a, b - 1];
}

/** 결과를 '|'로 선택 범위를 표시한 글로 */
function show(r: { text: string; selectionStart: number; selectionEnd: number }): string {
    const { text, selectionStart: s, selectionEnd: e } = r;
    return s === e ? text.slice(0, s) + '|' + text.slice(s) : text.slice(0, s) + '|' + text.slice(s, e) + '|' + text.slice(e);
}

describe('toggleWrap', () => {
    it('선택한 글자를 감싸고 그 글자를 계속 선택해 둔다', () => {
        expect(show(toggleWrap(...sel('가 |나다| 라'), '**', '굵은 글자'))).toBe('가 **|나다|** 라');
    });

    it('선택이 없으면 자리표시 글자를 넣고 선택한다', () => {
        expect(show(toggleWrap(...sel('가|'), '*', '기울인 글자'))).toBe('가*|기울인 글자|*');
    });

    it('선택 앞뒤 공백은 기호 밖으로 뺀다', () => {
        expect(show(toggleWrap(...sel('|나다 |라'), '**', 'x'))).toBe('**|나다|** 라');
    });

    it('바깥에 기호가 붙은 글자를 다시 누르면 벗긴다', () => {
        expect(show(toggleWrap(...sel('가 **|나다|** 라'), '**', 'x'))).toBe('가 |나다| 라');
        expect(show(toggleWrap(...sel('`|코드|`'), '`', 'x'))).toBe('|코드|');
    });

    it('기호까지 선택한 채 누르면 벗긴다', () => {
        expect(show(toggleWrap(...sel('|**나다**|'), '**', 'x'))).toBe('|나다|');
    });

    it('굵게 위에서 기울임을 누르면 굵게를 깨지 않고 기울임을 더한다', () => {
        expect(show(toggleWrap(...sel('**|나다|**'), '*', 'x'))).toBe('***|나다|***');
        expect(show(toggleWrap(...sel('|**나다**|'), '*', 'x'))).toBe('*|**나다**|*');
    });

    it('굵게+기울임에서 기울임·굵게를 하나씩 뺀다', () => {
        expect(show(toggleWrap(...sel('***|나다|***'), '*', 'x'))).toBe('**|나다|**');
        expect(show(toggleWrap(...sel('***|나다|***'), '**', 'x'))).toBe('*|나다|*');
    });

    it('기울임만 있을 때 기울임을 누르면 벗기고, 굵게를 누르면 더한다', () => {
        expect(show(toggleWrap(...sel('*|나다|*'), '*', 'x'))).toBe('|나다|');
        expect(show(toggleWrap(...sel('*|나다|*'), '**', 'x'))).toBe('***|나다|***');
    });
});

describe('toggleLinePrefix', () => {
    it('커서만 있는 줄에 기호를 달고 커서를 줄 끝에 둔다', () => {
        expect(show(toggleLinePrefix(...sel('첫\n둘|째\n셋'), 'heading'))).toBe('첫\n## 둘째|\n셋');
    });

    it('여러 줄에 목록 기호를 달고 바뀐 줄 전체를 선택한다(빈 줄은 건너뛴다)', () => {
        expect(show(toggleLinePrefix(...sel('|가\n\n나|'), 'bullet'))).toBe('|- 가\n\n- 나|');
    });

    it('번호 목록은 1부터 차례로 매긴다', () => {
        expect(toggleLinePrefix(...sel('|가\n나\n다|'), 'ordered').text).toBe('1. 가\n2. 나\n3. 다');
    });

    it('모든 줄에 이미 같은 기호가 있으면 뗀다', () => {
        expect(toggleLinePrefix(...sel('|> 가\n> 나|'), 'quote').text).toBe('가\n나');
        expect(toggleLinePrefix(...sel('## 제목|'), 'heading').text).toBe('제목');
    });

    it('다른 줄 기호는 바꿔 단다(목록 → 번호)', () => {
        expect(toggleLinePrefix(...sel('|- 가\n- 나|'), 'ordered').text).toBe('1. 가\n2. 나');
    });

    it('다음 줄 맨 앞에서 끝난 선택은 그 줄을 넣지 않는다', () => {
        expect(toggleLinePrefix(...sel('|가\n|나'), 'quote').text).toBe('> 가\n나');
    });

    it('빈 글 한 줄에도 기호를 단다', () => {
        expect(show(toggleLinePrefix('', 0, 0, 'bullet'))).toBe('- |');
    });
});

describe('insertLink', () => {
    it('선택이 없으면 [링크 글자](https://)를 넣고 주소 자리를 선택한다', () => {
        expect(show(insertLink(...sel('가 |')))).toBe('가 [링크 글자](|https://|)');
    });

    it('선택한 글자를 링크 글자로 쓰고 주소 자리를 선택한다', () => {
        expect(show(insertLink(...sel('|안내문|')))).toBe('[안내문](|https://|)');
    });

    it('선택한 것이 주소면 주소로 쓰고 글자 자리를 선택한다', () => {
        expect(show(insertLink(...sel('|https://a.kr|')))).toBe('[|링크 글자|](https://a.kr)');
        expect(insertLink(...sel('|mailto:a@b.kr|')).text).toBe('[링크 글자](mailto:a@b.kr)');
    });
});
