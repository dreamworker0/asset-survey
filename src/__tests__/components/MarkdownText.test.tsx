import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MarkdownText from '@/components/common/MarkdownText';

/** 문의·건의 질문·답변 표시 — 서식은 살리고, 글 안의 HTML은 실행하지 않는다 */
describe('MarkdownText', () => {
    it('굵게·기울임·코드·목록·링크를 그린다', () => {
        const { container } = render(<MarkdownText text={['**중요** *참고* `코드`', '- 하나', '- 둘', '', '[안내](https://a.kr)'].join('\n')} />);
        expect(container.querySelector('strong')?.textContent).toBe('중요');
        expect(container.querySelector('em')?.textContent).toBe('참고');
        expect(container.querySelector('code')?.textContent).toBe('코드');
        expect(container.querySelectorAll('ul li')).toHaveLength(2);
        const link = screen.getByRole('link', { name: '안내' });
        expect(link).toHaveAttribute('href', 'https://a.kr');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('제목·번호 목록(시작 번호)·인용·구분선·줄바꿈을 그린다', () => {
        const { container } = render(<MarkdownText text={['# 제목', '첫 줄', '둘째 줄', '', '3. 셋', '> 인용', '---'].join('\n')} size="xs" />);
        // 글 안의 제목은 화면 제목 구조를 흐트러뜨리지 않게 h 태그를 쓰지 않는다
        expect(container.querySelector('h1, h2, h3')).toBeNull();
        expect(screen.getByText('제목')).toHaveClass('font-bold');
        expect(container.querySelector('br')).not.toBeNull();
        expect(container.querySelector('ol')).toHaveAttribute('start', '3');
        expect(container.querySelector('blockquote')?.textContent).toBe('인용');
        expect(container.querySelector('hr')).not.toBeNull();
    });

    it('글 안의 HTML은 글자로만 보인다', () => {
        const { container } = render(<MarkdownText text={'<img src=x onerror="alert(1)"> <script>alert(1)</script>'} />);
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('script')).toBeNull();
        expect(container.textContent).toContain('<img src=x');
    });

    it('위험한 링크는 링크가 아니라 글자다', () => {
        render(<MarkdownText text="[눌러](javascript:alert(1))" />);
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText(/javascript:alert/)).toBeInTheDocument();
    });

    it('stopLinkPropagation이면 링크 클릭이 감싼 카드로 올라가지 않는다', () => {
        const onCard = vi.fn();
        render(
            <div role="button" tabIndex={0} onClick={onCard} onKeyDown={onCard}>
                <MarkdownText text="https://a.kr" stopLinkPropagation />
            </div>,
        );
        fireEvent.click(screen.getByRole('link'));
        expect(onCard).not.toHaveBeenCalled();
    });

    it('stopLinkPropagation이 없으면 클릭이 그대로 올라간다', () => {
        const onCard = vi.fn();
        render(
            <div role="button" tabIndex={0} onClick={onCard} onKeyDown={onCard}>
                <MarkdownText text="https://a.kr" />
            </div>,
        );
        fireEvent.click(screen.getByRole('link'));
        expect(onCard).toHaveBeenCalled();
    });
});
