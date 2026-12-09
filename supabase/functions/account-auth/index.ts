import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const STUDENT_FIELDS = "id, student_name, username, email, mobile_number, class, section, school_id, is_active, trial_start_date, trial_end_date, is_trial_active, subscription_status, student_type, activation_status, auth_user_id";
const INSTITUTION_FIELDS = "id, institution_name, institution_type, contact_person, email, phone, city, state, is_active, expected_student_count, logo_url, address, created_at, updated_at, auth_user_id";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const fail = (message: string, status = 400, code?: string) => json({ error: message, code }, status);

// Existing institution passwords use salt:hash (SHA-256)
const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a));
async function sha(password: string, salt: Uint8Array) {
  const p = new TextEncoder().encode(password);
  const c = new Uint8Array(p.length + salt.length);
  c.set(p); c.set(salt, p.length);
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", c)));
}
async function hashInstitutionPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${b64(salt)}:${await sha(password, salt)}`;
}
async function verifyInstitutionPassword(password: string, stored: string) {
  const [salt, hash] = (stored || "").split(":");
  if (!salt || !hash) return false;
  try { return (await sha(password, Uint8Array.from(atob(salt), (ch) => ch.charCodeAt(0)))) === hash; } catch { return false; }
}

// Links a record to a sign-in account with the verified password; the browser then signs in itself.
async function ensureAuthUser(kind: "student" | "institution", recordId: string, existing: string | null, password: string) {
  const email = `${kind}-${recordId}@accounts.kodeintel.app`;
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing, { password });
    if (error) throw new Error(error.message);
    return email;
  }
  const { data, error } = await admin.auth.admin.createUser({
    email, email_confirm: true, password, app_metadata: { account_type: kind, record_id: recordId },
  });
  if (error || !data?.user) throw new Error(error?.message || "Could not prepare sign-in");
  await admin.from(kind === "student" ? "students" : "institution_accounts").update({ auth_user_id: data.user.id }).eq("id", recordId);
  return email;
}
async function callerId(req: Request) {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  return data?.user?.id ?? null;
}
async function callerInstitution(req: Request) {
  const uid = await callerId(req);
  if (!uid) return null;
  const { data } = await admin.from("institution_accounts").select("id").eq("auth_user_id", uid).eq("is_active", true).maybeSingle();
  return data?.id ?? null;
}
const strip = <T extends Record<string, unknown>>(r: T) => { const { auth_user_id: _a, password_hash: _p, ...rest } = r; return rest; };

const pw = z.string().min(1).max(128);
const mobile = z.string().regex(/^[0-9]{10}$/);
const optEmail = z.string().trim().email().max(255).optional().nullable().or(z.literal(""));
const newStudent = z.object({
  student_name: z.string().trim().min(1).max(100), class: z.string().trim().min(1).max(20),
  section: z.string().trim().max(20).optional().nullable(), mobile_number: mobile, email: optEmail,
});
const instType = z.enum(["school", "corporate", "coaching", "other"]);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("student_login"), mode: z.enum(["username", "mobile"]), identifier: z.string().trim().min(1).max(100), password: pw }),
  z.object({ action: z.literal("student_signup"), student_name: z.string().trim().min(1).max(100), email: optEmail, mobile_number: mobile, class: z.enum(["3","4","5","6","7","8","9","10"]), password: z.string().min(6).max(128) }),
  z.object({ action: z.literal("student_change_password"), new_password: z.string().min(6).max(128) }),
  z.object({ action: z.literal("institution_login"), email: z.string().trim().email().max(255), password: pw }),
  z.object({ action: z.literal("institution_signup"), institution_name: z.string().trim().min(1).max(200), institution_type: instType, contact_person: z.string().trim().min(1).max(100), email: z.string().trim().email().max(255), phone: z.string().trim().min(5).max(20), city: z.string().trim().min(1).max(100), state: z.string().trim().min(1).max(100), password: z.string().min(6).max(128), expected_student_count: z.number().int().min(0).max(1000000).optional(), address: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal("institution_update_profile"), updates: z.object({ institution_name: z.string().trim().min(1).max(200), institution_type: instType, contact_person: z.string().trim().min(1).max(100), phone: z.string().trim().min(5).max(20), city: z.string().trim().min(1).max(100), state: z.string().trim().min(1).max(100), address: z.string().trim().max(500), expected_student_count: z.number().int().min(0).max(1000000) }).partial() }),
  z.object({ action: z.literal("institution_create_students"), students: z.array(newStudent).min(1).max(500) }),
  z.object({ action: z.literal("institution_reset_student_password"), student_id: z.string().uuid() }),
]);

const makeCredentials = () => {
  const n = crypto.getRandomValues(new Uint32Array(2));
  return { username: `STU${(n[0] % 900000) + 100000}${(n[1] % 900) + 100}`, password: `Kode${(n[1] % 9000000) + 1000000}!` };
};
const weak = (m: string) => /password|weak|pwned|leak/i.test(m);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  let raw: unknown;
  try { raw = await req.json(); } catch { return fail("Invalid request"); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return fail("Please check the details you entered.", 400, "INVALID_INPUT");
  const body = parsed.data;

  try {
    switch (body.action) {
      case "student_login": {
        const badCreds = body.mode === "mobile" ? "Incorrect password. Please try again." : "Invalid username or password. Please check your credentials or contact your school admin.";
        let q = admin.from("students").select(STUDENT_FIELDS);
        q = body.mode === "username"
          ? q.eq("username", body.identifier).eq("student_type", "school_provided")
          : q.eq("mobile_number", body.identifier).eq("student_type", "individual");
        const { data: s } = await q.maybeSingle();
        if (!s) {
          return body.mode === "mobile"
            // This is an expected onboarding outcome, not a missing function or crash.
            ? json({ error: "You're not registered yet. Let's complete your signup!", code: "NOT_REGISTERED" })
            : fail(badCreds, 401, "INVALID_CREDENTIALS");
        }
        const { data: ok } = await admin.rpc("verify_student_password", { _student_id: s.id, _password: body.password });
        if (!ok) return fail(badCreds, 401, "INVALID_CREDENTIALS");
        if (body.mode === "username" && !s.is_active) return fail("Your account is inactive. Please contact your school admin.", 403, "INACTIVE");
        if (body.mode === "mobile") {
          const trial = s.is_trial_active && s.trial_end_date && new Date(s.trial_end_date) > new Date();
          if (!trial && !s.is_active) return fail("Your trial has expired. Please contact support to continue learning.", 403, "TRIAL_EXPIRED");
        }
        return json({ email: await ensureAuthUser("student", s.id, s.auth_user_id, body.password), student: strip(s) });
      }
      case "student_signup": {
        const { data: exists } = await admin.from("students").select("id").eq("mobile_number", body.mobile_number).eq("student_type", "individual").maybeSingle();
        if (exists) return fail("A student with this mobile number already exists. Please login instead.", 409, "EXISTS");
        const start = new Date(); const end = new Date(); end.setDate(end.getDate() + 7);
        const base = body.student_name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6) || "kid";
        const username = `${base}${body.mobile_number.slice(-4)}${crypto.getRandomValues(new Uint16Array(1))[0] % 100}`;
        const { data: s, error } = await admin.from("students").insert({
          student_name: body.student_name, email: body.email || null, mobile_number: body.mobile_number, class: body.class,
          username, temp_password: body.password, is_active: false, activation_status: "trial", is_trial_active: true,
          subscription_status: "trial", trial_start_date: start.toISOString(), trial_end_date: end.toISOString(), student_type: "individual",
        }).select(STUDENT_FIELDS).single();
        if (error || !s) return fail("Signup failed. Please try again.", 400);
        try {
          return json({ email: await ensureAuthUser("student", s.id, null, body.password), student: strip(s) });
        } catch (e) {
          await admin.from("students").delete().eq("id", s.id);
          const m = e instanceof Error ? e.message : "";
          return weak(m) ? fail("This password is too common or weak. Please choose another one.", 400, "WEAK_PASSWORD") : fail("Signup failed. Please try again.", 500);
        }
      }
      case "student_change_password": {
        const uid = await callerId(req);
        if (!uid) return fail("Please sign in again.", 401);
        const { data: s } = await admin.from("students").select("id").eq("auth_user_id", uid).maybeSingle();
        if (!s) return fail("Please sign in again.", 401);
        const { error } = await admin.auth.admin.updateUserById(uid, { password: body.new_password });
        if (error) return fail("Please choose a stronger password.", 400, "WEAK_PASSWORD");
        await admin.from("students").update({ temp_password: body.new_password }).eq("id", s.id);
        return json({ ok: true });
      }
      case "institution_login": {
        const { data: i } = await admin.from("institution_accounts").select(`${INSTITUTION_FIELDS}, password_hash`).eq("email", body.email.toLowerCase()).eq("is_active", true).maybeSingle();
        if (!i || !(await verifyInstitutionPassword(body.password, i.password_hash))) return fail("Invalid email or password", 401, "INVALID_CREDENTIALS");
        return json({ email: await ensureAuthUser("institution", i.id, i.auth_user_id, body.password), institution: strip(i) });
      }
      case "institution_signup": {
        const email = body.email.toLowerCase();
        const { data: exists } = await admin.from("institution_accounts").select("id").eq("email", email).maybeSingle();
        if (exists) return fail("An institution with this email already exists", 409, "EMAIL_EXISTS");
        const { data: i, error } = await admin.from("institution_accounts").insert({
          institution_name: body.institution_name, institution_type: body.institution_type, contact_person: body.contact_person,
          email, phone: body.phone, city: body.city, state: body.state, password_hash: await hashInstitutionPassword(body.password),
          expected_student_count: body.expected_student_count ?? 0, address: body.address || null,
        }).select(INSTITUTION_FIELDS).single();
        if (error || !i) return fail("Registration failed. Please try again.", 400);
        try {
          return json({ email: await ensureAuthUser("institution", i.id, null, body.password), institution: strip(i) });
        } catch (e) {
          await admin.from("institution_accounts").delete().eq("id", i.id);
          const m = e instanceof Error ? e.message : "";
          return weak(m) ? fail("This password is too common or weak. Please choose another one.", 400, "WEAK_PASSWORD") : fail("Registration failed. Please try again.", 500);
        }
      }
      case "institution_update_profile": {
        const instId = await callerInstitution(req);
        if (!instId) return fail("Please sign in again.", 401);
        const { error } = await admin.from("institution_accounts").update(body.updates).eq("id", instId);
        if (error) return fail("Update failed", 400);
        return json({ ok: true });
      }
      case "institution_create_students": {
        const instId = await callerInstitution(req);
        if (!instId) return fail("Please sign in again.", 401);
        const created: Record<string, unknown>[] = [];
        for (const st of body.students) {
          const cred = makeCredentials();
          const { data: s, error } = await admin.from("students").insert({
            student_name: st.student_name, class: st.class, section: st.section || null, mobile_number: st.mobile_number,
            email: st.email || null, username: cred.username, temp_password: cred.password, student_type: "school_provided", school_id: null,
          }).select("id, student_name, username, class, section, mobile_number").single();
          if (error || !s) continue;
          await admin.from("institution_students").insert({ institution_id: instId, student_id: s.id });
          created.push({ ...s, password: cred.password });
        }
        return json({ created });
      }
      case "institution_reset_student_password": {
        const instId = await callerInstitution(req);
        if (!instId) return fail("Please sign in again.", 401);
        const { data: link } = await admin.from("institution_students").select("id").eq("institution_id", instId).eq("student_id", body.student_id).maybeSingle();
        if (!link) return fail("Student not found", 404);
        const cred = makeCredentials();
        const { data: st } = await admin.from("students").select("auth_user_id").eq("id", body.student_id).single();
        if (st?.auth_user_id) await admin.auth.admin.updateUserById(st.auth_user_id, { password: cred.password });
        await admin.from("students").update({ temp_password: cred.password }).eq("id", body.student_id);
        return json({ password: cred.password });
      }
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (weak(m)) return fail("Your password needs updating for security. Please ask your admin to reset it.", 400, "WEAK_PASSWORD");
    console.error("account-auth error");
    return fail("Something went wrong. Please try again.", 500);
  }
});
