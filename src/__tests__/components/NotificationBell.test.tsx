/**
 * NotificationBell — 의견 답변 알림은 마크다운 서식으로, 다른 알림은 평문으로 그린다.
 * 답변은 시스템 관리자가 서식 단추로 쓰고(의견 관리 화면), 다른 알림은 서버가 만든 평문이라
 * 자산 이름의 별표 같은 것을 서식으로 오해하면 안 된다.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    getNotifications: vi.fn(),
    subscribeNotifications: vi.fn(() => () => {}),
    markNotificationRead: vi.fn(() => Promise.resolve()),
    deleteNotification: vi.fn(() => Promise.resolve()),
    showToast: vi.fn(),
}));

vi.mock('../../lib/firestore', () => ({
    getNotifications: mocks.getNotifications,
    subscribeNotifications: mocks.subscribeNotifications,
    markNotificationRead: mocks.markNotificationRead,
    deleteNotification: mocks.deleteNotification,
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { uid: 'u1' } }) }));
vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ showToast: mocks.showToast }) }));

import NotificationBell from '@/components/common/NotificationBell';

describe('NotificationBell — 알림 본문 표시', () => {
    beforeEach(() => vi.clearAllMocks());

    it('의견 답변은 서식대로, 다른 알림은 기호 그대로 보인다', async () => {
        mocks.getNotifications.mockResolvedValue([
            { id: 'n1', type: 'feedback_reply', title: '의견에 답변이 도착했습니다', message: '**반영**했습니다.\n- 목록 화면\n[안내](https://a.kr)' },
            { id: 'n2', type: 'disposal_result', title: '불용 처리 결과', message: '**책상** 불용이 승인되었습니다 https://b.kr' },
        ]);
        render(<NotificationBell />);
        fireEvent.click(screen.getByRole('button', { name: /알림/ }));

        const strong = await screen.findByText('반영');
        expect(strong.tagName).toBe('STRONG');
        expect(screen.getByText('목록 화면').tagName).toBe('LI');
        expect(screen.getByRole('link', { name: '안내' })).toHaveAttribute('href', 'https://a.kr');

        // 다른 알림 — 별표는 글자 그대로, 주소만 링크
        expect(screen.getByText(/\*\*책상\*\* 불용이 승인되었습니다/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'https://b.kr' })).toBeInTheDocument();
    });

    it('답변 알림 안 링크를 눌러도 바깥으로 클릭이 전파되지 않는다', async () => {
        mocks.getNotifications.mockResolvedValue([
            { id: 'n1', type: 'feedback_reply', title: '의견에 답변이 도착했습니다', message: '[안내](https://a.kr)' },
        ]);
        const onOuter = vi.fn();
        render(
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
            <div onClick={onOuter}>
                <NotificationBell />
            </div>,
        );
        fireEvent.click(screen.getByRole('button', { name: /알림/ }));
        onOuter.mockClear();

        fireEvent.click(await screen.findByRole('link', { name: '안내' }));
        expect(onOuter).not.toHaveBeenCalled();
    });
});
