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

function employeeIdFor(uid) {
  return "1989-EMP-" + String(uid || "").toUpperCase();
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
  const roles = await ensureDefaultCustomerRole(user.uid);
  const employee = roles.some((role) => ["support", "admin", "platform_operator"].includes(role));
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
      employeeId: employee ? employeeIdFor(user.uid) : null,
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
  const rolesByUid = new Map();
  for (const entry of Array.isArray(roleRows) ? roleRows : []) {
    const list = rolesByUid.get(entry.firebase_uid) || [];
    list.push(entry.role);
    rolesByUid.set(entry.firebase_uid, list);
  }
  const users = await Promise.all((Array.isArray(profiles) ? profiles : []).map(async (profile) => {
    const roles = rolesByUid.get(profile.firebase_uid) || [];
    let status = "unknown";
    let emailVerified = false;
    try {
      const firebaseUser = await firebaseAuth.getUser(profile.firebase_uid);
      status = firebaseUser.disabled ? "disabled" : "active";
      emailVerified = firebaseUser.emailVerified === true;
    } catch (_) { status = "identity unavailable"; }
    const employee = roles.some((role) => ["support", "admin", "platform_operator"].includes(role));
    return {
      uid: profile.firebase_uid,
      employeeId: employee ? employeeIdFor(profile.firebase_uid) : null,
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

app.post(API + "/admin/staff-invitations", rateLimit(10, 60 * 60 * 1000), requireFirebaseUser, requireVerifiedEmail, requireAdmin, asyncRoute(async (req, res) => {
  if (!requireDatabaseConfig(res)) return;
  if (!process.env.SMTP_URL || !process.env.INVITE_FROM) return res.status(503).json({ error: "Staff invitation email is not configured." });
  const email = String((req.body || {}).email || "").trim().toLowerCase();
  const displayName = String((req.body || {}).displayName || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: "Enter a valid employee email address." });
  if (!displayName || displayName.length > 120) return res.status(400).json({ error: "Enter the employee's full name." });

  let invitee;
  let created = false;
  try { invitee = await firebaseAuth.getUserByEmail(email); }
  catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    invitee = await firebaseAuth.createUser({ email, displayName, emailVerified: false, disabled: false });
    created = true;
  }
  if (invitee.disabled) {
    return res.status(409).json({ error: "This Firebase account is disabled. Reactivate it before sending an invitation." });
  }
  if ((await readRoles(invitee.uid)).some((entry) => entry.role === "admin")) {
    return res.status(409).json({ error: "This account already has administrator access." });
  }

  const changedClaims = await ensureSupabaseClaim(invitee);
  const updated = await firebaseAuth.getUser(invitee.uid);
  await syncProfile({ uid: updated.uid, email: updated.email, displayName: updated.displayName || displayName, photoURL: updated.photoURL });

  const actionCodeSettings = { url: APP_LOGIN_URL, handleCodeInApp: false };
  const resetLink = created ? await firebaseAuth.generatePasswordResetLink(email, actionCodeSettings) : null;
  const verifyLink = updated.emailVerified ? null : await firebaseAuth.generateEmailVerificationLink(email, actionCodeSettings);
  const transporter = nodemailer.createTransport(process.env.SMTP_URL);
  const lines = [
    "Hello " + displayName + ",",
    "",
    "You have been invited to join 1989SHACK as an employee.",
    created ? "Set your account password: " + resetLink : "Sign in at " + APP_LOGIN_URL + " using your existing account password.",
    verifyLink ? "Verify your work email: " + verifyLink : null,
    "",
    "Your employee access is assigned by 1989SHACK administrators. Never share your password or verification link.",
    "",
    "1989SHACK · GAIHP Control",
  ].filter(Boolean);
  await transporter.sendMail({
    from: process.env.INVITE_FROM,
    to: email,
    subject: "Your 1989SHACK employee invitation",
    text: lines.join("\n"),
  });
  await assignRole(invitee.uid, "support", req.firebaseUser.uid);
  res.json({
    ok: true,
    invitedUid: invitee.uid,
    employeeId: employeeIdFor(invitee.uid),
    role: "support",
    invitationSent: true,
    refreshFirebaseToken: changedClaims,
  });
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
