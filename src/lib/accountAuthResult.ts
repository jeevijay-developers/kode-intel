export interface AccountAuthError {
  message: string;
  code?: string;
}

/** Expected account outcomes can arrive in successful HTTP responses. */
export function getAccountAuthError(data: unknown): AccountAuthError | null {
  if (typeof data !== "object" || data === null || !("error" in data)) return null;
  if (typeof data.error !== "string") return null;
  return {
    message: data.error,
    code: "code" in data && typeof data.code === "string" ? data.code : undefined,
  };
}