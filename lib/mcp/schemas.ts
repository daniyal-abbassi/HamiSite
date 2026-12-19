import { z } from "zod";
import type { JsonSchemaType } from "@modelcontextprotocol/server";
import { layoutJsonSchema } from "./layout-schema";
import { ApiError } from "@/lib/http";
import type { ApiErrorCode } from "@/types/api";

export const scopes = ["content:read", "content:draft", "media:upload", "content:publish", "content:restore", "customers:read", "customers:manage"] as const;
export type Scope = typeof scopes[number];
const dependencies: Partial<Record<Scope, Scope[]>> = {
  "content:draft": ["content:read"], "media:upload": ["content:read"],
  "content:publish": ["content:read"], "content:restore": ["content:read", "content:draft"],
  "customers:manage": ["customers:read"],
};
export const scopeList = z.array(z.enum(scopes)).min(1).max(scopes.length).superRefine((list, ctx) => {
  if (new Set(list).size !== list.length || list.some((scope) => dependencies[scope]?.some((required) => !list.includes(required)))) {
    ctx.addIssue({ code: "custom", message: "مجوزهای وابسته را نیز انتخاب کنید." });
  }
});
export const createGrantSchema = z.object({
  label: z.string().trim().min(1).max(80),
  scopes: scopeList.default(["content:read", "customers:read"]),
  expiresAt: z.string().datetime().optional(),
}).strict();
export const patchGrantSchema = z.object({
  scopes: scopeList.optional(), expiresAt: z.string().datetime().optional(), revoke: z.literal(true).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
export const uuid = z.string().uuid();
export const day = 86_400_000;

export function mcpError(status: number, code: ApiErrorCode, details?: unknown): ApiError {
  const messages: Partial<Record<ApiErrorCode, string>> = {
    AUTH_REQUIRED: "دسترسی معتبر لازم است.", FORBIDDEN: "مجوز این عملیات را ندارید.",
    NOT_FOUND: "یافت نشد.", CONFLICT: "اطلاعات تغییر کرده است؛ دوباره بارگذاری کنید.",
    VALIDATION_FAILED: "دادهٔ ورودی معتبر نیست.", SERVICE_UNAVAILABLE: "سرویس موقتاً در دسترس نیست.",
    RATE_LIMITED: "تعداد درخواست‌ها بیش از حد مجاز است.",
    OPERATION_ID_REUSED: "شناسهٔ عملیات قبلاً با ورودی دیگری استفاده شده است.",
    RESULT_EXPIRED: "نتیجهٔ عملیات منقضی شده است؛ وضعیت فعلی را بررسی کنید.",
    OPERATION_IN_PROGRESS: "نتیجهٔ عملیات هنوز قطعی نیست؛ همان شناسه را بررسی کنید.",
    UNSUPPORTED_CONTENT: "این محتوا از طریق دستیار قابل تغییر نیست.",
    PAYLOAD_TOO_LARGE: "حجم داده بیش از حد مجاز است.",
  };
  return new ApiError(status, messages[code] ?? "عملیات انجام نشد.", details, code === "VALIDATION_FAILED" ? "VALIDATION_ERROR" : code);
}

const integer = { type: "integer", minimum: 1, maximum: 2147483647 };
const key = { type: "string", const: "home" };
const operationId = { type: "string", format: "uuid", maxLength: 36 };
const expectedRev = { type: "integer", minimum: 0, maximum: 2147483647 };
const page = { type: "integer", minimum: 1, maximum: 1000000, default: 1 };
const pageSize = { type: "integer", minimum: 1, maximum: 100, default: 25 };
const data = layoutJsonSchema;
function tool(scope: Scope | null, description: string, properties: Record<string, unknown>, required: string[], mutation = false) {
  return { scope, description, mutation, schema: { type: "object" as const, properties, required, additionalProperties: false } as JsonSchemaType };
}
export const tools = {
  site_info: tool(null, "شناسهٔ وب‌سایت، محیط، مجوزها و محدودیت‌های محتوا را بخوانید.", {}, []),
  content_get: tool("content:read", "بخش‌های رشتهٔ JSON صفحه را به ترتیب بخوانید و پیش از ویرایش به هم متصل کنید.", { key, view: { enum: ["draft", "published"] }, cursor: { type: "string", maxLength: 2048 } }, ["key", "view"]),
  content_validate: tool("content:read", "پیش‌نویس را بدون ذخیره بررسی کنید.", { key, data, expectedRev, mode: { enum: ["save", "publish"] } }, ["key", "data", "expectedRev", "mode"]),
  content_save_draft: tool("content:draft", "پیش‌نویس کامل را با کنترل نسخه ذخیره کنید؛ منتشر نمی‌شود.", { key, data, expectedRev, operationId }, ["key", "data", "expectedRev", "operationId"], true),
  content_publish: tool("content:publish", "نسخهٔ مشخص پیش‌نویس را صریحاً روی وب‌سایت منتشر کنید.", { key, expectedRev, operationId, note: { type: "string", maxLength: 200 }, confirmEmpty: { const: true } }, ["key", "expectedRev", "operationId"], true),
  content_list_versions: tool("content:read", "نسخه‌های تاریخی قابل بازیابی را بخوانید.", { key }, ["key"]),
  content_restore_draft: tool("content:restore", "نسخهٔ تاریخی را فقط در پیش‌نویس بازیابی کنید؛ انتشار جداگانه است.", { key, versionId: integer, expectedRev, operationId }, ["key", "versionId", "expectedRev", "operationId"], true),
  media_list: tool("content:read", "رسانه‌های معتبر صفحه و بارگذاری‌های اخیر را بخوانید.", { page, pageSize }, []),
  media_upload: tool("media:upload", "رسانه را از بایت‌های base64 بارگذاری کنید؛ نشانی و مسیر فایل پذیرفته نیست.", {
    operationId, purpose: { enum: ["image", "video", "poster"] }, mimeType: { type: "string", maxLength: 100 },
    width: { type: "integer", minimum: 1, maximum: 10000 }, height: { type: "integer", minimum: 1, maximum: 10000 },
    dataBase64: { type: "string", minLength: 4, maxLength: Math.ceil(20 * 1024 * 1024 / 3) * 4 },
  }, ["operationId", "purpose", "mimeType", "width", "height", "dataBase64"], true),
  customers_list: tool("customers:read", "مشتری را با شناسه، نام یا شماره/ایمیل دقیق جستجو کنید؛ کارکنان حذف می‌شوند.", { id: integer, query: { type: "string", minLength: 1, maxLength: 100 }, page, pageSize }, []),
  customers_get: tool("customers:read", "فقط نمایهٔ مجاز مشتری را بخوانید.", { id: integer }, ["id"]),
  customers_set_active: tool("customers:manage", "فقط وضعیت فعال بودن مشتری مشخص را تغییر دهید؛ نقش و کارکنان قابل تغییر نیستند.", { id: integer, isActive: { type: "boolean" }, operationId }, ["id", "isActive", "operationId"], true),
  operations_get: tool(null, "نتیجهٔ قطعی یا در حال بررسی عملیات همین اتصال را با شناسهٔ قبلی بخوانید.", { operationId }, ["operationId"]),
} as const;
export type ToolName = keyof typeof tools;

export function successResult<T>(siteId: string, data: T, correlationId: string) {
  const structuredContent = { ok: true, siteId, data, correlationId };
  return { content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }], structuredContent };
}
