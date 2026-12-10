// 문의·건의 질문·답변 해석 — shared/miniMarkdown.ts는 프론트(알림함·의견 관리)와 Functions(이메일·푸시)가
// 함께 쓰므로 여기서 해석 결과를 고정한다.
import { describe, it, expect } from 'vitest';
import {
    parseMarkdown, parseInline, markdownToPlainText, renderMarkdownEmailHtml, isSafeHref,
} from '../../../shared/miniMarkdown';

describe('parseMarkdown — 블록', () => {
    it('문단 안의 한 줄 바꿈을 살리고 빈 줄로 문단을 나눈다', () => {
        expect(parseMarkdown('첫 줄\n둘째 줄\n\n\n다음 문단')).toEqual([
            { type: 'paragraph', lines: [[{ type: 'text', text: '첫 줄' }], [{ type: 'text', text: '둘째 줄' }]] },
            { type: 'paragraph', lines: [[{ type: 'text', text: '다음 문단' }]] },
        ]);
    });

    it('제목은 1~3단계만, #### 이상은 문단이다', () => {
        const blocks = parseMarkdown('# 하나\n## 둘\n### 셋\n#### 넷');
        expect(blocks.slice(0, 3).map(b => b.type === 'heading' && b.level)).toEqual([1, 2, 3]);
        expect(blocks[3].type).toBe('paragraph');
    });

    it('#만 있고 띄어쓰기가 없으면 제목이 아니다', () => {
        expect(parseMarkdown('#해시태그')[0].type).toBe('paragraph');
    });

    it('연속된 글머리 줄을 한 목록으로 묶는다(-·*·+)', () => {
        expect(parseMarkdown('- 하나\n* 둘\n+ 셋')).toEqual([
            { type: 'list', ordered: false, start: 1, items: [[{ type: 'text', text: '하나' }], [{ type: 'text', text: '둘' }], [{ type: 'text', text: '셋' }]] },
        ]);
    });

    it('번호 목록은 적은 시작 번호를 살린다', () => {
        const [list] = parseMarkdown('3. 셋\n4) 넷');
        expect(list).toMatchObject({ type: 'list', ordered: true, start: 3 });
        expect(list.type === 'list' && list.items).toHaveLength(2);
    });

    it('빈 줄로 떨어진 목록은 두 목록이 된다', () => {
        expect(parseMarkdown('- 가\n\n- 나').filter(b => b.type === 'list')).toHaveLength(2);
    });

    it('글머리 목록 바로 뒤의 번호 목록은 따로 묶는다', () => {
        const blocks = parseMarkdown('- 가\n1. 하나');
        expect(blocks.map(b => b.type === 'list' && b.ordered)).toEqual([false, true]);
    });

    it('인용 줄을 이어서 하나로 묶는다', () => {
        expect(parseMarkdown('> 첫\n>둘')).toEqual([
            { type: 'quote', lines: [[{ type: 'text', text: '첫' }], [{ type: 'text', text: '둘' }]] },
        ]);
    });

    it('구분선(---, ***, - - -)은 목록보다 먼저 읽는다', () => {
        expect(parseMarkdown('---\n***\n- - -').map(b => b.type)).toEqual(['hr', 'hr', 'hr']);
    });

    it('문단 중간에 목록이 나오면 거기서 문단을 끊는다', () => {
        expect(parseMarkdown('안내\n- 항목').map(b => b.type)).toEqual(['paragraph', 'list']);
    });

    it('CRLF 줄바꿈도 같게 읽고, 빈 글·null은 빈 결과다', () => {
        expect(parseMarkdown('가\r\n나')).toEqual(parseMarkdown('가\n나'));
        expect(parseMarkdown('')).toEqual([]);
        expect(parseMarkdown(null as unknown as string)).toEqual([]);
    });
});

describe('parseInline — 인라인', () => {
    it('굵게·기울임·코드', () => {
        expect(parseInline('**굵게** *기울임* `코드`')).toEqual([
            { type: 'strong', children: [{ type: 'text', text: '굵게' }] },
            { type: 'text', text: ' ' },
            { type: 'em', children: [{ type: 'text', text: '기울임' }] },
            { type: 'text', text: ' ' },
            { type: 'code', text: '코드' },
        ]);
    });

    it('***글자***는 굵게 안의 기울임이다', () => {
        expect(parseInline('***둘 다***')).toEqual([
            { type: 'strong', children: [{ type: 'em', children: [{ type: 'text', text: '둘 다' }] }] },
        ]);
    });

    it('코드 안의 별표는 서식이 아니다', () => {
        expect(parseInline('`**a**`')).toEqual([{ type: 'code', text: '**a**' }]);
    });

    it('공백이 붙은 별표(2 * 3 * 4)는 기울임이 아니다', () => {
        expect(parseInline('2 * 3 * 4')).toEqual([{ type: 'text', text: '2 * 3 * 4' }]);
    });

    it('[글](주소) 링크와 링크 글자 안의 서식', () => {
        expect(parseInline('[**안내**](https://a.kr/x)')).toEqual([
            { type: 'link', href: 'https://a.kr/x', children: [{ type: 'strong', children: [{ type: 'text', text: '안내' }] }] },
        ]);
    });

    it('맨 주소를 링크로 만들고 끝 문장부호는 뺀다', () => {
        expect(parseInline('여기(https://a.kr/p?q=1).')).toEqual([
            { type: 'text', text: '여기(' },
            { type: 'link', href: 'https://a.kr/p?q=1', children: [{ type: 'text', text: 'https://a.kr/p?q=1' }] },
            { type: 'text', text: ').' },
        ]);
    });

    it('위험한 주소(javascript:, data:)는 링크로 만들지 않고 글자 그대로 둔다', () => {
        expect(parseInline('[눌러](javascript:alert(1))')[0]).toEqual({ type: 'text', text: '[눌러](javascript:alert(1)' });
        expect(parseInline('[그림](data:text/html,x)')).toEqual([{ type: 'text', text: '[그림](data:text/html,x)' }]);
    });

    it('mailto 링크는 허용한다', () => {
        expect(parseInline('[메일](mailto:a@b.kr)')[0]).toMatchObject({ type: 'link', href: 'mailto:a@b.kr' });
    });

    it('HTML 태그는 해석하지 않고 글자로 남긴다', () => {
        expect(parseInline('<script>alert(1)</script>')).toEqual([{ type: 'text', text: '<script>alert(1)</script>' }]);
    });
});

describe('isSafeHref', () => {
    it.each([
        ['https://a.kr', true],
        ['HTTP://a.kr', true],
        ['mailto:a@b.kr', true],
        ['javascript:alert(1)', false],
        ['data:text/html,x', false],
        ['//a.kr', false],
        ['/상대경로', false],
    ])('%s → %s', (href, ok) => {
        expect(isSafeHref(href)).toBe(ok);
    });
});

describe('markdownToPlainText', () => {
    it('기호를 걷고 줄 구분은 살린다', () => {
        const src = ['## 안내', '**굵게**와 *기울임*, `코드`', '- 하나', '- 둘', '', '2. 둘째', '3. 셋째', '> 인용', '---', '[링크 글자](https://a.kr)'].join('\n');
        expect(markdownToPlainText(src)).toBe(['안내', '굵게와 기울임, 코드', '• 하나', '• 둘', '2. 둘째', '3. 셋째', '인용', '링크 글자'].join('\n'));
    });

    it('맨 주소는 주소 그대로 남는다', () => {
        expect(markdownToPlainText('https://a.kr 참고')).toBe('https://a.kr 참고');
    });

    it('평문은 그대로다', () => {
        expect(markdownToPlainText('반영했습니다.\n감사합니다.')).toBe('반영했습니다.\n감사합니다.');
    });
});

describe('renderMarkdownEmailHtml', () => {
    it('블록·인라인을 인라인 스타일 HTML로 만든다', () => {
        const html = renderMarkdownEmailHtml(['# 제목', '첫 줄', '둘째 줄', '', '- 가', '', '3. 셋', '> 인용', '---', '**굵게** *기울임* `코드` [안내](https://a.kr)'].join('\n'));
        expect(html).toContain('font-size:18px;font-weight:bold;">제목</p>');
        expect(html).toContain('첫 줄<br>둘째 줄');
        expect(html).toMatch(/<ul style="[^"]*"><li style="[^"]*">가<\/li><\/ul>/);
        expect(html).toContain('<ol start="3"');
        expect(html).toContain('<blockquote');
        expect(html).toContain('<hr');
        expect(html).toContain('<strong>굵게</strong>');
        expect(html).toContain('<em>기울임</em>');
        expect(html).toContain('>코드</code>');
        expect(html).toContain('<a href="https://a.kr" style="color:#2563EB;text-decoration:underline;" target="_blank" rel="noopener noreferrer">안내</a>');
    });

    it('제목 2·3단계 크기, 1부터 시작하는 번호 목록에는 start를 붙이지 않는다', () => {
        const html = renderMarkdownEmailHtml('## 둘\n### 셋\n\n1. 하나');
        expect(html).toContain('font-size:16px');
        expect(html).toContain('font-size:15px');
        expect(html).toContain('<ol style=');
    });

    it('글자를 모두 이스케이프한다 — HTML·따옴표가 끼어들지 못한다', () => {
        const html = renderMarkdownEmailHtml('<script>alert("x")</script> & \'q\'\n`<b>`');
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<b>');
        expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;');
        expect(html).toContain('&lt;b&gt;');
    });

    it('링크 주소 속 따옴표도 이스케이프해 속성을 깨지 못한다', () => {
        const html = renderMarkdownEmailHtml('https://a.kr/x"onmouseover=alert(1)');
        expect(html).not.toContain('"onmouseover');
    });
});
