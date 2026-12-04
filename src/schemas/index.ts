import { z } from 'zod';
import type { QueryDocumentSnapshot, DocumentData, FirestoreDataConverter } from 'firebase/firestore';
import { captureError } from '../lib/monitoring';

export * from './common';
export * from './user';
export * from './organization';
export * from './auditLog';
export * from './broadcast';
export * from './clientError';
export * from './space';
export * from './building';
export * from './assetCheck';
export * from './team';
export * from './asset';
export * from './survey';
export * from './disposal';
export * from './disposalRequest';
export * from './dashboard';

/** 이 세션에서 이미 보고한 '컬렉션|필드' — 같은 문제를 문서마다 보고하지 않는다 */
const reportedZodIssues = new Set<string>();

/** 이 문제를 보고할까 — 컬렉션(문서 경로에서 ID를 뗀 것)과 문제 필드가 처음이면 true */
export function shouldReportZodIssue(docPath: string, issuePath: ReadonlyArray<PropertyKey>): boolean {
    const collection = docPath.split('/').slice(0, -1).join('/');
    const key = `${collection}|${issuePath.map(String).join('.')}`;
    if (reportedZodIssues.has(key)) return false;
    reportedZodIssues.add(key);
    return true;
}

/**
 * 틀린 맨 위 필드를 빼고 다시 검사한다 — 성공하면 그 결과, 아니면 null.
 * 뺀 필드는 스키마의 기본값·optional로 채워진다. 필수 필드가 틀렸으면 빼도 실패하므로 null(호출부가 원본을 쓴다).
 */
function salvageParse<T extends z.ZodObject<any>>( // eslint-disable-line @typescript-eslint/no-explicit-any
    schema: T, data: DocumentData, issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>,
): z.infer<T> | null {
    const bad = new Set(issues.map((i) => i.path[0]).filter((k): k is string => typeof k === 'string'));
    if (bad.size === 0) return null;
    const rest = Object.fromEntries(Object.entries(data).filter(([k]) => !bad.has(k)));
    const retry = schema.safeParse(rest);
    return retry.success ? retry.data : null;
}

/**
 * Zod 스키마를 이용한 Firestore Converter를 생성합니다.
 * @param schema 변환에 사용할 Zod Object Schema
 * @returns FirestoreDataConverter
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createZodConverter<T extends z.ZodObject<any>>(schema: T): FirestoreDataConverter<z.infer<T> & { id: string }> {
    return {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        toFirestore(data: any): DocumentData {
            // Write 단계에서는 기존처럼 그대로 씁니다 (여기서도 원한다면 schema.parse() 사용 가능).
            // id 필드는 Firestore 문서의 id가 되므로 저장 시 제외합니다.
            const { id: _id, ...rest } = data;
            return rest;
        },
        fromFirestore(snapshot: QueryDocumentSnapshot): z.infer<T> & { id: string } {
            const data = snapshot.data() || {};
            const parsed = schema.safeParse(data);
            if (!parsed.success) {
                // 파싱에 실패하더라도 애플리케이션 크래시를 막기 위해 오류 보고에 경고성으로만 남깁니다.
                const firstError = parsed.error.issues[0];
                const errorDetail = firstError ? `${firstError.path.join('.')}: ${firstError.message}` : 'Unknown Zod Error';
                const errorMsg = `[Zod] Parsing failed for ${snapshot.ref.path} - ${errorDetail}`;

                // 같은 컬렉션·같은 필드 문제는 한 세션에 한 번만 보고한다(2026-11-29) — 문구에 문서 경로가 들어가
                // 문서마다 다른 오류로 묶였다. 재물 2,000건이 모두 같은 이유로 틀리면 오류 기록이 2,000개로 쪼개졌다.
                if (shouldReportZodIssue(snapshot.ref.path, firstError?.path ?? [])) {
                    captureError(new Error(errorMsg), {
                        context: 'zodConverter',
                        docId: snapshot.id,
                        path: snapshot.ref.path,
                        errors: parsed.error.format(),
                        rawData: data, // 오류 보고(errorReport)는 맥락값을 서버로 보내지 않는다 — 브라우저 콘솔용
                    });
                }
                // 틀린 맨 위 필드만 빼고 다시 검사한다(2026-11-29) — 통과하면 기본값·catch가 적용된 값을 돌려준다.
                // 예전에는 원본을 그대로 넘겨 예상 밖 타입이 화면까지 갔다. 필수 필드가 틀려 살릴 수 없으면 예전처럼 원본.
                const salvaged = salvageParse(schema, data, parsed.error.issues);
                if (salvaged) return { ...salvaged, id: snapshot.id } as z.infer<T> & { id: string };
                // 컨버터 제네릭 타입 에러를 피하기 위해 강제 캐스팅으로 돌려줍니다.
                return { ...data, id: snapshot.id } as unknown as z.infer<T> & { id: string };
            }
            return { ...parsed.data, id: snapshot.id } as z.infer<T> & { id: string };
        }
    };
}
