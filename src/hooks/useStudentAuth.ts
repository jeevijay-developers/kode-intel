import { useState, useEffect } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { callAccountAuth, type AccountAuthError } from "@/lib/accountAuth";

export interface Student {
  id: string;
  student_name: string;
  username: string;
  email: string | null;
  mobile_number: string;
  class: string;
  section: string | null;
  school_id: string | null;
  is_active: boolean;
  trial_start_date: string | null;
  trial_end_date: string | null;
  is_trial_active: boolean;
  subscription_status: string;
  student_type: string;
  activation_status: string;
}

const STUDENT_FIELDS =
  "id, student_name, username, email, mobile_number, class, section, school_id, is_active, trial_start_date, trial_end_date, is_trial_active, subscription_status, student_type, activation_status";

// Shared across hook instances so pages don't refetch the same record.
const cache = new Map<string, Promise<Student | null>>();
function loadStudent(userId: string) {
  if (!cache.has(userId)) {
    cache.set(
      userId,
      Promise.resolve(
        supabase.from("students").select(STUDENT_FIELDS).eq("auth_user_id", userId).maybeSingle(),
      ).then(({ data }) => (data as Student | null) ?? null),
    );
  }
  return cache.get(userId)!;
}

export function useStudentAuth() {
  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);

  const getTrialDaysRemaining = () => {
    if (!student?.trial_end_date) return 0;
    const diff = new Date(student.trial_end_date).getTime() - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  };

  const isTrialExpired = () => {
    if (!student?.trial_end_date) return false;
    return new Date(student.trial_end_date) < new Date();
  };

  useEffect(() => {
    // Old browser-saved logins are no longer trusted.
    localStorage.removeItem("student_session");
    let active = true;
    const apply = async (session: Session | null) => {
      const found = session?.user ? await loadStudent(session.user.id) : null;
      if (!active) return;
      setStudent(found);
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

  const finishSignIn = async (email: string, password: string, record: Student) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) return { error: { message: "Could not sign you in. Please try again." } as AccountAuthError };
    cache.set(data.user.id, Promise.resolve(record));
    setStudent(record);
    return { error: null };
  };

  const login = async (mode: "username" | "mobile", identifier: string, password: string) => {
    const { data, error } = await callAccountAuth<{ email: string; student: Student }>({
      action: "student_login", mode, identifier: identifier.trim(), password,
    });
    if (error || !data) return { error };
    return finishSignIn(data.email, password, data.student);
  };

  // School-provided students (username + password)
  const signIn = (username: string, password: string) => login("username", username, password);
  // Individual students (mobile + password)
  const signInWithMobile = (mobileNumber: string, password: string) => login("mobile", mobileNumber, password);

  const signUp = async (form: { student_name: string; email: string; mobile_number: string; class: string; password: string }) => {
    const { data, error } = await callAccountAuth<{ email: string; student: Student }>({ action: "student_signup", ...form });
    if (error || !data) return { error };
    return finishSignIn(data.email, form.password, data.student);
  };

  const updatePassword = async (newPassword: string) => {
    if (!student) return { error: { message: "Not logged in" } };
    const { error } = await callAccountAuth({ action: "student_change_password", new_password: newPassword });
    return { error };
  };

  const signOut = async () => {
    cache.clear();
    setStudent(null);
    await supabase.auth.signOut();
  };

  return {
    student,
    loading,
    signIn,
    signInWithMobile,
    signUp,
    updatePassword,
    signOut,
    getTrialDaysRemaining,
    isTrialExpired,
  };
}
