---
name: data-export-pattern
description: PDF(인쇄 레이아웃) 및 Excel(xlsx 동적 로딩) 파일 내보내기 구현 및 갱신 패턴 가이드
---

# 📊 데이터 내보내기 패턴 (PDF & Excel Export)

이 가이드는 재물조사 앱에서 표 형태의 통계/기록 데이터를 PDF(브라우저 인쇄 형태) 및 Excel(xlsx) 형식으로 파일 다운로드하는 통합 개발 스킬 패턴을 설명합니다.

---

## 1. PDF 내보내기 패턴 (브라우저 인쇄)

별도 PDF 라이브러리 없이 HTML을 새 창에 그려 브라우저 인쇄(`window.print()`)로 저장하게 한다.

### 1.1 모듈 구성 — `src/lib/pdf/`

| 파일 | 역할 |
|---|---|
| `src/lib/pdf/surveyReportPdf.ts` | 재물조사 결과 보고서(A4 세로, 표 여러 개). `printWhenImagesReady`도 여기 있다 |
| `src/lib/pdf/disposalPdf.ts` | 불용 결정 서류(A4 세로 3쪽, 사진 포함) |
| `src/lib/pdf/pdfEngine.ts` | 결재란(`buildApprovalHtml`)과 **표 하나짜리 가로 보고서** 엔진(`printPdfReport` — 지금 쓰는 화면은 없다) |
| `src/lib/pdf/pageFit.ts` | 실제 행 높이를 재서 장을 나누는 도구(`printPdfReport`가 쓴다) |
| `src/lib/pdf/pdfStyles.ts` | `escapeHtml`·`formatDate`·`formatNumber` |

새 출력물은 성격이 가까운 실물(`surveyReportPdf.ts`·`disposalPdf.ts`)을 본떠 만든다.

### 1.2 지킬 것
1. **값은 모두 `escapeHtml`을 거친다.** 사용자가 적은 글이 새 창의 HTML로 들어간다.
2. **표가 장을 넘을 때** — 여러 표가 이어지는 문서는 `thead { display: table-header-group }`으로 머리글을 다음 장에 다시 찍고, `tr { break-inside: avoid }`로 행이 쪼개지지 않게 한다. **셀이 줄바꿈되는 표를 고정 행 수로 나누지 않는다** — `td`의 `height`는 *최소* 높이라 긴 값이 오면 뒤쪽 행이 제목 없는 다음 장으로 밀린다. 장마다 양식을 맞춰야 하면 `pageFit.ts`로 높이를 잰다.
3. **그림이 있으면 다 받은 뒤 인쇄한다** — `printWhenImagesReady`를 쓴다.
4. **팝업 차단** — `window.open`이 `null`이면 실패를 돌려주거나 `onError`로 알려 화면이 토스트를 띄우게 한다(`alert()` 금지).
5. **반출 기록** — 개인정보가 든 출력물은 `src/lib/audit/recordExport.ts`의 `recordExport`로 접속기록에 남긴다. 인쇄 창이 실제로 열린 뒤에 부른다.
6. HTML을 만드는 함수(`build…Html`)를 따로 export해 단위 테스트에서 내용을 확인한다.

---

## 2. Excel 내보내기 패턴 (XLSX 동적 임포트)

엑셀 저장 기능은 번들 크기 최소화를 위해 `xlsx` 패키지를 전역적으로 가져오지 않고, **다운로드 함수 호출 시점에만 비동기 동적 임포트(Dynamic Import)** 해야 합니다.

### 2.1 파일 통합 규칙
*   **통합 파일**: 모든 엑셀 다운로드 헬퍼는 개별 파일을 새로 만들지 않고, [`src/lib/excelExport.ts`](../../../src/lib/excelExport.ts) 하나의 공용 파일 내에 함수를 추가하여 관리합니다.

### 2.2 구현 5단계 및 예시 코드
```typescript
export async function downloadAssetsExcel(
    assets: Asset[],
    filename = '재물목록',
    { onError }: { onError?: (msg: string) => void } = {}
) {
    // 1단계: 데이터 체크
    if (assets.length === 0) {
        onError?.('다운로드할 데이터가 없습니다.');
        return;
    }

    // 2단계: xlsx 동적 임포트 (중요!)
    const XLSX = await import('xlsx');

    // 3단계: 사용자 친화적인 한글 헤더 매핑
    const rows = assets.map(a => ({
        '관리번호': a.code,
        '품명': a.name,
        '상태': a.status,
    }));

    // 4단계: 워크시트 생성 및 열 너비(wch) 지정
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
        { wch: 18 }, // 관리번호
        { wch: 25 }, // 품명
        { wch: 10 }  // 상태
    ];

    // 5단계: 워크북 생성 및 파일 쓰기
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '기록');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}
```

---

## 3. 핵심 아키텍처 규칙

1.  **팝업 및 다운로드 에러 처리**: 브라우저 보안으로 인해 `window.open`이나 파일 저장이 차단되는 상황을 대비해 `onError` 콜백을 넘겨 UI에서 `useToast` 또는 Toast 팝업을 통해 대응해야 합니다.
2.  **날짜 형식 통일**: 출력 파일명이나 본문 데이터 표기 시 항상 `src/lib/dateUtils.ts` 또는 `src/lib/pdf/pdfStyles.ts`의 `formatDate`를 호출해 일관성 있는 날짜 표기 형식(`YYYY-MM-DD HH:mm`)을 갖춰야 합니다.
