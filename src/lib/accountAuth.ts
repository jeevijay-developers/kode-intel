import { supabase } from "@/integrations/supabase/client";
import { getAccountAuthError, type AccountAuthError } from "./accountAuthResult";
export type { AccountAuthError } from "./accountAuthResult";

/** Calls the account-auth backend function and returns its JSON or a readable error. */
export async function callAccountAuth<T = Record<string, unknown>>(
  body: Record<string, unknown>,
): Promise<{ data: T | null; error: AccountAuthError | null }> {
  const { data, error } = await supabase.functions.invoke("account-auth", { body });
  if (error) {
    let message = "Something went wrong. Please try again.";
    let code: string | undefined;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const parsed = await ctx.json();
        if (parsed?.error) message = parsed.error;
        code = parsed?.code;
      } catch {
        // keep default message
      }
    }
    return { data: null, error: { message, code } };
  }
  const accountError = getAccountAuthError(data);
  if (accountError) return { data: null, error: accountError };
  return { data: data as T, error: null };
}
