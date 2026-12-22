---
name: gemini-ocr-integration
description: Gemini 3.1 Flash Lite API를 사용한 비영리 증빙 서류 OCR·판별과 도움말 AI 연동 패턴 가이드
---

# 🤖 Gemini OCR & AI 분석 연동 패턴

이 가이드는 Firebase Cloud Functions 환경에서 Google Gemini 3.1 Flash Lite API를 활용해 비영리단체 고유번호증 등 증빙 서류를 서버사이드에서 분석하는(실물: `functions/src/services/orgDocument/documentScreen.ts`) 표준 구현 패턴을 정의합니다.

---

## 1. 공통 모듈 개요

프로젝트의 모든 Gemini API 호출은 개별적으로 인스턴스를 생성하지 않고, 싱글톤 클라이언트와 공통 유틸 함수가 정의된 [gemini.ts](../../../functions/src/core/gemini.ts)를 사용해야 합니다.

### 핵심 API 인터페이스
*   `getGeminiClient()`: `GoogleGenAI` 싱글톤 객체를 반환합니다.
*   `generateAiContent(prompt, image?, model?, config?)`: 텍스트 프롬프트와 이미지 데이터(단일/배열)를 받아 Gemini 모델의 텍스트 결과를 반환합니다.
    *   **기본 모델**: `gemini-3.1-flash-lite`

---

## 2. 권장 구현 패턴

### 2.1 이미지(OCR) 데이터 전송 규격
프론트엔드에서 업로드한 이미지 데이터를 Cloud Functions로 전달할 때에는 Base64 포맷으로 전송하며, `generateAiContent`에는 다음과 같은 형식으로 전달합니다.

```typescript
import { generateAiContent } from "../../core/gemini";

// 단일 이미지 분석 예시
const imageInput = {
    mimeType: "image/jpeg",
    data: "iVBORw0KGgoAAAANSUhEUgAA...", // Base64 인코딩 스트링 (데이터 헤더 제거 필수)
};

const prompt = "이 고유번호증 이미지에서 단체명과 고유번호를 찾아 추출해줘.";
const resultText = await generateAiContent(prompt, imageInput);
```

### 2.2 구조화된 JSON 응답 강제화 (Structured Output)
AI 분석 결과가 자바스크립트 객체로 즉시 파싱될 수 있도록 `responseMimeType` 및 `responseSchema`를 활용하여 구조화된 JSON 출력을 강제화합니다.

```typescript
import { Type } from "@google/genai";
import { generateAiContent } from "../../core/gemini";

const prompt = "고유번호증 사본 이미지에서 단체명과 고유번호(사업자등록번호 형식)를 추출하라.";

const result = await generateAiContent(
    prompt,
    imageInput,
    "gemini-3.1-flash-lite",
    {
        responseMimeType: "application/json",
        responseSchema: {
            type: Type.OBJECT,
            properties: {
                organizationName: { type: Type.STRING, description: "단체명" },
                uniqueNumber: { type: Type.STRING, description: "고유번호 (예: 123-82-45678)" },
                isValid: { type: Type.BOOLEAN, description: "유효한 비영리 고유번호증 사본인지 여부" }
            },
            required: ["organizationName", "uniqueNumber", "isValid"]
        }
    }
);

const parsedData = JSON.parse(result);
```

---

## 3. 유의사항 및 에러 핸들링

1.  **할당량 초과 핸들링**: Gemini API는 호출당 쿼터 제한이 발생할 수 있습니다. 호출 시 반드시 `try-catch` 블록으로 래핑하고, `captureError`·`log`로 기록하되 사용자에게는 정제된 에러 메시지를 제공합니다.
2.  **민감 정보 보안**: `GEMINI_API_KEY`는 코드 내 하드코딩을 절대 금지하며, Secret Manager(`defineSecret`, `functions/src/core/params.ts`)로만 주입합니다. 이 키를 읽는 함수는 옵션에 `secrets: [GEMINI_API_KEY]`를 선언합니다. `defineString`·`functions/.env` 평문은 쓰지 않습니다.
    *   프롬프트에 넣는 사용자 입력은 `sanitizePromptValue`(`functions/src/utils/helpers.ts`)를 거칩니다.
3.  **이미지 크기 최적화**: 너무 해상도가 큰 이미지는 API 호출 시 지연 시간(Latency)을 늘리고 타임아웃을 유발할 수 있으므로, 프론트엔드단에서 가급적 리사이징(예: 최대 1200px 너비)하여 업로드하도록 권장합니다.

---

## 4. 테스트 모킹 가이드 (Jest)

Functions 테스트는 **Jest**다(프런트의 Vitest와 다르다). 실제 Gemini API를 부르지 않도록 `core/gemini`를 모킹한다.
실물은 `functions/src/__tests__/ocrDocument.test.ts`를 본뜬다.

```typescript
const mockGenerateAiContent = jest.fn();
jest.mock('../core/gemini', () => ({
    generateAiContent: (...args: unknown[]) => mockGenerateAiContent(...args),
}));

beforeEach(() => {
    jest.clearAllMocks();
    mockGenerateAiContent.mockResolvedValue(
        '{"documentType": "고유번호증", "uniqueNumber": "123-82-45678", "extractedName": "행복복지관", "nameMatch": true}',
    );
});
```

응답 모양뿐 아니라 **한도 초과·경로 조작·크기 초과가 Gemini 호출 앞에서 막히는지**(`mockGenerateAiContent`가 불리지 않는지)도 확인한다.
