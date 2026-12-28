# Authentication & Authorization

## Overview

VerifyWise implements a JWT-based authentication system with refresh token rotation, role-based access control (RBAC), and multi-tenant security. The system uses separate secrets for access and refresh tokens, with refresh tokens stored in HTTP-only cookies for XSS protection.

## Authentication Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            LOGIN FLOW                                        │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  1. User submits credentials                                                │
│         │                                                                   │
│         ▼                                                                   │
│  2. POST /api/users/login                                                   │
│         │                                                                   │
│         ▼                                                                   │
│  3. Validate credentials                                                    │
│     ├── Fetch user by email                                                 │
│     ├── Verify password (bcrypt)                                            │
│     └── Update last_login timestamp                                         │
│         │                                                                   │
│         ▼                                                                   │
│  4. Generate tokens                                                         │
│     ├── Access token (1 hour, JWT_SECRET)                                   │
│     └── Refresh token (30 days, REFRESH_TOKEN_SECRET)                       │
│         │                                                                   │
│         ▼                                                                   │
│  5. Set access_token and refresh_token in HTTP-only cookies (+ csrfToken)    │
│         │                                                                   │
│         ▼                                                                   │
│  6. Return user metadata (SPA reads claims via GET /api/v1/auth/session)    │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                         AUTHENTICATED REQUEST FLOW                           │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  1. Browser sends httpOnly access_token cookie + x-csrf-token header         │
│     (API/MCP clients may still send Authorization: Bearer <token>)           │
│         │                                                                   │
│         ▼                                                                   │
│  2. authMiddleware validates:                                               │
│     ├── JWT signature (HMAC-SHA256)                                         │
│     ├── Token expiration                                                    │
│     ├── Payload structure (id, roleName)                                    │
│     ├── Organization membership                                             │
│     ├── Role consistency (matches database)                                 │
│     └── Attach organizationId to request                                    │
│         │                                                                   │
│         ▼                                                                   │
│  3. Attach context to request:                                              │
│     req.userId, req.role, req.tenantId, req.organizationId                  │
│         │                                                                   │
│         ▼                                                                   │
│  4. contextMiddleware stores in AsyncLocalStorage                           │
│         │                                                                   │
│         ▼                                                                   │
│  5. Controller handles request with tenant context                          │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                         TOKEN REFRESH FLOW                                   │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  1. Access token expires (after 1 hour)                                     │
│         │                                                                   │
│         ▼                                                                   │
│  2. POST /api/users/refresh-token                                           │
│     (refresh token sent automatically via cookie)                           │
│         │                                                                   │
│         ▼                                                                   │
│  3. Validate refresh token                                                  │
│     ├── Verify signature (REFRESH_TOKEN_SECRET)                             │
│     └── Check expiration                                                    │
│         │                                                                   │
│         ▼                                                                   │
│  4. Rotate both cookies with a new access + refresh token                   │
│         │                                                                   │
│         ▼                                                                   │
│  5. Client reloads claims from GET /api/v1/auth/session and retries         │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Token Structure

### Access Token

```typescript
// File: Servers/utils/jwt.utils.ts

interface AccessTokenPayload {
  id: number;              // User ID
  email: string;           // User email
  name: string;            // First name
  surname: string;         // Last name
  roleName: string;        // Role (Admin, Editor, Reviewer, Auditor)
  organizationId: number;  // Organization ID (used for data isolation)
  tenantId: string | null; // Public trust center hash (null without an organization); not used for data isolation
  expire: number;          // Expiration timestamp
}

// Token configuration
const ACCESS_TOKEN_EXPIRY = 3600000;  // 1 hour in milliseconds
const JWT_SECRET = process.env.JWT_SECRET;
const ALGORITHM = "HS256";  // HMAC-SHA256
```

### Refresh Token

```typescript
interface RefreshTokenPayload {
  id: number;
  email: string;
  name: string;
  surname: string;
  roleName: string;
  organizationId: number;
  tenantId: string | null; // Public trust center hash
  expire: number;
}

// Token configuration
const REFRESH_TOKEN_EXPIRY = 2592000000;  // 30 days in milliseconds
const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET;
```

### Cookie Configuration

```typescript
// File: Servers/utils/auth.utils.ts

const { secure, sameSite } = sessionCookieSecurity(res); // utils/sessionCookie.utils.ts

// Access token, scoped to / so every /api/* request carries it. The JWT expires
// after 1 hour; the cookie outlives it so the server can answer 406 (refresh).
res.cookie("access_token", accessToken, {
  httpOnly: true,
  path: "/",
  expires: refreshExpiresAt,
  secure,
  sameSite,
});

// Refresh token: 30 days, scoped to /api/users.
res.cookie("refresh_token", refreshToken, {
  httpOnly: true,
  path: "/api/users",
  expires: refreshExpiresAt,
  secure,
  sameSite,
});
```

In production the cookies are `Secure` with `SameSite=None`. When `FRONTEND_URL`
starts with `http://` and the request did not arrive over HTTPS, they are
`SameSite=Lax` without `Secure`, since browsers drop `Secure` cookies on plain
HTTP and sign-in would fail.

The SPA never stores the access JWT in Redux or `localStorage` (where any XSS
payload could read it). On page load, `ProtectedRoute` calls
`GET /api/v1/auth/session` to populate the in-memory session claims from the
httpOnly cookie. State-changing requests carrying `access_token` or
`refresh_token` cookies must echo the non-httpOnly `csrfToken` cookie in the
`x-csrf-token` header (verified with `crypto.timingSafeEqual`), unless they send
a Bearer token and no `refresh_token` cookie. The page reads that cookie with
`document.cookie`, so the app and the API must be reached on the same hostname
(any port); an API on a different hostname is not supported. Multi-tab
logout/login events are synchronized via a `BroadcastChannel` (with a
non-sensitive `localStorage` event marker fallback).

## Token Generation

```typescript
// File: Servers/utils/jwt.utils.ts

export const generateToken = (data: TokenPayload): string => {
  const expire = Date.now() + ACCESS_TOKEN_EXPIRY;
  return Jwt.sign(
    { ...data, expire },
    process.env.JWT_SECRET as string
  );
};

export const generateRefreshToken = (data: TokenPayload): string => {
  const expire = Date.now() + REFRESH_TOKEN_EXPIRY;
  return Jwt.sign(
    { ...data, expire },
    process.env.REFRESH_TOKEN_SECRET as string
  );
};

// Combined generation for login
export const generateUserTokens = (user: UserModel, res: Response) => {
  const payload = {
    id: user.id!,
    email: user.email,
    name: user.name,
    surname: user.surname,
    roleName: membership.role_name,          // The role in the chosen organization
    organizationId: membership.organization_id, // null for a pure super admin
  };

  const accessToken = generateToken(payload);
  const refreshToken = generateRefreshToken(payload);

  // Set refresh token as HTTP-only cookie
  res.cookie("refreshToken", refreshToken, { /* config */ });

  return { accessToken, refreshToken };
};
```

## Authentication Middleware

The authentication middleware performs multi-layered validation:

```typescript
// File: Servers/middleware/auth.middleware.ts

export const authenticateJWT = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  // 1. Extract token from Authorization header
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(400).json({ message: "Access token missing" });
  }

  try {
    // 2. Verify JWT signature
    const decoded = getTokenPayload(token);

    // 3. Check expiration
    if (decoded.expire < Date.now()) {
      return res.status(406).json({ message: "Token expired" });
    }

    // 4. Validate payload structure
    if (typeof decoded.id !== "number" || decoded.id <= 0) {
      return res.status(400).json({ message: "Invalid user ID" });
    }
    if (typeof decoded.roleName !== "string") {
      return res.status(400).json({ message: "Invalid role" });
    }

    // 5. Load the user as a member of the token's organization (role_id is
    //    their role there). Not a member → 403; no account → 401. A token
    //    without an organization must belong to a super_admins row.
    //    One joined query (users, organization_members, super_admins),
    //    cached in Redis for 30 s: see "Auth context cache" below.
    const user = await getCachedAuthContext(decoded.id, decoded.organizationId ?? null);
    if (!user) {
      return res.status(401).json({ message: "Invalid token" });
    }
    if (decoded.organizationId && user.role_id === null) {
      return res.status(403).json({
        message: "User does not belong to this organization"
      });
    }

    // 6. Verify role consistency with the membership. The role name is read
    //    from the role map, not from the cached row.
    if (user.role_name !== decoded.roleName) {
      return res.status(403).json({
        message: "Role has changed, please re-authenticate"
      });
    }

    // 7. Attach context to request
    req.userId = decoded.id;
    req.role = decoded.roleName;
    req.organizationId = decoded.organizationId;

    next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid token" });
  }
};
```

### Auth context cache

`getCachedAuthContext` (`Servers/utils/authContext.utils.ts`) answers step 5
from Redis when it can. A cached entry never outlives a change of access:

- Each user has a version counter in Redis (`auth:ctx:version:<userId>`). An
  entry (`auth:ctx:<userId>:<organizationId|global>`, 30 s) counts only while it
  carries the current version, so one `INCR` drops every entry of that user, in
  every organization and on every backend replica.
- An entry written by a request that read the database before the change
  carries the old version and is ignored.
- The membership, user-deletion and super-admin query helpers bump the version
  after their transaction commits (`invalidateAuthContextAfterCommit`). A new
  write path that changes `organization_members`, `super_admins` or deletes a
  user must do the same.
- Only the user id, the role id and the super-admin flag are cached. The role
  name comes from the role map (`utils/roleMap.ts`), so renaming a role takes
  effect when the role map is cleared, as before.
- There is no in-process copy, and Redis is optional: when it is down or does
  not answer within 150 ms, the database is asked, and lookups skip Redis for
  the next 5 seconds.
- An invalidation that cannot reach Redis is retried every second until it
  lands (or until every older entry has expired). Meanwhile the replica that
  made the change reads that user from the database.

## Role-Based Access Control (RBAC)

### Roles

| Role | ID | Permissions |
|------|-----|-------------|
| Admin | 1 | Full system access, user management, organization settings |
| Reviewer | 2 | Review and approve content, read access to most resources |
| Editor | 3 | Create and edit content, limited administrative access |
| Auditor | 4 | Read-only access for audit purposes |

### Role Model

```typescript
// File: Servers/domain.layer/models/role/role.model.ts

@Table({ tableName: "roles", timestamps: false })
export class RoleModel extends Model<RoleModel> implements IRole {
  @Column({
    type: DataType.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  })
  id?: number;

  @Column({ type: DataType.STRING })
  name!: string;

  @Column({ type: DataType.TEXT })
  description?: string;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  is_demo?: boolean;

  @Column({ type: DataType.DATE })
  created_at?: Date;
}
```

### Authorization Middleware

`authorize()` (`Servers/middleware/accessControl.middleware.ts`) takes a permission key from the catalog in `Servers/config/rolePermissions.config.ts`. Built-in roles resolve against a static matrix; custom organization roles resolve against the `role_permissions` table, and a missing row denies. Role-name arrays (`authorize(["Admin"])`) are no longer accepted: a custom role can never match a built-in name, so every route authorizes on a key (#5314; `Servers/routes/__tests__/roleNameRoutes.permissions.test.ts` fails if one comes back).

Each key sits in one tier, and the tier decides which built-in roles hold it:

| Tier | Built-in roles | Examples |
|------|----------------|----------|
| Admin | Admin | `organization.admin`, `llmKeys.admin`, `auditLedger.admin`, `logs.admin`, `training.admin` |
| Editor | Admin, Editor | `useCase.edit`, `vendor.edit`, `model.edit`, `risks.edit`, `policy.edit`, `task.edit`, `training.edit`, `intakeForm.edit` |
| Contributor | Admin, Reviewer, Editor | `file.contribute`, `fileManager.contribute`, `riskLinks.review` |
| Audit | Admin, Editor, Auditor | `framework.audit` |
| Reader | all four | `aiDetection.read` |
| Super | Admin, SuperAdmin | `auditLedger.super`, `invitation.super`, `user.deleteSuper`, `riskLinks.admin` |

**Granting permissions to a custom role.** `PUT /roles/:id/permissions` replaces the whole matrix and needs `roles.manage`. Turning on a key that the caller does not hold and the role does not already have answers 403, so a role manager cannot give their own or another custom role more than they have. Keys already on may stay on (the screen sends the whole catalog on save), and anyone with `roles.manage` can turn a key off. Every `allowed` must be a boolean (400). The built-in Admin holds every key, so it is not limited.

### Permission-based UI gating (#5314)

The client decides which controls to show from the same keys, through one hook: `useCan(key)` / `useCanCheck()` in `Clients/src/application/hooks/useCan.ts` (the old `useHasPermission` and `useCanEditAiApps` are gone). Once `GET /roles/my-permissions` has loaded, the answer is that list. While it loads, or if it fails, a built-in role falls back to the static table in `Clients/src/application/constants/permissions.ts` (a copy of the server's built-in matrix for the keys the UI uses, parity-tested against `rolePermissions.config.ts`), and a custom role is denied. Built-in roles therefore never see a control flicker, and a custom role never sees a control before it is known to be allowed. Pages that redirect or refuse when a key is missing wait for `usePermissionsSettled()` first, so a custom role is not sent away while its permissions load.

**Super admins.** A pure super admin (signed in without an organization, role name `SuperAdmin`) has no row in `roles`, so `requestHasPermission` (behind `authorize()`) and `GET /roles/my-permissions` answer for them from the built-in SuperAdmin matrix. That keeps every route that used to list `"SuperAdmin"` working for them.

**AI Gateway provider keys.** The gateway's key routes accept the built-in role names as before (Admin; Admin or Editor to create or verify a saved key) or a caller holding `llmKeys.admin`. The gateway has no permission table, so the Express proxy resolves the key for writes under `/api/ai-gateway/keys` and sends `x-can-manage-llm-keys: true`; it always strips a client-supplied value, and a failed lookup leaves the header off. The LLM Evals key controls use `useCan("llmKeys.admin")`. The proxy-to-service permission headers (this one and `x-can-manage-org-settings` for EvalServer settings) share `createPermissionFlagMiddleware` in `Servers/utils/proxyPermissionFlag.utils.ts`, which matches the path by segment and never matches `.` or `..`.

**Enforced on the server since #5314:** `postMarketMonitoring.edit` (post-market monitoring config and question writes), `apiKeys.admin` (API token create, revoke and delete; any super admin is still allowed), `incident.create` (`POST /ai-incident-managements`). Existing custom roles that held any `*.edit` key were granted `postMarketMonitoring.edit` and `incident.create` by migration `20261111120001`.

**Settings writes that needed only a login (2026-11-29):** `automation.edit` (new key, Admin and Editor) on `POST /automations`, `PUT /automations/:id` and `DELETE /automations/:id`; existing custom roles holding any `*.edit` key or `organization.admin` were granted it by migration `20261129120000`. `organization.admin` on every AI trust center write (overview, resources, subprocessors, logo) and on the MRM ingestion token routes (list, create, rotate, revoke). `useCase.edit` on `PUT /ceMarking/:projectId`, on top of use case access. `apiKeys.admin` (or any super admin) now also on `GET /tokens`. The client hides or disables the matching controls (`useCan`) and does not fetch the token lists without the key.

**Two more writes that needed only a login:** `vendor.edit` on tracking and untracking AI Trust Index apps (`POST /ai-trust-index/tracked`, `/tracked/bulk`, `DELETE /tracked/:slug`) and `framework.edit` on `POST /readiness/calculate[/:frameworkType]`.

**`aiTrustIndex.admin`** (`GET` and `PUT /ai-trust-index/settings`, the AI Trust Index settings page and its sidebar entries) replaced an Admin/SuperAdmin role-name check on the write; the read needed only a login, so any member could see the recipient list. SuperAdmin is dropped on purpose (`legacyRoles` builds the built-in matrix). Custom roles could never pass that check, so no grant migration was needed; an Admin grants the key to a custom role. A pure super admin has no organization and so no settings to change.

**MRM writes (2026-11-29)** needed only a login. Every `/api/mrm` write now needs a permission: `model.edit` for tiers, validations, findings, model roles, thresholds, metric keys and revalidation requests and sweep; the new `mrm.signoff` key (Admin, Reviewer, Editor) for validation sign-off; `organization.admin` for ingestion tokens (list included). `PUT /mrm/settings` takes either `model.edit` or `organization.admin` (`authorizeAny`), and the handler then needs `model.edit` for alert fields and `organization.admin` for retention. Existing custom roles holding `organization.admin`, any `*.edit` key, a contributor key or `incident.approve` were granted `mrm.signoff` by migration `20261129130000`. The MRM screens hide or disable their write controls with `useCan`.

**`framework.edit` and `framework.audit`** are checked by what a save changes. The framework save routes (EU AI Act controls and answers, ISO 42001 / 27001 clauses and annexes, NIST AI RMF subcategories, bundled and imported framework impl rows) run `requireFrameworkWriteAccess` (`Servers/middleware/frameworkWriteAccess.middleware.ts`) after the multipart parser. A caller holding both keys passes; anyone else gets a per-route detector (`Servers/utils/frameworkWriteAccess.utils.ts`) that compares the request with the stored row. Implementation fields, evidence files and linked risks need `framework.edit`, auditor feedback and its files need `framework.audit`, and an unchanged save passes. Anything a detector cannot read (a body it cannot parse, an id `toId` rejects) counts as a change. The comparisons are tolerant (rich text by its text, due dates within a day), so for each class the caller lacks, the detector's `restore` then rewrites the request: fields the update query skips when absent are removed, and the EU AI Act control fields, which saveControls always writes, get the stored values. A save that passes the check therefore writes that class as stored, so an Auditor cannot change implementation HTML behind equal text or move a due date by a day. An EU AI Act answer's status stays open to every role, since the assessment tracker offers it to everyone. Attaching an existing file to a requirement and detaching it (`/api/files/attach`, `attach-bulk`, `detach`) take the same: `framework.audit` for a feedback file on an EU AI Act subcontrol, `framework.edit` for any other, and write access to the requirement's use case (`Servers/middleware/fileLinkAccess.middleware.ts`). Adding and removing frameworks, the per-project framework deletes, the NIST status route and the imported risk replace use `authorize("framework.edit")`.

**`evals.edit`, partly:** `requireEvalsEditForChanges` (`Servers/routes/deepEvalRoutes.route.ts`) refuses the EvalServer writes in `EVALS_EDIT_WRITES` (deleting projects, experiments and datasets; experiment status; scorer and saved model writes) before the catch-all proxy. Creating and changing projects and experiments and uploading datasets stay open, because the app offers them to every role.

**Screen only** (the key decides what the app offers; the server does not check it): `useCase.members` (members are also saved through the project form, which Editors use). Its catalog description says so.

**Still on the built-in role name**, because the server check is a role-name check too, or no key covers it: Settings > Team, Settings > Features, Settings > MCP, intake review lanes and routing, file downloads (Admin only on screen; the download route needs only a login), the demo data menu, and the "all tasks" Admin view. Folders (`/api/virtual-folders`, shared by the File manager and the Policies page) are created and renamed with `file.edit` or `policy.edit`. Deleting one cascades to its subfolders and both mapping tables, so it also needs `file.edit` when files are inside and `policy.edit` when policies are. Files are put into folders with `file.edit` (`authorize()` on the routes). `Servers/routes/__tests__/roleNameRoutes.permissions.test.ts` lists every remaining server-side role-name check with its reason and fails if one is added.

### Core governance writes

Reviewer and Auditor are read-only for core governance content, and the server enforces it (not only the UI):

| Routes | Key |
|--------|-----|
| `POST /projects`, `PATCH /projects/:id`, `PATCH /projects/:id/status`, `DELETE /projects/:id` | `useCase.edit` |
| Vendor and vendor risk create, update, delete; vendor research start (`POST /v1/vendors/:id/research`) and finding accept and dismiss (`POST /v1/vendor-risk-findings/:id/accept`, `/dismiss`) | `vendor.edit` |
| Model inventory and model risk create, update, delete | `model.edit` |
| Risk create, update, delete, AI suggestions, quantitative benchmark and assessment mode; `DELETE /policy-linked/risk/:id/unlink-all` | `risks.edit` |
| Policy create, update, delete, DOCX import, review request, linked objects | `policy.edit` |
| `POST /tasks` | `task.edit` |
| Training create, update | `training.edit` |
| Training delete | `training.admin` |
| `DELETE /policy-linked/evidence/:id/unlink-all` | `fileManager.contribute` |

Some writes are decided by the record, not the role:

- **Policy review approve/reject:** the policy must be in `pending_review`, and the caller must hold `organization.admin` or be an assigned reviewer of that policy (any role) other than its author (`canDecideReview` in `policy.ctrl.ts`).
- **Tasks:** update, archive, restore and hard delete keep the ownership rules in `task.utils.ts` (creator, assignee or Admin), so an assignee of any role can still update their task's status.
- **Approval requests:** any assigned approver of the current step can approve or reject, whatever their role.

`Servers/routes/__tests__/coreWriteRoutes.permissions.test.ts` asserts the keys above are wired. `Servers/routes/v1/__tests__/vendorResearch.permissions.test.ts` asserts the research keys. Migration `20261020200000-grant-core-write-permissions-to-custom-roles.js` gave existing custom roles that held any `*.edit` key the editor keys above (and `training.admin` to those holding any `*.admin` key), since these routes used to need only a login.

### Usage in Routes

```typescript
// Permission key (preferred)
router.post("/", authenticateJWT, authorize("vendor.edit"), createVendor);

// Any authenticated user
router.get("/", authenticateJWT, getAllVendors);
```

## Password Security

### Password Requirements

A new password needs at least 8 characters with a lowercase letter, an uppercase
letter and a digit. A special character is not required.

```typescript
// File: Servers/domain.layer/validations/password.valid.ts

passwordValidation(password: string): {
  isValid: boolean;        // lowercase, uppercase, digit and at least 8 characters
  hasSpecialChar: boolean; // reported, not required
  isMinLength: boolean;    // at least 8
  isMaxLength: boolean;    // at most 128, not part of isValid
}
```

### Password Hashing

```typescript
// File: Servers/domain.layer/models/user/user.model.ts

// During user creation
user.password_hash = await bcrypt.hash(password, 10);  // 10 rounds

// Password comparison (constant-time)
async comparePassword(password: string): Promise<boolean> {
  return bcrypt.compare(password, this.password_hash);
}

// Password update: validates the new password, checks the current one when it
// is given, refuses demo users, then sets password_hash. The caller saves it.
async updatePassword(newPassword: string, currentPassword?: string): Promise<void>
```

### Changing a password

`PATCH /api/users/chng-pass/:id` (own account only) requires the current password. A missing or wrong one, or an account that has no password (SSO), answers 400 `Current password is incorrect`. Only the reset link flow sets a password without the old one.

A change closes the user's other sessions and MCP client connections in the same
transaction (`changePasswordForUser`, `revokeAllUserTokens`). The session that
sent the request stays signed in: it is recognized by its `refresh_token`
cookie. A request without a live refresh token of this user closes every
session. An access token already issued keeps working until it expires (one
hour at most).

## Two-factor Authentication (TOTP)

A user enrolls with `POST /api/users/mfa/enroll` and confirms with `POST /api/users/mfa/verify`; an Admin past the grace period does the same during sign-in (`/api/users/login/mfa-setup/*`). Once MFA is enabled neither path can replace the secret or the recovery codes: enroll and verify answer 400 `MFA is already enabled` (the sign-in setup answers 401), and the update that activates a secret carries the same condition. To move to a new authenticator, disable MFA (current password and a code from the authenticator or a recovery code), then enable it again. There is no admin reset for a user who has lost both the authenticator and the recovery codes.

## Registration Flow

```typescript
// File: Servers/controllers/user.ctrl.ts

export const createNewUser = async (req: Request, res: Response) => {
  const transaction = await sequelize.transaction();

  try {
    // 1. Extract and validate user data
    const userData = req.body;
    const validationResult = validateUserData(userData);
    if (!validationResult.isValid) {
      return res.status(400).json({ errors: validationResult.errors });
    }

    // 2. Check email uniqueness
    const existingUser = await getUserByEmailQuery(userData.email);
    if (existingUser) {
      return res.status(409).json({ message: "Email already registered" });
    }

    // 3. Create user with hashed password
    const user = await UserModel.createUser({
      ...userData,
      password: userData.password,  // Hashed internally
    }, transaction);

    // 4. Commit transaction
    await transaction.commit();

    // 5. Return user (password excluded)
    return res.status(201).json(user.toSafeJSON());
  } catch (error) {
    await transaction.rollback();
    return res.status(500).json({ message: "Registration failed" });
  }
};
```

## Login Flow

A user can belong to several organizations, with a role in each (rows in
`organization_members`). The organization is chosen once, at login, and is
fixed for the session: it travels in the JWT as `organizationId`, so
`req.organizationId` keeps its meaning everywhere. There is no in-session
switch; another organization means logging out and in again.

```
POST /api/users/login { email, password }      (loginUser, user.ctrl.ts)
  password ✓ → memberships = getUserOrganizationsQuery(user)
  ├─ 0 → super_admins row?  yes → token without an organization, roleName "SuperAdmin"
  │                          no  → 403 "You are not a member of any organization"
  ├─ 1 → session in that organization, with that membership's role
  └─ 2+ → 202 { requiresOrganizationSelection: true, organizations: [{ id, name, role_name }],
                selectionToken }                    ← no session, no cookie yet

POST /api/users/login/select-organization { selectionToken, organizationId }
  → session in the chosen organization          (selectLoginOrganization)
```

The `selectionToken` is signed with `JWT_SECRET`, lives 5 minutes and carries
`type: "organization_selection"`. `authenticateJWT` rejects every typed token
other than an API token, so it can never be used for access.

On the client, the login page (`pages/Authentication/Login`) replaces the
form with an organization select ("Name (Role)") when the response has
`requiresOrganizationSelection`. An expired selection (406) returns to the
form. Every password login ends in `useStartLoginSession`, which starts the
session and opens `/` (or `/super-admin` for a token without an organization).

Superadmin is the `super_admins` row, never "has no organization". An elected
super admin has memberships and logs in like anyone else; `req.isSuperAdmin`
is read per request.

Single sign-on (Microsoft or OpenID Connect, see
[Single sign-on](#single-sign-on-sso)) already knows the organization (the login
page sends the organization whose configuration started the sign-in), so it never
shows the picker. For Microsoft: An unknown email gets an account and a membership;
an existing account that is not a member of that organization gets 403,
with one exception: an SSO-only account (no password) joins with a pending,
unexpired invitation, accepted in the same transaction, with the invited role.
Only the Microsoft identity the account was created with (`sso_user_id` equals
the Graph `id`) can do that. The address alone proves nothing, since the
organization's admins configure its tenant. A pure super admin never joins.
A member who is a super admin signs in only when the stored `sso_provider` is
`AzureAD` and `sso_user_id` equals the Graph `id`; any other match by email is
refused (`super_admin_identity_mismatch`), since super admin rights follow the
account into every request. On later sign-ins the IdP role claim is synced
onto the membership. OpenID Connect has its own account rules, described below.

## Single sign-on (SSO)

Two providers, configured per organization in Settings → SSO (permission
`ssoConfig.admin`, held by Admin):

| Provider value | What | Code redemption | Callback page |
|----------------|------|-----------------|---------------|
| `AzureAD` | Microsoft Entra ID | `@azure/msal-node`, profile from Microsoft Graph | `/auth/microsoft/callback` (`MicrosoftCallback`) |
| `OIDC` | Any OpenID Connect provider (Okta, Google Workspace, Auth0, Keycloak, ...) | `openid-client` v6 (`services/oidc.service.ts`) | `/auth/oidc/callback` (`OidcCallback`) |

An organization can have both enabled at once; each row in
`sso_configurations` (unique on `organization_id, provider`) has its own
`is_enabled`. The whole feature is behind `SSO_ENABLED=true`: otherwise
`/api/ssoConfig/*` (except `/feature`) and both login routes answer 404 and the
Settings tab and login buttons are hidden. `SSO_SECRET` (32+ random characters,
`openssl rand -hex 32`) is the AES-256-GCM key `encryptSecret` /
`decryptSecret` (`utils/secretEncryption.utils.ts`) use for the stored client
secrets.

### Settings storage

`sso_configurations.config_data` holds the provider's JSON. For `OIDC`
(`OidcConfigData`, `domain.layer/interfaces/i.ssoConfig.ts`): `issuer_url`,
`client_id`, `client_secret` (encrypted), `display_name` (button label, max 40,
default "SSO"), `scopes` (extra scopes beyond `openid email profile`),
`groups_claim` (default `groups`), `role_mappings` (`{ group, role }`, max 50)
and `default_role` (default `Editor`). Validation is
`validateOidcConfigInput` (`services/oidcConfig.service.ts`).

No API returns a client secret: reads mask it as `********`. A save that sends
the mask (or nothing) keeps the stored secret, but only when `issuer_url` and
`client_id` are unchanged; changing either requires the secret again, so a
stored secret is never sent to another issuer or client. Every save runs
discovery against the issuer and is refused when discovery fails or the
discovery document's `issuer` differs from the entered URL (one trailing slash
ignored).

For `AzureAD`, a save that sends the mask keeps the stored secret only when
`tenant_id`, `client_id` and `cloud_environment` are unchanged.

With Microsoft sign-in the role comes from the app role in the tenant's token,
which can name any built-in role. So setting the first `AzureAD` configuration,
or changing its `tenant_id`, `client_id` or `cloud_environment`, needs every
Admin permission (403 otherwise). Replacing the secret of the same tenant and
app does not.

A caller can map a group, or set `default_role`, only to a built-in role whose
permissions they all hold; an Admin holds them all. Anything else answers 403.
What is already stored stays for the same `issuer_url`, `client_id` and
`groups_claim`. `default_role` defaults to `Editor`, so a custom role that does
not hold the Editor permissions has to choose a lower one on the first save.

The issuer URL must be `https:`; loopback `http:` is accepted only with
`OUTBOUND_ALLOW_LOOPBACK=true` (tests and local development). Discovery, token,
JWKS and user-info calls all go through `safeFetch`
(`utils/safeOutboundUrl.ts`), so the server needs outbound HTTPS to the issuer.
Discovery results are cached in memory per issuer for one hour.

### Endpoints

| Method and path | Auth | Purpose |
|-----------------|------|---------|
| `GET /api/ssoConfig/feature` | none | `{ enabled }`, whether `SSO_ENABLED` is on |
| `GET /api/ssoConfig/login-mode` | none | `{ mode: "single", organizationId, providers }` when the deployment has exactly one organization, else `{ mode: "discover", legacyOrganizations }` |
| `POST /api/ssoConfig/discover` | none, `ssoDiscoveryLimiter` | Body `{ email }`. `{ found: true, organizationId, providers }` or `{ found: false }` |
| `POST /api/ssoConfig/send-options` | none, `ssoSendOptionsLimiter` | Body `{ email }`. Always answers 200 with `{}` |
| `GET /api/ssoConfig/domains` | `ssoConfig.admin` | The organization's claimed domains with status and the TXT record |
| `POST /api/ssoConfig/domains` | `ssoConfig.admin` | Claim a domain (201; 400 invalid, free email domain or 20-domain limit; 409 already added) |
| `POST /api/ssoConfig/domains/:id/verify` | `ssoConfig.admin`, `ssoDomainVerifyLimiter` | Check the TXT record and verify, or move, the domain |
| `DELETE /api/ssoConfig/domains/:id` | `ssoConfig.admin` | Remove a claim (204) |
| `GET /api/ssoConfig/check-status?provider=OIDC&organizationId=` | none | `authorizationEndpoint` (from discovery), `clientId`, `scopes`, `displayName`; never the secret |
| `GET /api/ssoConfig?provider=` | `ssoConfig.admin` | Stored configuration, secret masked |
| `PUT /api/ssoConfig?provider=` | `ssoConfig.admin` | Save (OIDC: validate + discovery) |
| `PUT /api/ssoConfig/enable`, `/disable` `?provider=` | `ssoConfig.admin` | Turn one provider on or off |
| `POST /api/users/login-microsoft` | none, `loginLimiter` | Microsoft code redemption (below) |
| `POST /api/users/login-oidc` | none, `loginLimiter` | OpenID Connect code redemption (below) |

### OpenID Connect sign-in

Same popup pattern as Microsoft; the attempt helpers are shared
(`Clients/src/application/utils/ssoAttempt.ts`, used by `SsoSignIn` and
`MicrosoftSignIn`).

```
SsoSignIn (click, "Sign in with {displayName}")
  state, nonce, code_verifier → sessionStorage with provider and organization
  → popup to authorizationEndpoint?response_type=code&scope&state&nonce
      &code_challenge&code_challenge_method=S256
OidcCallback (popup, /auth/oidc/callback?code&state[&iss])
  returned state ≠ stored state → refused, nothing sent
POST /api/users/login-oidc { code, state, organizationId, redirectUri, codeVerifier, nonce, iss? }
  loginWithOidc (services/userAuth.service.ts)
    redeemOidcCode: authorizationCodeGrant with PKCE verifier, expected state and nonce;
      ID token signature (provider JWKS), issuer, audience, expiry and nonce checked
      unknown signing key → discovery refreshed once and validated again
    email + email_verified (from one source: ID token, else user-info) required,
      email_verified must be true
    groups from groups_claim (string or array), ID token then user-info
    account rules (below) → issueTokens, same session as password login
```

Both SSO paths share the last step (`completeSsoSignIn`): `issueTokens(session,
transaction)` runs inside the sign-in transaction, before the commit, and the
controller passes that transaction to `generateUserTokens`, so the
`refresh_tokens` row is written in it. A first sign-in creates the user in the
same transaction, and the row's foreign key needs that uncommitted user.

Failures return a status, never a 500 for a provider problem:
`token_acquisition_failed` (discovery, issuer mismatch, the token request,
including a code used twice), `token_validation_failed`, `no_email`,
`email_not_verified`, `account_not_linked`, `membership_refused`. Tokens, codes,
secrets and PKCE verifiers are never logged.

### OpenID Connect account rules

Identity is the pair (issuer, `sub`): `users.sso_provider = 'OIDC'`,
`users.sso_user_id = sub`, `users.sso_issuer = issuer`, with a unique partial
index `users_sso_identity_uidx (sso_issuer, sso_user_id)`. Email never reaches
an existing account through OIDC.

- (issuer, sub) matches an account → that account signs in. If the provider
  sends another email, the stored one is kept and a warning logged.
- No match, new email → a new SSO-only account (no password,
  `users_auth_exclusive_check`) and a membership in this organization, with the
  pending invitation's role when one exists (the invitation is accepted), else
  the mapped role, else `default_role`.
- No match, email already has an account (password, Microsoft, or another
  issuer or sub) → `account_not_linked`. Those accounts keep signing in the way
  they did.
- Matched account that is not a member of this organization → joins only
  through a pending, unexpired invitation (with its role), else
  `membership_refused`.
- Super admins sign in only through the exact (issuer, sub) identity, which the
  rules above already guarantee: email matching never reaches a `super_admins`
  account.
- Two concurrent first sign-ins: the account insert runs in a savepoint; the
  loser of the unique-index race re-reads by (issuer, sub) or gets
  `account_not_linked`. No duplicate rows.

### OpenID Connect roles

`resolveMappedRole` matches the user's groups against `role_mappings` exactly
(case-sensitive) and picks the highest matching role (Admin > Reviewer > Editor
> Auditor). For a member:

- a mapped role is applied at every sign-in, so group changes at the provider
  take effect at the next sign-in;
- no mapped group keeps the member's current role (in-app edits stick);
- **last Admin guard:** a mapped role never demotes the organization's last
  Admin (`isLastAdminQuery`): the role is kept, the sign-in succeeds and a
  warning is logged.

### Microsoft sign-in (Entra ID)

The browser runs the authorization code flow in a popup and the backend
redeems the code as a confidential client (msal-node, with the organization's
client secret). Three values bind the code to the browser that started the
sign-in, so a code from another sign-in (login CSRF, code injection) is
refused:

| Value | Sent in the authorize request | Checked by |
|-------|-------------------------------|------------|
| `state` | as is | the callback page, before anything is redeemed |
| `nonce` | as is; Microsoft puts it in the id token | the server, after redeeming the code |
| PKCE `code_verifier` | only its S256 `code_challenge` | Microsoft, when the server redeems the code with the verifier |

```
MicrosoftSignIn (click)
  state, nonce, code_verifier = 32 random bytes each, base64url
  → sessionStorage (with sso_organization_id), then window.open("about:blank", "_blank")
  → popup sent to /authorize?...&state&nonce&code_challenge&code_challenge_method=S256
MicrosoftCallback (popup, /auth/microsoft/callback?code&state)
  read the stored values and remove them (one use, whatever the outcome)
  returned state ≠ stored state → refused, nothing sent
POST /api/users/login-microsoft { code, organizationId, redirectUri, codeVerifier, nonce }
  codeVerifier: 43–128 chars of [A-Za-z0-9-._~], nonce: 16–128 → else 400
  acquireTokenByCode({ code, redirectUri, scopes, codeVerifier, nonce })
    wrong verifier → Microsoft invalid_grant (ServerError) → 401
    id token nonce missing or different → msal nonce_mismatch → 401
  idTokenClaims.nonce checked again in the controller → 401 if different
```

The values cross into the popup through sessionStorage: a window opened with
`window.open` (without `noopener`) starts with a copy of the opener's
sessionStorage, taken when it opens. So they are written before the call, and
the popup is opened on `about:blank` inside the click (popup blockers allow it)
and sent to Microsoft once the SHA-256 challenge is ready. It opens as
`_blank`, never a named window, since reusing an open window would keep that
window's older copy. When the popup cannot reach its opener it finishes the
sign-in in itself; it reads the same copy.

The button checks `popup.closed` every 500 ms and, 1.5 s after it reads true
with no result message, resets its submitting state and clears this tab's
copy of the attempt, without an error. The reset is silent because `closed`
also reads true (Chromium and WebKit) for a popup that is still open but cut
off from its opener by a Cross-Origin-Opener-Policy page; such a popup keeps
its own copy and finishes the sign-in by itself. Polling stops on a result
message and on unmount.

msal-node 7 compares the nonce itself when `nonce` is passed to
`acquireTokenByCode` (the claim must be present and equal, otherwise
`ClientAuthError` `nonce_mismatch`); it also rejects an id token that carries a
nonce when none is passed. The controller's own comparison only keeps the
check from depending on that library default.

The server requires `codeVerifier` and `nonce`, so a tab still running a
frontend from before this check (the old bundle) cannot finish a Microsoft
sign-in against an updated backend: reloading the page fixes it.

## SSO organization discovery

The login page finds an organization's single sign-on from the email domain,
instead of listing every organization. Code: `services/ssoLoginOptions.service.ts`
(lookup, login mode, options email), `services/ssoDomainVerification.service.ts`
(verification and transfer), `utils/ssoDomain.utils.ts` (domain rules and
queries), `controllers/ssoDomain.ctrl.ts` (Admin endpoints). Client:
`Login/SsoLoginSection.tsx` and `SettingsPage/EntraIdConfig/SsoDomainsSection.tsx`.

### Login flow

1. `GET /login-mode`. With one organization in the deployment the response is
   `single` and the page shows that organization's buttons without an email
   step. Otherwise it is `discover`, and `legacyOrganizations` lists the
   organizations that have SSO enabled but no verified domain (see
   Transition below).
2. A `?sso_org=<id>` link (invitation emails and the sign-in options email), or
   the organization id the browser stored in `localStorage` (`vw_sso_last_org`)
   after an earlier SSO sign-in, shows that organization's buttons directly
   (checked with `check-status`). **Use a different email** clears both.
3. Otherwise the person types an email and selects **Continue with SSO**; the
   page calls `POST /discover`. The domain of the email is looked up among
   verified `sso_domains`; the organization's enabled providers are returned. A
   miss reads the same whatever the cause (unknown domain, SSO off, no working
   provider): `{ found: false }`.
4. On a miss the page shows a fixed notice and calls `POST /send-options`. That
   endpoint always answers 200. It emails a sign-in link per SSO-enabled
   organization the address is a member of or has a pending, unexpired
   invitation to, at most one email per address per 10 minutes (Redis key
   `sso-options:<sha256>`). Nothing in a response tells the caller whether an
   email was sent.

`sendInviteEmail` adds a **Sign in with single sign-on** button
(`/login?sso_org=<id>`) when the inviting organization has an enabled SSO
configuration.

### Domain claims

`sso_domains` holds one row per organization and domain: `domain` (lowercase,
punycode), `verification_token`, `verified_at`, `last_check_at`,
`last_check_error` (`not_found`, `dns_error` or `taken`). A partial unique index
allows one verified row per domain; unverified claims can coexist across
organizations. An organization can claim at most 20 domains
(`MAX_DOMAINS_PER_ORGANIZATION`). Names that are not valid hostnames, IP
addresses and the free-mail list in `FREE_EMAIL_DOMAINS` (for example gmail.com,
outlook.com) are refused.

DNS challenge:

| Part | Value |
|------|-------|
| Record type | `TXT` |
| Name | `_verifywise-challenge.<domain>` |
| Value | `verifywise-domain-verification=<verification_token>` |

The token is 32 random bytes, base64url. Multi-chunk TXT strings are joined
before comparing. The lookup uses a 5 second timeout and one try.

### Verification and transfer

`verifySsoDomain` first checks the caller's own record: absent records the
check as `not_found`, a DNS error as `dns_error`. When the record is present it
takes a row lock on every claim for that domain
(`SELECT ... FOR UPDATE`) and looks for another organization's verified row:

- No holder: the domain becomes verified.
- Holder whose record is still present: the check fails with `taken`; the holder keeps the domain.
- Holder whose record is definitely gone (`ENOTFOUND` or `ENODATA`): the holder's row goes back to pending, the domain is verified for the caller, and every Admin of the holder organization gets the `sso-domain-moved` email.
- Holder lookup fails for any other DNS reason: the check fails with `dns_error`. The domain never moves on an unknown answer.

The DNS lookups run outside the transaction, so no lock is held during them.
`POST /domains/:id/verify` is limited per organization (10 per minute) because
each call does DNS lookups.

### Limits

| Endpoint | Limiter | Limit | Key |
|----------|---------|-------|-----|
| `POST /discover` | `ssoDiscoveryLimiter` | 10 per minute | IP |
| `POST /send-options` | `ssoSendOptionsLimiter` | 5 per minute | IP |
| `POST /domains/:id/verify` | `ssoDomainVerifyLimiter` | 10 per minute | organization |

### Why `sso_domains` has no RLS policy

The public discovery lookup runs before anyone is signed in and has to read
across organizations by domain, and the verification conflict check has to see
every organization's claim on a domain. Both need the same cross-organization
read that `sso_configurations` already has, so the table carries no row-level
security policy. Each such query is commented `org-scope:` and the Admin
endpoints filter by the caller's `organization_id` in every query.

### Transition

Organizations with SSO enabled and no verified domain still appear in
`legacyOrganizations`, shown on the login page under **Choose your
organization from a list**. The code comment on
`organizationsWithoutVerifiedDomainQuery` says this list is kept until v2.9.0;
the Settings warning says only that the list is going away. Removing it is a
follow-up change.

## Invitations to an existing account

The invitation email is chosen when it is sent (`sendInviteEmail`): a new
address gets the sign-up link (`/user-reg`), an address that already has an
account gets a join link (`/join`). The account accepts with its own
credentials:

```
POST /api/users/invitations/accept   Authorization: Bearer <invite token>
  { email, password, roleId, organizationId }
  registerJWT checks the link exactly as for /users/register
  → password ✓ → membership added + invitation accepted (one transaction)
  → session in that organization
```

An invitation is refused for an account that is already a member, and for a
pure super admin (no membership), who never joins an organization
(`inviteeRefusalQuery`). Two submits at once (a double click) get 409 for the
second, not 500. An account without a password (SSO only) gets 409 telling it
to sign in with Microsoft, which accepts the invitation there (see above), or
that the organization has no Microsoft sign-in. Only the identity the account
was created with can join, so an SSO-only account cannot join an organization
on another Microsoft tenant (its Graph id differs there); a super admin can add
it from the console.

The `/join` page (`pages/Authentication/JoinOrganization`) shows the invited
email read-only and asks for the account's password. `customAxios` sends the
invite token, not a session token, on this call (`LINK_TOKEN_ENDPOINTS`), with
credentials so the refresh cookie is set.

The super-admin console follows the same rule. Creating a user in an
organization, or an organization with its first user, with an email that
already has an account adds that account (no password needed; it keeps its
own name and password), and a pure super admin is refused. The console's email
check shows such an address as an existing account instead of blocking it.
A super admin who changes a user's email address saves it trimmed. An invalid
address is refused with 400, and one that another account has (ignoring case and
surrounding spaces) with 409 (`updateUserDetails`, also the MCP `update_user`
tool).
The console also keeps an Admin in every organization: removing a user from an
organization, demoting them, or deleting their account is refused with 409
when they are the last Admin of that organization (or of any of theirs), the
same `isLastAdminQuery` check the organization's own user screens use.

## Token Refresh

`refreshAccessToken` (user.ctrl.ts) rotates the refresh token within its
family, and re-mints from the current membership rather than the old token's
claims: a user removed from the organization gets 401 and the family is
revoked; a role changed since login takes effect. A token without an
organization is re-minted only while the `super_admins` row exists. The
response carries the session's `organizationId`: the refresh cookie is shared
by every tab, so a tab learns that the session now belongs to another
organization. When it differs from the tab's token, `customAxios` does not
retry: it keeps the new token, empties the query cache, says "Organization
changed", and reloads `/` in the new organization. It does the same, saying
"Account changed", when the new token's user differs from the tab's: another
user signed in to the same organization in another tab.

Removing a user from an organization (`DELETE /api/users/:id` from the Team
page, `DELETE /api/super-admin/organizations/:id/users/:userId` from the
console) revokes their refresh tokens for that organization
(`revokeUserOrganizationTokens`), and deletes the account only if it was their
last organization. `DELETE /api/super-admin/users/:id` deletes the account
from every organization; the access token stops working
on the next request, because `authenticateJWT` loads the user as a member of
the token's organization.

## MCP Sign-in (OAuth)

MCP clients such as Claude Code, and the Claude (claude.ai, desktop) and
ChatGPT connectors, connect to `/api/mcp` by signing in through the browser, following the MCP authorization spec
(https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).
The deployment is both the authorization server and the resource server. An API
token in an `Authorization` header still works, for clients without browser
sign-in. Code: `Servers/mcp/oauth.ts` (provider), `Servers/routes/v1/mcpOAuth.route.ts`,
`Servers/controllers/mcpOAuth.ctrl.ts`, `Servers/routes/mcpOAuthMetadata.route.ts`,
`Servers/mcp/oauthClientAuth.ts` (HTTP Basic client auth), `Servers/mcp/oauthRedirect.ts`
(where a redirect goes), consent page `Clients/src/presentation/pages/McpAuthorize`.

| Step | What happens |
|------|--------------|
| Discovery | `/api/mcp` answers a missing or rejected token with 401 and `WWW-Authenticate: Bearer resource_metadata="<FRONTEND_URL>/.well-known/oauth-protected-resource/api/mcp"`. That document names the issuer `<FRONTEND_URL>/api/v1/oauth`, whose metadata is at `/.well-known/oauth-authorization-server/api/v1/oauth`. For clients that probe elsewhere, both documents are also served at the bare root (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), and the authorization server metadata under the issuer (`/api/v1/oauth/.well-known/oauth-authorization-server` and `/openid-configuration`). |
| Registration | Dynamic client registration at `/api/v1/oauth/register` (`oauth_clients`; a confidential client's secret is stored encrypted). A confidential client authenticates at `/token` and `/revoke` with `client_secret_post` or `client_secret_basic`: the SDK's handlers read only the form body, so `acceptBasicClientAuth` moves Basic credentials into it first, and refuses a request that uses both. |
| Authorization | `/api/v1/oauth/authorize` (SDK handler: client, redirect URI, PKCE S256) redirects to `/mcp/authorize?request=<token>`, the request signed into a 10-minute JWT with `type: "mcp_authorization_request"`. |
| Consent | The signed-in user allows or declines (`/api/v1/oauth/authorization-requests`). The page names the redirect host, and warns when it is a website rather than the user's device (`redirectsToWebsite`). When the redirect URI is exactly the published callback of a hosted assistant (`hostedAssistantFor`: Claude's `https://claude.ai/api/mcp/auth_callback` and the `claude.com` one, ChatGPT's `https://chatgpt.com/connector_platform_oauth_redirect` and the platform review one), it names the assistant instead of the generic warning, since the code can only reach that assistant. Only users who could call `/api/mcp` can allow (`canUseMcp`, `middleware/mcpAccess.middleware.ts`). The code is issued for the session's organization (none for a pure super admin): single use, 5 minutes, stored as a SHA-256 hash, bound to the PKCE challenge, redirect URI and resource. |
| Tokens | `/api/v1/oauth/token` creates a grant (`oauth_grants`, the connection) and issues a one-hour access token (JWT, `type: "mcp_access"`, `aud` = `<FRONTEND_URL>/api/mcp`, `grantId`) and a 30-day refresh token (random, hashed in `oauth_refresh_tokens`). Refresh rotates it; presenting a rotated refresh token revokes the grant. |
| Use | `authenticateJWTForMcp`, used only on `/api/mcp`, accepts `mcp_access` tokens while their grant is active, then applies the same membership, role and super-admin checks as `authenticateJWT`. `authenticateJWT` rejects them everywhere else. An expired MCP access token gets 401 (not 406), which makes the client refresh. |
| Revocation | `/api/v1/oauth/revoke` (RFC 7009), or **Disconnect** in the MCP tab (`/api/v1/oauth/connections`), revokes the grant: its access and refresh tokens stop working at once. |

`FRONTEND_URL` must be the deployment's public address: it builds every URL
above, and a token is only valid for the resource it names. The Claude and
ChatGPT connectors call the deployment from their own servers, so for them it
must also be reachable from the internet over https; the MCP tab warns when it
is opened on an address that is not (`Clients/src/application/utils/publicOrigin.ts`). Without it, sign-in
is off (no challenge, discovery 404) and API tokens keep working. The two
`/.well-known/oauth-*` prefixes sit at the site root, outside `/api`, so every
proxy layer sends them to the backend: `Clients/nginx.conf`, the Ansible host
template, the Helm and Kubernetes ingresses, and the Vite dev proxy
(`Clients/scripts/test-nginx-proxy.sh` checks the two nginx configs).

## MCP Call Log

Every JSON-RPC request an authenticated user sends to `/api/mcp` is logged in
`mcp_call_logs` (columns: `docs/technical/architecture/database-schema.md`, MCP
call log). Code: `Servers/mcp/callLog.ts` (recorder and middleware),
`Servers/utils/mcpCallLog.utils.ts`, `Servers/controllers/mcpCallLog.ctrl.ts`,
UI `Clients/src/presentation/pages/SettingsPage/McpConnect/McpCallLog.tsx`.

| Step | What happens |
|------|--------------|
| Request | `recordMcpCalls` runs on the `/api/mcp` router before authentication and reads the requests in the body (messages with a method and an id). Notifications, GET and DELETE are not logged. |
| Who | `authenticateJWTForMcp` sets `req.mcpGrantId` (an MCP sign-in) or `req.apiTokenId`; the row records the auth method, and the INSERT copies the user's email, the client's name and the token's name. |
| Outcome | `routes/mcp.route.ts` wraps the transport's `send`, so the recorder sees each response: a result is `success`, a `tools/call` result with `isError` is `tool_error` (with the text the model got), a JSON-RPC error is `protocol_error`. A request the gate refuses (403) is `denied`; one that got no response is `failed`. |
| Write | After the response finishes (or the client goes away), one row per request. A failed write is logged and never affects the call. A request that failed authentication writes nothing: there is no user to attribute it to, and logging it would let anyone write rows. |
| Arguments | Only for `tools/call`: values under secret-looking keys (password, secret, token, API key, authorization, cookie, credential, private key) become `[redacted]`, and arguments over 4 KB are replaced by a preview. Results are never stored. |
| Tenancy | The token's organization; null for a pure super admin and for any super admin's call to a deployment tool, so another organization's Admins never see those arguments. |
| Read | `GET /api/v1/mcp-calls`: `scope=organization` (default) for the session organization's Admins, `scope=deployment` (rows without an organization) for super admins. Filters `outcome`, `tool`, `userId`; pages of up to 100. Shown under Call log in Settings → MCP and Super Admin → Settings → MCP. |
| Retention | With the organization's audit records (`docs/technical/domains/data-retention.md`). |

## Password Reset Flow

### Request Reset (Sends Email)

`POST /api/mail/reset-password` (`routes/vwmailer.route.ts`, no sign-in,
`passwordResetEmailLimiter`), body `{ to, name, email }`. The answer is the same
whether or not an account has the address. For an existing account,
`issuePasswordResetLink` makes a single-use link valid for one hour,
`${FRONTEND_URL}/set-new-password?token=...`, and it is emailed.

### Super-admin reset link

`POST /api/v1/super-admin/users/:id/reset-link` (`routes/v1/super-admin.route.ts`,
super admin only through router-level `authenticateJWT` + `superAdminOnly`;
the legacy `/api/super-admin` router is frozen) creates the same kind of link for another user, valid for
seven days instead of one hour (`SUPER_ADMIN_RESET_LINK_LIFETIME_MS`). Both
this and the self-service email (`POST /api/mail/reset-password`) go through
`utils/passwordReset.utils.ts`: `issuePasswordResetLink` signs a JWT whose
`expire` claim and the stored `one_time_tokens.expires_at` are one instant, and
returns `${FRONTEND_URL}/set-new-password?token=...`. The reset middleware
reads the lifetime from the token, so a seven-day link needs no change there,
and `resetPassword` consumes the stored hash once, so a used link cannot be
reused. A new super-admin link replaces earlier ones: `storeOneTimeToken`
(`utils/oneTimeToken.utils.ts`, `replaceEarlier: true`) marks every unconsumed
`password_reset` token for the same email consumed in the same transaction as
its INSERT. A self-service request does not, so anyone who knows an address
cannot use the public form to keep cancelling the link an administrator made.
A successful reset cancels every other outstanding link after consuming the
one it used, so no link (a seven-day one shared in chat, say) outlives the new
password. Emails are matched case-insensitively.

The response is `201 { link, expiresAt, emailed }`. When mail is set up the
link is also emailed with `password-reset-email.mjml`. `sendPasswordResetEmail`
takes `issuedBy`: `"user"` keeps the self-service sentences word for word
("a password reset request was made for ...", "If you did not request this,
please ignore this email"); `"administrator"` says a VerifyWise administrator
created the link, that it works once and expires in 7 days, and that the user
can ignore it if they weren't expecting it, in the recipient's saved language
(en/de/fr). A missing provider or a failed send returns `emailed: false` instead
of failing, and the super admin shares the link themselves. Refusals: `400`
for an id that is not a positive integer, `400` for the caller's own account
(Settings → Password asks for the current password), `404` for an unknown user,
and `403` for another super admin, so one super admin cannot take over a peer's
account and act under their name (a locked-out super admin uses "Forgot
password").

### Complete Reset

`POST /api/users/reset-password`, body `{ email, newPassword }`, with the link's
token as `Authorization: Bearer`. `resetPassword.middleware.ts` checks the
token's signature, its `expire` claim and that its email is the one sent.
`resetPasswordWithToken` (`services/userAuth.service.ts`) then does the rest in
one transaction:

1. `user.updatePassword(newPassword)` validates and hashes the new password.
2. The link is consumed (401 when it was already used) and every other reset
   link for the address is cancelled.
3. The hash is saved.
4. Every session and MCP client connection of the user is closed
   (`revokeAllUserTokens`).

It answers 202 with the user.

## Rate Limiting

```typescript
// File: Servers/middleware/rateLimit.middleware.ts

import rateLimit from "express-rate-limit";

// Login rate limiter
export const loginLimiter = rateLimit({
  windowMs: 60 * 1000,  // 1 minute
  max: 5,                // 5 attempts per window
  message: { message: "Too many login attempts, please try again later" },
});

// General auth rate limiter
export const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { message: "Too many requests, please try again later" },
});
```

### Applied Routes

```typescript
// File: Servers/routes/user.route.ts

router.post("/login", loginLimiter, loginUser);
router.post("/register", authLimiter, registerJWT, createNewUser);
router.post("/refresh-token", authLimiter, refreshToken);
router.post("/reset-password", authLimiter, resetPasswordMiddleware, resetPassword);
```

## Frontend Authentication

### Redux Auth Slice

```typescript
// File: Clients/src/application/redux/auth/authSlice.ts

interface AuthState {
  authToken: string;
  userExists: boolean;
  user: string;
  expirationDate: Date | null;
  onboardingStatus: string;
  isOrgCreator: boolean;
}

const authSlice = createSlice({
  name: "auth",
  initialState: {
    authToken: "",
    userExists: true,
    user: "",
    expirationDate: null,
    onboardingStatus: "completed",
    isOrgCreator: false,
  },
  reducers: {
    setAuthState: (state, action) => {
      state.authToken = action.payload.authToken;
      state.user = action.payload.user;
      state.expirationDate = action.payload.expirationDate;
      state.onboardingStatus = action.payload.onboardingStatus;
      state.isOrgCreator = action.payload.isOrgCreator;
    },
    clearAuthState: (state) => {
      state.authToken = "";
      state.userExists = true;
      state.user = "";
      state.expirationDate = null;
      state.onboardingStatus = "completed";
      state.isOrgCreator = false;
    },
  },
});
```

### Auth Repository

```typescript
// File: Clients/src/application/repository/auth.repository.ts

export const authRepository = {
  login: async (email: string, password: string) => {
    const response = await api.post("/users/login", { email, password });
    return response.data;
  },

  logout: async () => {
    // Clear local state, server doesn't invalidate tokens
    store.dispatch(clearAuthState());
  },

  refreshToken: async () => {
    const response = await api.post("/users/refresh-token");
    return response.data.accessToken;
  },

  register: async (userData: RegisterData) => {
    const response = await api.post("/users/register", userData);
    return response.data;
  },
};
```

### Axios Interceptor

```typescript
// File: Clients/src/infrastructure/api/customAxios.ts

const api = axios.create({
  baseURL: `${ENV_VARs.URL}/api`,
  withCredentials: true, // send the httpOnly access_token cookie
});

// Request interceptor - echo the CSRF cookie (no Bearer header for sessions)
api.interceptors.request.use((config) => {
  const csrfToken = getCookieValue("csrfToken");
  if (csrfToken) config.headers["x-csrf-token"] = csrfToken;
  return config;
});

// Response interceptor - handle cookie refresh on 406
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 406 && !error.config._retry) {  // Token expired
      try {
        await api.post("/users/refresh-token", {});
        const { data } = await api.get("/v1/auth/session");
        store.dispatch(setSession(data.data));
        return api.request(error.config);
      } catch (refreshError) {
        clearSession(store.dispatch);
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);
```

### Ending a session

Every logout path ends the session through `clearSession(dispatch)`
(`Clients/src/application/utils/clearSession.ts`), which dispatches
`clearAuthState()` and then clears the React Query cache, so no server data
from one session is shown to the next user in the same tab. Auth is cleared
first so anything that refetches afterwards has no token to send.

| Path | Where |
|------|-------|
| Manual logout (sidebar, profile deletion) | `useLogout` (`application/hooks/useLogout.ts`) |
| 403 org mismatch / not allowed (en, de, fr messages) | `performLogout` (`infrastructure/api/customAxios.ts`), once for concurrent 403s |
| Refresh rejected (400, 401 or 406; a CSRF 403 does not end the session) | response interceptor (`infrastructure/api/customAxios.ts`), after showing "Session Expired" for 1.5 s |
| Stored token rejected on load (400, 401 or 406 only; skipped if the interceptor is already ending the session) | `ProtectedRoute` |

Manual logout, the 403 logout and a rejected refresh go through
`endSessionAndReload` (same file): it clears the session, flushes
redux-persist, then does a full page load of `/login` (not a client-side
navigate), so app-level providers start empty and the cleared auth is what
storage restores. Concurrent failures end the session once, and responses
that arrive after it was cleared are ignored. `ProtectedRoute` and the
refresh keep the session on a 5xx or network error, which says nothing about
the token.

Mounted queries can refetch once the cache is cleared, with no token, and
requests sent before the clear can still land. Once the store holds no token,
the axios response interceptor drops these quietly, with no toast and no token
refresh: any failure of a request that carried the session token, and the auth
middleware's `400 "Token not found"` (en/de/fr) from anything else except the
invitation and password-reset endpoints. Errors from requests made while signed
out (login, registration, password reset) still show.

`ProtectedRoute` reloads too when the server rejects the stored token. Ending
or starting a session also forgets in-flight deduplicated GETs
(`clearInflightGets`), so a request sent under one session is never handed to
the next. The registration pages call `discardToken`, which drops the token,
the query cache and in-flight GETs without the logout reset of the rest of the
auth state.

Do not dispatch `clearAuthState()` directly for a logout; call `clearSession`.

`clearSession`, `startSession` and `discardToken` also call
`storageService.clearSessionData()` (`infrastructure/storage`), which removes
the localStorage keys that hold one session's server data or ids: the
registry keys marked `sessionScoped: true` in `storageKeys.ts` (dashboard
metrics cache, last Evals project, with their legacy keys) and
`SESSION_SCOPED_RAW_KEYS` (Evals current organization, Advisor LLM key id,
the new organization's name kept for the rename modal). Raw key names live in
`RAW_KEYS`; never type them as literals.

The rule for a key that holds organization data (names, counts, ids of an
organization's records):

- Stamp it with the session when it should be kept for the same user in the
  same organization across logins: store it with `storageService.setScoped` /
  `setScopedRaw` and read it with `getScoped` / `getScopedRaw`, passing
  `getSessionScope()` (`application/utils/sessionScope.ts`). The value is
  stored as `{ userId, organizationId, entries }`; a read in any other session,
  or of an unstamped older value, removes it and returns nothing, and nothing
  is read or written when signed out. Wise Search recent queries and the Evals
  recent projects and experiments work this way.
- Otherwise mark it `sessionScoped` (registry) or add it to
  `SESSION_SCOPED_RAW_KEYS` (raw), so it is removed whenever a session starts
  or ends.
- A per-user value whose key contains the user id (deadline snoozes, tips,
  risk analysis drafts) needs neither: no other user reads that key. Risk
  analysis drafts (`application/utils/riskAnalysisDraft.ts`) also expire 30
  days after their last change.

A stamped cache that outlives a request, like the dashboard metrics, should
also skip a write when the session has changed since the request started,
because another tab can change the session without this one ending it.

UI preferences (theme, language, table sorting, column widths, dismissed
tips) are not organization data and are kept.

### Starting a session

Every sign-in path stores its token through `startSession(dispatch, token)`
(same file), which empties the React Query cache before dispatching
`setAuthToken`. A tab whose earlier session was never logged out (an expired
session, or another user signing in) shows nothing cached from it. Callers:
password login (`Login`), Microsoft sign-in (`MicrosoftSignIn`,
`MicrosoftCallback`), OpenID Connect sign-in (`SsoSignIn`, `OidcCallback`) and the sign-in after creating an organization
(`RegisterMultiTenant`). A token refresh keeps the same user and calls
`setAuthToken` directly.

## Security Features Summary

| Feature | Implementation |
|---------|----------------|
| **Password Hashing** | bcrypt with 10 rounds |
| **Token Signing** | HMAC-SHA256 (HS256) |
| **Access Token Expiry** | 1 hour |
| **Refresh Token Expiry** | 30 days |
| **Refresh Token Storage** | HTTP-only cookie |
| **XSS Protection** | httpOnly cookie flag |
| **HTTPS Enforcement** | secure cookie flag (production) |
| **CSRF Protection** | SameSite cookie attribute |
| **Rate Limiting** | 5 login attempts/minute |
| **Microsoft sign-in binding** | `state` (callback), `nonce` (id token) and PKCE S256 (code redemption) |
| **OpenID Connect sign-in binding** | `state` (callback and code grant), `nonce` (ID token) and PKCE S256; ID token validated by `openid-client` |
| **SSO client secrets** | AES-256-GCM with `SSO_SECRET`, masked on every read |
| **Multi-tenant Isolation** | organization_id in queries |
| **Role Verification** | Real-time DB check |

## Key Files

| File | Purpose |
|------|---------|
| `Servers/utils/jwt.utils.ts` | Token generation and verification |
| `Servers/middleware/auth.middleware.ts` | JWT authentication middleware |
| `Servers/middleware/accessControl.middleware.ts` | RBAC authorization middleware |
| `Servers/middleware/rateLimit.middleware.ts` | Rate limiting configuration |
| `Servers/controllers/user.ctrl.ts` | Login, register, password controllers |
| `Servers/domain.layer/models/user/user.model.ts` | User model with password methods |
| `Servers/domain.layer/models/role/role.model.ts` | Role model |
| `Servers/domain.layer/validations/password.valid.ts` | Password validation rules |
| `Clients/src/application/redux/auth/authSlice.ts` | Frontend auth state |
| `Clients/src/application/utils/microsoftSso.ts` | Microsoft sign-in state, nonce and PKCE values |
| `Clients/src/application/utils/ssoAttempt.ts` | Shared SSO attempt values (state, nonce, PKCE) and popup handling |
| `Servers/services/oidc.service.ts` | OpenID Connect discovery cache and code redemption |
| `Servers/services/oidcConfig.service.ts` | OpenID Connect settings validation and role mapping |
| `Servers/controllers/ssoConfig.ctrl.ts` | SSO settings, status and organization list endpoints |
| `Clients/src/infrastructure/api/customAxios.ts` | Axios interceptors |

## Related Documentation

- [Architecture Overview](./overview.md)
- [Multi-tenancy](./multi-tenancy.md)
- [API Endpoints](../api/endpoints.md)
