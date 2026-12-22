---
name: add-hook
description: 프로젝트 컨벤션에 맞게 새 커스텀 훅을 추가하는 가이드
---

# 커스텀 훅 추가 스킬

## 기존 훅 현황

새 훅을 만들기 전에 **기존 훅과 역할이 겹치지 않는지** 반드시 확인한다. 목록을 여기에 적지 않는다 — 적어 둔 목록은
반드시 낡는다. `src/hooks/` 디렉터리를 보고, 각 파일 머리의 한 줄 설명(`useXxx — …`)으로 역할을 확인한다.

- 훅은 하위 폴더 없이 `src/hooks/`에 한 파일씩 둔다.
- React를 쓰지 않는 순수 계산은 훅이 아니라 `src/lib/`의 해당 도메인 폴더(예: `src/lib/survey/`·`src/lib/disposal/`)에 둔다.

## 훅 생성 규칙

### 네이밍

- 파일명: `use` + PascalCase + `.ts` (예: `useNewFeature.ts`)
- Context 기반 훅만 `.tsx` (JSX 문법이 필요한 경우)
- 함수명: `use` + PascalCase (예: `export default function useNewFeature()`)

### 파일 구조 템플릿

```ts
import { useState, useEffect, useMemo } from 'react';
import { useAuth } from './useAuth';
import { getData, createData } from '../lib/firestore';

/**
 * useNewFeature — 기능 설명 (한국어)
 * 사용 컴포넌트: ComponentName
 */
export default function useNewFeature() {
    const { userData } = useAuth();
    const orgId = userData?.organizationId;

    // 1. 상태 선언
    const [items, setItems] = useState<Record<string, unknown>[]>([]);
    const [loading, setLoading] = useState(true);

    // 2. 데이터 로드
    useEffect(() => {
        if (!orgId) return;
        const load = async () => {
            try {
                const data = await getData(orgId);
                setItems(data);
            } catch (err) {
                console.error('데이터 로드 실패:', err);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, [orgId]);

    // 3. 파생 상태 (useMemo)
    const computed = useMemo(() => {
        return items.length;
    }, [items]);

    // 4. 이벤트 핸들러
    const handleCreate = async (data: Record<string, unknown>) => {
        await createData({ ...data, organizationId: orgId });
    };

    // 5. 리턴 (컴포넌트에서 사용할 값들)
    return {
        items,
        loading,
        computed,
        handleCreate,
    };
}
```

### 구조 패턴 분류

| 패턴 | 설명 | 예시 |
|------|------|------|
| **데이터 훅** | Firestore 데이터 조회·가공 | `useAssetList`, `useSurveyReport` |
| **폼 훅** | 폼 상태·유효성검사·제출 로직 | `useAssetForm`, `useOrgApplication` |
| **CRUD 훅** | 목록 조회 + 생성·수정·삭제 핸들러 | `useSpaceManager`, `useEmployeeManager` |
| **Context 훅** | 전역 상태 제공 (Provider 필요) | `useAuth`, `useToast` |
| **유틸 훅** | 브라우저/UI 관련 기능 | `useBackButton`, `useForceLightMode`, `useOrientationLock` |

## 컴포넌트에서 사용

```tsx
import useNewFeature from '../../hooks/useNewFeature';

export default function NewComponent() {
    const { items, loading, handleCreate } = useNewFeature();

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="w-8 h-8 spinner" />
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* items 렌더링 */}
        </div>
    );
}
```

## 주의사항

1. **모든 Firestore 호출은 `lib/firestore` 경유**: 훅에서 직접 `getDoc()` 등을 호출하지 않는다
2. **organizationId 필수**: 대부분의 데이터는 기관 격리 (`useAuth`에서 가져온 orgId 사용)
3. **cleanup 필수**: `onSnapshot` 사용 시 `useEffect` return에 unsubscribe
4. **loading 상태 필수**: 비동기 데이터는 반드시 loading 상태를 반환
5. **에러 처리**: `console.error('한글 설명:', err)` 형식, UI 알림은 `useToast` 사용

## 검증

```bash
npm run build  # 빌드 에러 없는지 확인
npm run lint   # ESLint 통과 확인
```
