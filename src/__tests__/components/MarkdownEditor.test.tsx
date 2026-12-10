import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import MarkdownEditor from '@/components/common/MarkdownEditor';

/** 시스템 관리자 답변 칸 — 서식 단추·단축키·미리보기 */
function Harness({ initial = '', maxLength, focusOnMount }: { initial?: string; maxLength?: number; focusOnMount?: boolean }) {
    const [v, setV] = useState(initial);
    return (
        <>
            <label htmlFor="ed">답변</label>
            <MarkdownEditor id="ed" value={v} onChange={setV} describedBy="ed-help" maxLength={maxLength} focusOnMount={focusOnMount} />
            <p id="ed-help">도움말</p>
        </>
    );
}

const box = () => screen.getByLabelText('답변') as HTMLTextAreaElement;

function select(start: number, end: number) {
    box().setSelectionRange(start, end);
}

describe('MarkdownEditor', () => {
    it('서식 단추 줄과 쓰기·미리보기 탭, 도움말 연결을 갖춘다', () => {
        render(<Harness />);
        const toolbar = screen.getByRole('toolbar', { name: '서식' });
        expect(toolbar).toBeInTheDocument();
        for (const name of ['굵게', '기울임', '제목', '글머리 목록', '번호 목록', '인용', '코드', '링크']) {
            expect(screen.getByRole('button', { name })).toBeInTheDocument();
        }
        expect(screen.getByRole('button', { name: '굵게' })).toHaveAttribute('title', '굵게 (Ctrl+B)');
        expect(screen.getByRole('button', { name: '쓰기' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: '미리보기' })).toHaveAttribute('aria-pressed', 'false');
        expect(box()).toHaveAttribute('aria-describedby', 'ed-help');
    });

    it('단추로 선택한 글자를 굵게 하고 선택 범위를 유지한다', () => {
        render(<Harness initial="가 나다" />);
        select(2, 4);
        fireEvent.mouseDown(screen.getByRole('button', { name: '굵게' }));
        fireEvent.click(screen.getByRole('button', { name: '굵게' }));
        expect(box().value).toBe('가 **나다**');
        expect([box().selectionStart, box().selectionEnd]).toEqual([4, 6]);
        expect(document.activeElement).toBe(box());
    });

    it('단추의 mousedown 기본 동작을 막아 입력 칸 선택이 풀리지 않게 한다', () => {
        render(<Harness />);
        const notCancelled = fireEvent.mouseDown(screen.getByRole('button', { name: '기울임' }));
        expect(notCancelled).toBe(false);
    });

    it('줄 단추(번호 목록)와 링크 단추', () => {
        render(<Harness initial={'가\n나'} />);
        select(0, 3);
        fireEvent.click(screen.getByRole('button', { name: '번호 목록' }));
        expect(box().value).toBe('1. 가\n2. 나');

        select(box().value.length, box().value.length);
        fireEvent.click(screen.getByRole('button', { name: '링크' }));
        expect(box().value).toBe('1. 가\n2. 나[링크 글자](https://)');
        const { selectionStart, selectionEnd } = box();
        expect(box().value.slice(selectionStart, selectionEnd)).toBe('https://');
    });

    it('나머지 단추(기울임·제목·글머리·인용·코드)도 기호를 넣는다', () => {
        render(<Harness initial="글" />);
        const cases: [string, string][] = [
            ['기울임', '*글*'], ['코드', '`글`'], ['제목', '## 글'], ['글머리 목록', '- 글'], ['인용', '> 글'],
        ];
        for (const [name, expected] of cases) {
            fireEvent.change(box(), { target: { value: '글' } });
            select(0, 1);
            fireEvent.click(screen.getByRole('button', { name }));
            expect(box().value).toBe(expected);
        }
    });

    it('단축키 Ctrl+B·Ctrl+I·Ctrl+K', () => {
        render(<Harness initial="글" />);
        select(0, 1);
        fireEvent.keyDown(box(), { key: 'b', ctrlKey: true });
        expect(box().value).toBe('**글**');

        fireEvent.change(box(), { target: { value: '글' } });
        select(0, 1);
        fireEvent.keyDown(box(), { key: 'I', metaKey: true });
        expect(box().value).toBe('*글*');

        fireEvent.change(box(), { target: { value: '글' } });
        select(0, 1);
        fireEvent.keyDown(box(), { key: 'k', ctrlKey: true });
        expect(box().value).toBe('[글](https://)');
    });

    it('다른 조합(Ctrl+Shift+B, Ctrl+A, 그냥 b)은 건드리지 않는다', () => {
        render(<Harness initial="글" />);
        select(0, 1);
        fireEvent.keyDown(box(), { key: 'b', ctrlKey: true, shiftKey: true });
        fireEvent.keyDown(box(), { key: 'a', ctrlKey: true });
        fireEvent.keyDown(box(), { key: 'b' });
        expect(box().value).toBe('글');
    });

    it('미리보기로 바꾸면 서식대로 그리고, 쓰기로 돌아오면 글이 그대로다', () => {
        render(<Harness initial={'**굵게**\n- 항목'} />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.queryByRole('toolbar')).toBeNull();
        expect(screen.queryByLabelText('답변')).toBeNull();
        expect(screen.getByText('굵게').tagName).toBe('STRONG');
        expect(screen.getByRole('listitem')).toHaveTextContent('항목');
        expect(screen.getByRole('button', { name: '미리보기' })).toHaveAttribute('aria-pressed', 'true');

        fireEvent.click(screen.getByRole('button', { name: '쓰기' }));
        expect(box().value).toBe('**굵게**\n- 항목');
    });

    it('빈 글을 미리보면 안내를 보인다', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByText('미리 볼 내용이 없습니다.')).toBeInTheDocument();
    });

    it('글자 수 제한을 넘게 되는 서식은 적용하지 않는다', () => {
        render(<Harness initial="12345" maxLength={7} />);
        select(0, 5);
        fireEvent.click(screen.getByRole('button', { name: '굵게' }));
        expect(box().value).toBe('12345');
        fireEvent.click(screen.getByRole('button', { name: '기울임' }));
        expect(box().value).toBe('*12345*');
        expect(box()).toHaveAttribute('maxLength', '7');
    });

    it('focusOnMount면 처음 한 번 입력 칸에 포커스한다(아니면 하지 않는다)', () => {
        const { unmount } = render(<Harness focusOnMount />);
        expect(document.activeElement).toBe(box());
        unmount();
        render(<Harness />);
        expect(document.activeElement).not.toBe(box());
    });

    it('글자를 치면 onChange로 전한다', () => {
        const onChange = vi.fn();
        render(<MarkdownEditor id="x" value="" onChange={onChange} />);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '안녕' } });
        expect(onChange).toHaveBeenCalledWith('안녕');
    });
});
