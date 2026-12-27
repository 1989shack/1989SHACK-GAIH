"use strict";

const express = require("express");
const path = require("path");
const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const nodemailer = require("nodemailer");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API = "/api/v1";
const PUBLIC_DIR = path.join(__dirname, "public");
const CONTROL_HOST = String(process.env.CONTROL_HOST || "control.1989shack.com").toLowerCase();
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "shack-4649d";
const APP_LOGIN_URL = process.env.APP_LOGIN_URL || "https://control.1989shack.com";

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; " +
    "script-src 'self' 'unsafe-inline' https://www.gstatic.com; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https:; font-src 'self' data:; " +
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; " +
    "frame-src https://1989shack.firebaseapp.com https://shack-4649d.firebaseapp.com");
  const origin = req.get("origin");
  if (origin) {
    const allowed = (process.env.CORS_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).host === req.get("host"); } catch (_) {}
    if (!sameOrigin && !allowed.includes(origin)) return res.status(403).json({ error: "Origin not allowed" });
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

const rateBuckets = new Map();
function rateLimit(limit, windowMs) {
  return (req, res, next) => {
    const key = String(req.ip || req.socket.remoteAddress || "unknown") + ":" + req.path;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now - bucket.startedAt >= windowMs) bucket = { startedAt: now, count: 0 };
    bucket.count += 1;
    rateBuckets.set(key, bucket);
    if (bucket.count > limit) {
      res.setHeader("Retry-After", String(Math.ceil((windowMs - (now - bucket.startedAt)) / 1000)));
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    if (rateBuckets.size > 5000) {
      for (const [k, value] of rateBuckets) if (now - value.startedAt >= windowMs) rateBuckets.delete(k);
    }
    next();
  };
}

let firebaseAuth = null;
try {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    const firebaseApp = getApps()[0] || initializeApp({
      credential: cert(serviceAccount),
      projectId: FIREBASE_PROJECT_ID,
    });
    firebaseAuth = getAuth(firebaseApp);
  }
} catch (error) {
  console.error("Firebase Admin initialization failed:", error.code || error.name || "unknown");
}

const hasFirebaseWebConfig = Boolean(process.env.FIREBASE_WEB_API_KEY && process.env.FIREBASE_APP_ID);
const hasSupabaseConfig = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

function requireFirebaseConfig(res) {
  if (!firebaseAuth) {
    res.status(503).json({ error: "Firebase Admin is not configured on the API." });
    return false;
  }
  return true;
}
function requireDatabaseConfig(res) {
  if (!hasSupabaseConfig) {
    res.status(503).json({ error: "The GAIHP identity database is not configured." });
    return false;
  }
  return true;
}

async function supabaseRequest(resource, options = {}) {
  if (!hasSupabaseConfig) throw new Error("Identity database is not configured");
  const base = process.env.SUPABASE_URL.replace(/\/+$/, "");
  const response = await fetch(base + "/rest/v1/" + resource, {
    method: options.method || "GET",
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: "Bearer " + process.env.SUPABASE_SERVICE_ROLE_KEY,
      Accept: "application/json",
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    console.error("Supabase request failed:", response.status, resource.split("?")[0]);
    throw new Error("Identity database request failed");
  }
  if (!text) return null;
  try { return JSON.parse(text); } catch (_) { return null; }
}

function roleLabel(roles) {
  if (roles.includes("admin")) return "Administrator";
  if (roles.includes("platform_operator")) return "Platform Operator";
  if (roles.includes("support")) return "Employee / Staff";
  if (roles.includes("ai_agent")) return "AI Agent";
  if (roles.includes("customer")) return "Customer";
  return "No application role";
}
async function readRoles(uid) {
  const rows = await supabaseRequest("user_roles?select=role,granted_at,granted_by&firebase_uid=eq." + encodeURIComponent(uid));
  return Array.isArray(rows) ? rows : [];
}
async function assignRole(uid, role, grantedBy) {
  const body = { firebase_uid: uid, role };
  if (grantedBy) body.granted_by = grantedBy;
  await supabaseRequest("user_roles?on_conflict=firebase_uid,role", {
    method: "POST",
    body,
    prefer: "resolution=merge-duplicates,return=representation",
  });
}
async function syncProfile(user) {
  await supabaseRequest("profiles?on_conflict=firebase_uid", {
    method: "POST",
    body: {
      firebase_uid: user.uid,
      email: user.email || null,
      display_name: user.displayName || null,
      avatar_url: user.photoURL || null,
      updated_at: new Date().toISOString(),
    },
    prefer: "resolution=merge-duplicates,return=minimal",
  });
}
async function ensureSupabaseClaim(user) {
  const claims = user.customClaims || {};
  if (claims.role === "authenticated") return false;
  await firebaseAuth.setCustomUserClaims(user.uid, { ...claims, role: "authenticated" });
  return true;
}
async function ensureDefaultCustomerRole(uid) {
  const roles = await readRoles(uid);
  if (roles.length === 0) {
    await assignRole(uid, "customer", null);
    return ["customer"];
  }
  return roles.map((entry) => entry.role);
}
function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
function requireFirebaseUser(req, res, next) {
  if (!requireFirebaseConfig(res)) return;
  const match = (req.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: "Sign in to continue." });
  asyncRoute(async () => {
    const decoded = await firebaseAuth.verifyIdToken(match[1], true);
    const user = await firebaseAuth.getUser(decoded.uid);
    if (user.disabled) return res.status(403).json({ error: "This account is disabled." });
    req.firebaseClaims = decoded;
    req.firebaseUser = user;
    next();
  })(req, res, next);
}
function requireVerifiedEmail(req, res, next) {
  if (req.firebaseUser && req.firebaseUser.emailVerified === true) return next();
  return res.status(403).json({ error: "Verify your email before using this operation." });
}
async function requireAdmin(req, res, next) {
  try {
    const roles = await readRoles(req.firebaseUser.uid);
    if (!roles.some((entry) => entry.role === "admin")) {
      return res.status(403).json({ error: "Administrator access is required." });
    }
    const hrRows = await supabaseRequest("hr_employees?select=employment_status&firebase_uid=eq." + encodeURIComponent(req.firebaseUser.uid) + "&limit=1");
    const hrEmployee = Array.isArray(hrRows) ? hrRows[0] : null;
    if (hrEmployee && hrEmployee.employment_status !== "active") {
      return res.status(403).json({ error: "Active employment status is required for administrator operations." });
    }
    req.applicationRoles = roles.map((entry) => entry.role);
    next();
  } catch (error) { next(error); }
}

app.get(API + "/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    configured: hasFirebaseWebConfig,
    bootstrapEnabled: Boolean(process.env.GAIHP_BOOTSTRAP_ADMIN_EMAIL),
    firebaseConfig: hasFirebaseWebConfig ? {
      apiKey: process.env.FIREBASE_WEB_API_KEY,
      authDomain: process.env.FIREBASE_AUTH_DOMAIN || FIREBASE_PROJECT_ID + ".firebaseapp.com",
      projectId: FIREBASE_PROJECT_ID,
      appId: process.env.FIREBASE_APP_ID,
      messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || undefined,
    } : null,
  });
});
app.get(API + "/health", (_req, res) => {
  res.json({
    status: "ok",
    firebaseAdminConfigured: Boolean(firebaseAuth),
    firebaseWebConfigured: hasFirebaseWebConfig,
    identityDatabaseConfigured: hasSupabaseConfig,
    invitationEmailConfigured: Boolean(process.env.SMTP_URL && process.env.INVITE_FROM),
  });
});

app.post(API + "/auth/signup", rateLimit(8, 15 * 60 * 1000), requireFirebaseUser, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const body = req.body || {};
  if (Object.keys(body).some((key) => key !== "displayName")) return res.status(400).json({ error: "Only a display name may be supplied." });
  if (body.displayName && String(body.displayName).trim().length > 120) return res.status(400).json({ error: "Display name is too long." });
  const changedClaims = await ensureSupabaseClaim(req.firebaseUser);
  const user = await firebaseAuth.getUser(req.firebaseUser.uid);
  await syncProfile(user);
  const roles = await ensureDefaultCustomerRole(user.uid);
  res.json({ ok: true, roles, refreshFirebaseToken: changedClaims, message: "Account profile is ready." });
}));

app.get(API + "/auth/session", requireFirebaseUser, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const changedClaims = await ensureSupabaseClaim(req.firebaseUser);
  const user = await firebaseAuth.getUser(req.firebaseUser.uid);
  await syncProfile(user);
  await ensureDefaultCustomerRole(user.uid);
  const hrIdentityRows = await supabaseRequest("hr_employees?select=employee_number,department_id,job_title_id,employment_status&firebase_uid=eq." + encodeURIComponent(user.uid) + "&limit=1");
  const hrIdentity = Array.isArray(hrIdentityRows) ? hrIdentityRows[0] || null : null;
  if (user.emailVerified && hrIdentity) {
    const pending = await supabaseRequest("hr_employee_invitations?select=id,employee_id,invited_by_firebase_uid&firebase_uid=eq." + encodeURIComponent(user.uid) + "&status=eq.sent&expires_at=gt." + encodeURIComponent(new Date().toISOString()) + "&limit=1");
    if (Array.isArray(pending) && pending[0]) {
      await supabaseRequest("hr_employee_invitations?id=eq." + encodeURIComponent(pending[0].id), { method:"PATCH", body:{status:"accepted",accepted_at:new Date().toISOString()} });
      await writeHRAudit(req, "hr.invitation", "employee.invitation_accepted", "hr_employee_invitations", pending[0].id, pending[0].employee_id, "success");
    }
    const employeeRows = await supabaseRequest("hr_employees?select=id,employment_status,start_date&firebase_uid=eq." + encodeURIComponent(user.uid) + "&limit=1");
    const employeeRecord = Array.isArray(employeeRows) ? employeeRows[0] : null;
    const startReached = !employeeRecord?.start_date || employeeRecord.start_date <= new Date().toISOString().slice(0,10);
    if (employeeRecord && employeeRecord.employment_status === "preboarding" && startReached) {
      await supabaseRequest("hr_employees?id=eq." + encodeURIComponent(employeeRecord.id), { method:"PATCH", body:{employment_status:"active",updated_by_firebase_uid:user.uid} });
      await supabaseRequest("hr_employee_employment_history", { method:"POST", body:{
        employee_id:employeeRecord.id, change_type:"status_changed", previous_status:"preboarding",
        new_status:"active", changed_by_firebase_uid:user.uid, reason:"Employee accepted invitation, verified work email and reached start date",
      }, prefer:"return=minimal" });
      hrIdentity.employment_status = "active";
    }
    const accepted = await supabaseRequest("hr_employee_invitations?select=id,invited_by_firebase_uid&firebase_uid=eq." + encodeURIComponent(user.uid) + "&status=eq.accepted&limit=1");
    if (accepted?.[0] && hrIdentity.employment_status === "active") {
      await assignRole(user.uid, "support", accepted[0].invited_by_firebase_uid || null);
    } else if (hrIdentity.employment_status !== "active") {
      await supabaseRequest("user_roles?firebase_uid=eq." + encodeURIComponent(user.uid) + "&role=eq.support", { method:"DELETE", prefer:"return=minimal" });
    }
  }
  const roles = await readRoles(user.uid);
  res.setHeader("Cache-Control", "no-store");
  res.json({
    authenticated: true,
    refreshFirebaseToken: changedClaims,
    user: {
      uid: user.uid,
      email: user.email || null,
      name: user.displayName || null,
      avatarUrl: user.photoURL || null,
      emailVerified: user.emailVerified === true,
      employeeId: hrIdentity?.employee_number || null,
      employmentStatus: hrIdentity?.employment_status || null,
      departmentId: hrIdentity?.department_id || null,
      jobTitleId: hrIdentity?.job_title_id || null,
      role: roleLabel(roles),
      roles,
      createdAt: user.metadata.creationTime || null,
      lastSignInAt: user.metadata.lastSignInTime || null,
    },
    permissions: roles,
  });
}));

app.post(API + "/auth/bootstrap-admin", rateLimit(3, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const allowedEmail = String(process.env.GAIHP_BOOTSTRAP_ADMIN_EMAIL || "").trim().toLowerCase();
  const actualEmail = String(req.firebaseUser.email || "").trim().toLowerCase();
  if (!allowedEmail || actualEmail !== allowedEmail) return res.status(403).json({ error: "This account is not eligible for initial setup." });
  const admins = await supabaseRequest("user_roles?select=firebase_uid&role=eq.admin&limit=1");
  if (Array.isArray(admins) && admins.length > 0) return res.status(409).json({ error: "An administrator is already configured." });
  await assignRole(req.firebaseUser.uid, "admin", req.firebaseUser.uid);
  await ensureSupabaseClaim(req.firebaseUser);
  res.status(201).json({ ok: true, role: "admin", message: "Initial administrator access has been assigned." });
}));

app.get(API + "/admin/users", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (_req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const profiles = await supabaseRequest("profiles?select=firebase_uid,email,display_name,avatar_url,created_at&order=created_at.desc&limit=200");
  const roleRows = await supabaseRequest("user_roles?select=firebase_uid,role&limit=1000");
  const hrRows = await supabaseRequest("hr_employees?select=firebase_uid,employee_number,department_id,job_title_id,employment_status&limit=1000");
  const rolesByUid = new Map();
  for (const entry of Array.isArray(roleRows) ? roleRows : []) {
    const list = rolesByUid.get(entry.firebase_uid) || [];
    list.push(entry.role);
    rolesByUid.set(entry.firebase_uid, list);
  }
  const hrByUid = new Map((Array.isArray(hrRows) ? hrRows : []).filter((entry) => entry.firebase_uid).map((entry) => [entry.firebase_uid, entry]));
  const users = await Promise.all((Array.isArray(profiles) ? profiles : []).map(async (profile) => {
    const roles = rolesByUid.get(profile.firebase_uid) || [];
    let status = "unknown";
    let emailVerified = false;
    try {
      const firebaseUser = await firebaseAuth.getUser(profile.firebase_uid);
      status = firebaseUser.disabled ? "disabled" : "active";
      emailVerified = firebaseUser.emailVerified === true;
    } catch (_) { status = "identity unavailable"; }
    const hr = hrByUid.get(profile.firebase_uid) || null;
    return {
      uid: profile.firebase_uid,
      employeeId: hr?.employee_number || null,
      employmentStatus: hr?.employment_status || null,
      departmentId: hr?.department_id || null,
      jobTitleId: hr?.job_title_id || null,
      name: profile.display_name,
      email: profile.email,
      roles,
      role: roleLabel(roles),
      status,
      emailVerified,
      avatarUrl: profile.avatar_url,
      createdAt: profile.created_at,
    };
  }));
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: users });
}));

app.post(API + "/admin/staff-invitations", requireFirebaseUser, requireVerifiedEmail, requireAdmin, (_req, res) => {
  res.status(410).json({ error: "Use the HR employee register to create an employee identity and send an invitation." });
});

async function getHREmployeeById(id) {
  const rows = await supabaseRequest("hr_employees?select=*&id=eq." + encodeURIComponent(id) + "&limit=1");
  return Array.isArray(rows) ? rows[0] || null : null;
}
async function writeHRAudit(req, eventType, action, resourceType, resourceId, subjectEmployeeId, outcome = "success", metadata = {}) {
  await supabaseRequest("hr_security_audit_log", {
    method: "POST",
    body: {
      actor_firebase_uid: req.firebaseUser?.uid || null,
      subject_employee_id: subjectEmployeeId || null,
      event_type: eventType,
      action,
      resource_type: resourceType || null,
      resource_id: resourceId || null,
      outcome,
      request_id: req.get("x-request-id") || null,
      ip_address: req.ip || null,
      user_agent: String(req.get("user-agent") || "").slice(0, 500) || null,
      metadata,
    },
    prefer: "return=minimal",
  });
}
function requireUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

app.get(API + "/admin/hr/departments", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (_req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const items = await supabaseRequest("hr_departments?select=id,department_code,name,parent_department_id,is_active&order=name.asc");
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: Array.isArray(items) ? items : [] });
}));

app.post(API + "/admin/hr/departments", rateLimit(20, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const body = req.body || {};
  const departmentCode = String(body.departmentCode || "").trim().toUpperCase();
  const name = String(body.name || "").trim();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(departmentCode) || name.length < 2 || name.length > 120) {
    return res.status(400).json({ error: "Enter a valid department code and name." });
  }
  const rows = await supabaseRequest("hr_departments", { method: "POST", body: {
    department_code: departmentCode, name, created_by_firebase_uid: req.firebaseUser.uid,
  }});
  res.status(201).json({ item: Array.isArray(rows) ? rows[0] : null });
}));

app.get(API + "/admin/hr/job-titles", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (_req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const items = await supabaseRequest("hr_job_titles?select=id,title_code,title,department_id,job_grade,is_active&order=title.asc");
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: Array.isArray(items) ? items : [] });
}));

app.post(API + "/admin/hr/job-titles", rateLimit(20, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const body = req.body || {};
  const titleCode = String(body.titleCode || "").trim().toUpperCase();
  const title = String(body.title || "").trim();
  const departmentId = body.departmentId ? String(body.departmentId) : null;
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(titleCode) || title.length < 2 || title.length > 120 || (departmentId && !requireUuid(departmentId))) {
    return res.status(400).json({ error: "Enter a valid title code, title and optional department." });
  }
  const rows = await supabaseRequest("hr_job_titles", { method: "POST", body: {
    title_code: titleCode, title, department_id: departmentId, created_by_firebase_uid: req.firebaseUser.uid,
  }});
  res.status(201).json({ item: Array.isArray(rows) ? rows[0] : null });
}));

app.get(API + "/admin/hr/employees", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (_req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const items = await supabaseRequest("hr_employees?select=id,employee_number,firebase_uid,work_email,legal_first_name,middle_name,legal_last_name,preferred_name,department_id,job_title_id,manager_employee_id,employment_status,employment_type,start_date,end_date,work_location,timezone,created_at,updated_at&order=created_at.desc&limit=500");
  const [departments, titles] = await Promise.all([
    supabaseRequest("hr_departments?select=id,name"),
    supabaseRequest("hr_job_titles?select=id,title"),
  ]);
  const departmentNames = new Map((departments || []).map((v) => [v.id, v.name]));
  const titleNames = new Map((titles || []).map((v) => [v.id, v.title]));
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: (items || []).map((employee) => ({
    ...employee,
    department_name: departmentNames.get(employee.department_id) || null,
    job_title: titleNames.get(employee.job_title_id) || null,
  })) });
}));

app.post(API + "/admin/hr/employees", rateLimit(30, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const body = req.body || {};
  const first = String(body.legalFirstName || "").trim();
  const last = String(body.legalLastName || "").trim();
  const email = String(body.workEmail || "").trim().toLowerCase();
  const type = String(body.employmentType || "permanent");
  const departmentId = body.departmentId ? String(body.departmentId) : null;
  const jobTitleId = body.jobTitleId ? String(body.jobTitleId) : null;
  if (!first || first.length > 100 || !last || last.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !["permanent","fixed_term","contractor","intern","part_time","temporary"].includes(type) ||
      (departmentId && !requireUuid(departmentId)) || (jobTitleId && !requireUuid(jobTitleId))) {
    return res.status(400).json({ error: "Check the employee name, work email, employment type, department and job title." });
  }
  const rows = await supabaseRequest("hr_employees", { method: "POST", body: {
    work_email: email,
    legal_first_name: first,
    middle_name: String(body.middleName || "").trim() || null,
    legal_last_name: last,
    preferred_name: String(body.preferredName || "").trim() || null,
    department_id: departmentId,
    job_title_id: jobTitleId,
    employment_type: type,
    employment_status: "preboarding",
    start_date: body.startDate || null,
    work_location: String(body.workLocation || "").trim() || null,
    created_by_firebase_uid: req.firebaseUser.uid,
    updated_by_firebase_uid: req.firebaseUser.uid,
  }});
  const employee = Array.isArray(rows) ? rows[0] : null;
  if (!employee) throw new Error("Employee record was not returned by the database.");
  await supabaseRequest("hr_employee_employment_history", { method: "POST", body: {
    employee_id: employee.id,
    change_type: "created",
    new_department_id: departmentId,
    new_job_title_id: jobTitleId,
    new_status: "preboarding",
    changed_by_firebase_uid: req.firebaseUser.uid,
    reason: "HR employee record created",
  }, prefer: "return=minimal" });
  await writeHRAudit(req, "hr.employee", "employee.created", "hr_employees", employee.id, employee.id, "success", { employee_number: employee.employee_number });
  res.status(201).json({ item: employee });
}));

app.patch(API + "/admin/hr/employees/:id", rateLimit(30, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const id = String(req.params.id || "");
  if (!requireUuid(id)) return res.status(400).json({ error: "Invalid employee record ID." });
  const before = await getHREmployeeById(id);
  if (!before) return res.status(404).json({ error: "Employee record not found." });
  const input = req.body || {};
  const mapping = {
    departmentId: "department_id", jobTitleId: "job_title_id", managerEmployeeId: "manager_employee_id",
    employmentStatus: "employment_status", employmentType: "employment_type", startDate: "start_date",
    endDate: "end_date", workLocation: "work_location", timezone: "timezone", preferredName: "preferred_name",
  };
  const patch = {};
  for (const [key, column] of Object.entries(mapping)) if (Object.prototype.hasOwnProperty.call(input, key)) patch[column] = input[key] || null;
  if (Object.keys(patch).length === 0) return res.status(400).json({ error: "No supported HR fields were supplied." });
  if (patch.employment_status && !["preboarding","active","on_leave","suspended","terminated","retired","contract_ended"].includes(patch.employment_status)) return res.status(400).json({ error: "Invalid employment status." });
  if (patch.employment_type && !["permanent","fixed_term","contractor","intern","part_time","temporary"].includes(patch.employment_type)) return res.status(400).json({ error: "Invalid employment type." });
  for (const key of ["department_id","job_title_id","manager_employee_id"]) if (patch[key] && !requireUuid(patch[key])) return res.status(400).json({ error: "Invalid related record ID." });
  patch.updated_by_firebase_uid = req.firebaseUser.uid;
  const rows = await supabaseRequest("hr_employees?id=eq." + encodeURIComponent(id), { method: "PATCH", body: patch });
  const after = Array.isArray(rows) ? rows[0] : await getHREmployeeById(id);
  const changes = [
    ["department_id","department_changed","previous_department_id","new_department_id"],
    ["job_title_id","job_title_changed","previous_job_title_id","new_job_title_id"],
    ["employment_status","status_changed","previous_status","new_status"],
    ["manager_employee_id","manager_changed","previous_manager_employee_id","new_manager_employee_id"],
  ];
  for (const [field, type, oldField, newField] of changes) {
    if (Object.prototype.hasOwnProperty.call(patch, field) && before[field] !== (after || {})[field]) {
      const history = { employee_id:id, change_type:type, changed_by_firebase_uid:req.firebaseUser.uid, reason:String(input.reason || "").slice(0,1000) || null };
      history[oldField] = before[field] || null;
      history[newField] = (after || {})[field] || null;
      await supabaseRequest("hr_employee_employment_history", { method:"POST", body:history, prefer:"return=minimal" });
    }
  }
  await writeHRAudit(req, "hr.employee", "employee.updated", "hr_employees", id, id, "success", { changed_fields:Object.keys(patch).filter((key)=>key!=="updated_by_firebase_uid") });
  res.json({ item: after || null });
}));

app.get(API + "/admin/hr/employees/:id/history", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  if (!requireUuid(req.params.id)) return res.status(400).json({ error: "Invalid employee record ID." });
  const employee = await getHREmployeeById(req.params.id);
  if (!employee) return res.status(404).json({ error: "Employee record not found." });
  const items = await supabaseRequest("hr_employee_employment_history?select=id,employee_id,effective_at,change_type,previous_department_id,new_department_id,previous_job_title_id,new_job_title_id,previous_status,new_status,previous_manager_employee_id,new_manager_employee_id,reason,changed_by_firebase_uid&employee_id=eq." + encodeURIComponent(req.params.id) + "&order=effective_at.desc&limit=200");
  res.setHeader("Cache-Control", "no-store");
  res.json({ items:Array.isArray(items) ? items : [] });
}));

app.get(API + "/admin/hr/invitations", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  let items = await supabaseRequest("hr_employee_invitations?select=id,employee_id,email,firebase_uid,requested_role,status,invited_by_firebase_uid,sent_at,accepted_at,expires_at,revoked_at,created_at&order=created_at.desc&limit=200");
  const now = Date.now();
  for (const invite of Array.isArray(items) ? items : []) {
    if (["pending","sent"].includes(invite.status) && new Date(invite.expires_at).getTime() <= now) {
      await supabaseRequest("hr_employee_invitations?id=eq." + encodeURIComponent(invite.id), { method:"PATCH", body:{status:"expired"} });
      if (invite.firebase_uid) {
        await supabaseRequest("user_roles?firebase_uid=eq." + encodeURIComponent(invite.firebase_uid) + "&role=eq.support", { method:"DELETE", prefer:"return=minimal" });
        await supabaseRequest("hr_employees?id=eq." + encodeURIComponent(invite.employee_id), { method:"PATCH", body:{firebase_uid:null,updated_by_firebase_uid:req.firebaseUser.uid} });
      }
      await writeHRAudit(req, "hr.invitation", "employee.invitation_expired", "hr_employee_invitations", invite.id, invite.employee_id, "success");
      invite.status = "expired";
    }
  }
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: Array.isArray(items) ? items : [] });
}));

app.get(API + "/admin/hr/audit", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (_req, res) => {
  if (!requireDatabaseConfig(res)) return;
  const items = await supabaseRequest("hr_security_audit_log?select=id,occurred_at,actor_firebase_uid,subject_employee_id,event_type,action,resource_type,resource_id,outcome,request_id,ip_address,metadata&order=occurred_at.desc&limit=200");
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: Array.isArray(items) ? items : [] });
}));

app.post(API + "/admin/hr/invitations/:id/revoke", requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  if (!requireUuid(req.params.id)) return res.status(400).json({ error: "Invalid invitation ID." });
  const rows = await supabaseRequest("hr_employee_invitations?select=id,employee_id,firebase_uid,status&id=eq." + encodeURIComponent(req.params.id) + "&limit=1");
  const invitation = Array.isArray(rows) ? rows[0] : null;
  if (!invitation) return res.status(404).json({ error: "Invitation not found." });
  if (!["pending","sent"].includes(invitation.status)) return res.status(409).json({ error: "Only pending or sent invitations can be revoked." });
  await supabaseRequest("hr_employee_invitations?id=eq." + encodeURIComponent(invitation.id), { method:"PATCH", body:{status:"revoked",revoked_at:new Date().toISOString()} });
  if (invitation.firebase_uid) {
    await supabaseRequest("user_roles?firebase_uid=eq." + encodeURIComponent(invitation.firebase_uid) + "&role=eq.support", { method:"DELETE", prefer:"return=minimal" });
    await supabaseRequest("hr_employees?id=eq." + encodeURIComponent(invitation.employee_id), { method:"PATCH", body:{firebase_uid:null,updated_by_firebase_uid:req.firebaseUser.uid} });
  }
  await writeHRAudit(req, "hr.invitation", "employee.invitation_revoked", "hr_employee_invitations", invitation.id, invitation.employee_id, "success");
  res.json({ ok:true, invitationId:invitation.id, status:"revoked" });
}));

app.post(API + "/admin/hr/employees/:id/invite", rateLimit(10, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  if (!process.env.SMTP_URL || !process.env.INVITE_FROM) return res.status(503).json({ error: "Staff invitation email is not configured." });
  const employee = await getHREmployeeById(req.params.id);
  if (!employee) return res.status(404).json({ error: "Employee record not found." });
  if (employee.firebase_uid) return res.status(409).json({ error: "This employee already has a linked login identity." });
  if (employee.employment_status !== "preboarding") return res.status(409).json({ error: "Only preboarding employees can be invited." });
  const email = String(employee.work_email || "").trim().toLowerCase();
  let invitee;
  let created = false;
  try { invitee = await firebaseAuth.getUserByEmail(email); }
  catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    invitee = await firebaseAuth.createUser({ email, displayName: [employee.preferred_name || employee.legal_first_name, employee.legal_last_name].filter(Boolean).join(" "), emailVerified:false, disabled:false });
    created = true;
  }
  if (invitee.disabled) return res.status(409).json({ error: "This Firebase account is disabled. Reactivate it before inviting." });
  const existingRoles = await readRoles(invitee.uid);
  if (existingRoles.some((entry) => ["admin","support","platform_operator"].includes(entry.role))) {
    return res.status(409).json({ error: "This account already has employee or administrator access." });
  }
  const changedClaims = await ensureSupabaseClaim(invitee);
  const updated = await firebaseAuth.getUser(invitee.uid);
  await syncProfile({ uid:updated.uid, email:updated.email, displayName:updated.displayName || employee.preferred_name || employee.legal_first_name, photoURL:updated.photoURL });
  const invitations = await supabaseRequest("hr_employee_invitations", { method:"POST", body:{
    employee_id:employee.id, email, firebase_uid:invitee.uid, requested_role:"support",
    status:"pending", invited_by_firebase_uid:req.firebaseUser.uid,
  }});
  const invitation = Array.isArray(invitations) ? invitations[0] : null;
  try {
    const actionCodeSettings = { url:APP_LOGIN_URL, handleCodeInApp:false };
    const resetLink = created ? await firebaseAuth.generatePasswordResetLink(email, actionCodeSettings) : null;
    const verifyLink = updated.emailVerified ? null : await firebaseAuth.generateEmailVerificationLink(email, actionCodeSettings);
    const transporter = nodemailer.createTransport(process.env.SMTP_URL);
    const lines = [
      "Hello " + (employee.preferred_name || employee.legal_first_name) + ",",
      "",
      "You have been invited to join 1989SHACK as an employee.",
      "Permanent employee number: " + employee.employee_number,
      created ? "Set your account password: " + resetLink : "Sign in at " + APP_LOGIN_URL + " using your existing account password.",
      verifyLink ? "Verify your work email: " + verifyLink : null,
      "",
      "Your employee access is assigned by 1989SHACK administrators. Never share your password or verification link.",
      "",
      "1989SHACK · GAIHP Control",
    ].filter(Boolean);
    await transporter.sendMail({ from:process.env.INVITE_FROM, to:email, subject:"Your 1989SHACK employee invitation", text:lines.join("\n") });
    await supabaseRequest("hr_employee_invitations?id=eq." + encodeURIComponent(invitation.id), { method:"PATCH", body:{status:"sent",sent_at:new Date().toISOString()} });
    await supabaseRequest("hr_employees?id=eq." + encodeURIComponent(employee.id), { method:"PATCH", body:{firebase_uid:invitee.uid,updated_by_firebase_uid:req.firebaseUser.uid} });
    await writeHRAudit(req, "hr.invitation", "employee.invitation_sent", "hr_employee_invitations", invitation.id, employee.id, "success", { employee_number:employee.employee_number, requested_role:"support" });
    return res.status(201).json({ ok:true, invitationId:invitation.id, employeeNumber:employee.employee_number, invitationSent:true, role:"support", roleActivation:"after_email_verification", refreshFirebaseToken:changedClaims });
  } catch (error) {
    await supabaseRequest("hr_employee_invitations?id=eq." + encodeURIComponent(invitation.id), { method:"PATCH", body:{status:"failed",failure_reason:"Invitation delivery or provisioning failed"} });
    await writeHRAudit(req, "hr.invitation", "employee.invitation_failed", "hr_employee_invitations", invitation.id, employee.id, "failure", { employee_number:employee.employee_number });
    throw error;
  }
}));

app.get("/api/health", (_req, res) => res.json({ status: "ok", app: "1989SHACK-GAIH" }));
app.get("/control", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "control", "index.html")));
app.get("/control/", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "control", "index.html")));
app.get("/", (req, res) => {
  if (String(req.hostname || "").toLowerCase() === CONTROL_HOST) {
    return res.sendFile(path.join(PUBLIC_DIR, "control", "index.html"));
  }
  return res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});
app.use(express.static(PUBLIC_DIR, { index: false, maxAge: "1h" }));

app.use((error, _req, res, _next) => {
  console.error("GAIHP API error:", error && (error.code || error.name) || "unknown");
  if (res.headersSent) return;
  if (error && String(error.code || "").startsWith("auth/")) {
    return res.status(401).json({ error: "Firebase authentication failed. Please sign in again." });
  }
  res.status(500).json({ error: "The operation could not be completed." });
});

if (require.main === module) {
  app.listen(PORT, () => console.log("1989SHACK GAIHP service listening on port " + PORT));
}
module.exports = app;
