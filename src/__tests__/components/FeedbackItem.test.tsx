import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FeedbackItem from '@/components/superAdmin/FeedbackItem';
import type { Feedback } from '@/types';

/**
 * 의견 관리 — 답변은 시스템 관리자가 직접 쓴다.
 * AI 답변 초안은 2026-10-16 운영자 요청으로 없앴다. 그 전에 만들어진 문서에 남은 aiDraft도
 * 답변 칸에 채우지 않는다.
 */
const baseProps = {
    expandedId: 'fb1',
    orgNames: {},
    copiedMessage: null,
    sendingReply: null,
    replyError: null,
    onToggleExpand: vi.fn(),
    onToggleResolve: vi.fn(),
    onSetDeleteTarget: vi.fn(),
    onSetSelectedImage: vi.fn(),
    onCopyMessage: vi.fn(),
    onSendReply: vi.fn(),
};

// 옛 문서 모양 — 타입에서 뺀 aiDraft가 데이터에는 남아 있을 수 있다
const legacyFeedback = {
    id: 'fb1',
    authorUid: 'u1',
    content: '',
    message: '수정 후 목록으로 돌아오면 좋겠어요',
    status: 'unread',
    aiDraft: '안녕하세요. 김종원입니다. 초안은 인공지능이 작성합니다.',
} as unknown as Feedback;

describe('FeedbackItem — 답변 작성', () => {
    it('AI 답변 초안 영역 없이 빈 답변 칸을 보여 준다(옛 aiDraft도 채우지 않는다)', () => {
        render(<FeedbackItem {...baseProps} fb={legacyFeedback} />);

        expect(screen.queryByText(/AI 답변 초안/)).toBeNull();
        expect(screen.queryByText('새로 생성')).toBeNull();
        const textarea = screen.getByLabelText(/답변 작성/) as HTMLTextAreaElement;
        expect(textarea.value).toBe('');
        expect(screen.getByRole('button', { name: /답변 발송/ })).toBeDisabled();
    });

    it('직접 쓴 답변을 발송한다', () => {
        const onSendReply = vi.fn();
        render(<FeedbackItem {...baseProps} onSendReply={onSendReply} fb={legacyFeedback} />);

        fireEvent.change(screen.getByLabelText(/답변 작성/), { target: { value: '반영했습니다.' } });
        fireEvent.click(screen.getByRole('button', { name: /답변 발송/ }));

        expect(onSendReply).toHaveBeenCalledWith('fb1', '반영했습니다.');
    });
});

describe('FeedbackItem — 마크다운 표시', () => {
    const mdFeedback = {
        id: 'fb1',
        authorUid: 'u1',
        content: '',
        message: '**목록**이 느립니다\n- 검색\n<script>alert(1)</script>',
        status: 'unread',
    } as unknown as Feedback;

    it('접힌 목록의 미리보기는 기호를 걷은 글자다', () => {
        render(<FeedbackItem {...baseProps} expandedId={null} fb={mdFeedback} />);
        const toggle = screen.getByRole('button', { expanded: false });
        expect(toggle).toHaveTextContent('목록이 느립니다');
        expect(toggle).toHaveTextContent('• 검색');
        expect(toggle.textContent).not.toContain('**');
        expect(toggle.querySelector('strong')).toBeNull();
    });

    it('펼친 질문은 서식대로 보이고 HTML은 글자로 남는다', () => {
        const { container } = render(<FeedbackItem {...baseProps} fb={mdFeedback} />);
        expect(screen.getByText('목록').tagName).toBe('STRONG');
        expect(screen.getByText('검색').tagName).toBe('LI');
        expect(container.querySelector('script')).toBeNull();
        expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    });

    it('발송된 답변도 서식대로 보인다', () => {
        const resolved = { ...mdFeedback, status: 'resolved', reply: '## 안내\n[도움말](https://a.kr)' } as unknown as Feedback;
        render(<FeedbackItem {...baseProps} fb={resolved} />);
        expect(screen.getByText('안내')).toHaveClass('font-bold');
        expect(screen.getByRole('link', { name: '도움말' })).toHaveAttribute('href', 'https://a.kr');
    });

    it('답변 칸에 서식 단추 줄·미리보기와 도움말이 붙고, 서식을 넣어 발송한다', () => {
        const onSendReply = vi.fn();
        render(<FeedbackItem {...baseProps} onSendReply={onSendReply} fb={legacyFeedback} />);
        expect(screen.getByRole('toolbar', { name: '서식' })).toBeInTheDocument();
        const box = screen.getByLabelText(/답변 작성/) as HTMLTextAreaElement;
        expect(box).toHaveAccessibleDescription(/서식을 넣을 수 있습니다/);

        fireEvent.change(box, { target: { value: '반영했습니다' } });
        box.setSelectionRange(0, 2);
        fireEvent.click(screen.getByRole('button', { name: '굵게' }));
        fireEvent.click(screen.getByRole('button', { name: /답변 발송/ }));
        expect(onSendReply).toHaveBeenCalledWith('fb1', '**반영**했습니다');
    });
});
