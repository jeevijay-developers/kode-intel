import { useState, useEffect } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { callAccountAuth, type AccountAuthError } from "@/lib/accountAuth";

export interface Institution {
  id: string;
  institution_name: string;
  institution_type: string;
  contact_person: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  is_active: boolean;
  expected_student_count: number;
  logo_url?: string;
  address?: string;
  created_at: string;
  updated_at: string;
}

async function loadInstitution(): Promise<Institution | null> {
  const { data } = await supabase.rpc("get_my_institution");
  const row = Array.isArray(data) ? data[0] : null;
  return row ? ({ ...row, expected_student_count: row.expected_student_count || 0 } as Institution) : null;
}

export function useInstitutionAuth() {
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Old browser-saved logins are no longer trusted.
    localStorage.removeItem("institutionSession");
    let active = true;
    const apply = async (session: Session | null) => {
      const found = session?.user ? await loadInstitution() : null;
      if (!active) return;
      setInstitution(found);
      setLoading(false);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => apply(session), 0);
    });
    supabase.auth.getSession().then(({ data: { session } }) => apply(session));
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const finishSignIn = async (email: string, password: string, record: Institution): Promise<{ error: AccountAuthError | null }> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: { message: "Could not sign you in. Please try again." } };
    setInstitution({ ...record, expected_student_count: record.expected_student_count || 0 });
    return { error: null };
  };

  const signIn = async (email: string, password: string): Promise<{ error: AccountAuthError | null }> => {
    const { data, error } = await callAccountAuth<{ email: string; institution: Institution }>({
      action: "institution_login", email: email.toLowerCase().trim(), password,
    });
    if (error || !data) return { error };
    return finishSignIn(data.email, password, data.institution);
  };

  const signUp = async (form: {
    institution_name: string;
    institution_type: string;
    contact_person: string;
    email: string;
    phone: string;
    city: string;
    state: string;
    password: string;
    expected_student_count?: number;
    address?: string;
  }): Promise<{ error: AccountAuthError | null }> => {
    const { data, error } = await callAccountAuth<{ email: string; institution: Institution }>({
      action: "institution_signup", ...form, email: form.email.toLowerCase().trim(),
    });
    if (error || !data) return { error };
    return finishSignIn(data.email, form.password, data.institution);
  };

  const signOut = async () => {
    setInstitution(null);
    await supabase.auth.signOut();
  };

  const updateProfile = async (updates: Partial<Institution>): Promise<{ error: AccountAuthError | null }> => {
    if (!institution) return { error: { message: "Not logged in" } };
    const allowed = ["institution_name", "institution_type", "contact_person", "phone", "city", "state", "address", "expected_student_count"] as const;
    const clean: Record<string, unknown> = {};
    for (const k of allowed) if (updates[k] !== undefined) clean[k] = updates[k];
    const { error } = await callAccountAuth({ action: "institution_update_profile", updates: clean });
    if (error) return { error };
    setInstitution({ ...institution, ...clean } as Institution);
    return { error: null };
  };

  return { institution, loading, signIn, signUp, signOut, updateProfile };
}
