# Security Specification: Nicholas O'Dwyer MIDP Worksharing

## 1. Data Invariants
1. **Verified Identity Required**: Every Firestore read/write and Cloud Storage access requires `request.auth != null` and `request.auth.token.email_verified == true`.
2. **Four-Tier Role Hierarchy**:
   - `Administrator`: Full workspace and cross-project control, user provisioning, role assignment, server settings, project creation/deletion, and audit cleanup.
   - `Project Manager`: Full project management (`name`, `code`, `codeLists`, `projectWise`, `memberEmails`, `memberPermissions` for non-Admins) and deliverable/document CRUD strictly within assigned projects where they hold Project Manager rights. Cannot create workspace-level projects (unless Administrator), delete projects, or alter global `workspaceMembers`/`workspaceSettings`.
   - `Contributor`: Add/edit deliverables and upload attachments strictly within assigned projects where `canAddDeliverables` / `canEditDeliverables` is granted.
   - `Viewer`: Read-only access strictly within assigned projects. Cannot mutate deliverables, project metadata, audit logs, or attachments.
3. **Project Membership Gate & Atomicity**: Deliverables, Audit Logs, and Presence documents cannot exist without a parent `/projects/{projectId}` document (`existsAfter` / `getAfter` supports atomic batch seeding and single-doc writes). Membership revocation synchronously removes access.
4. **Environment Separation**: Projects explicitly carry `environment` (`'production' | 'testing'`), keeping demonstration data isolated in the testing sandbox without polluting production records.
5. **Immutable Ownership & Server Timestamps**: `ownerUid`, `projectId`, and `createdAt` cannot be altered after creation; `createdAt`, `updatedAt`, and `addedAt` must equal `request.time`.
6. **PII Isolation & Zero-`get()` List Enforcement**: Non-admin users may only `get` their own `/workspaceMembers/{memberKey}` or `/userPreferences/{uid}` documents. All `allow list` rules evaluate `resource.data` directly with zero `get()` or `exists()` calls to minimize Firestore read costs and prevent query scraping.

## 2. "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Request with `request.auth == null` reading `/projects/{id}`.
2. **Unverified Email Spoof**: Authenticated user with `email: "kaveerlorick11@gmail.com"` and `email_verified: false`.
3. **Privilege Escalation on Self-Member Update**: Project Manager or Contributor modifying their own `role` to `"Administrator"` or `permissions.canCreateProject` to `true` on `/workspaceMembers`.
4. **Non-Admin Project Creation**: Project Manager or Contributor attempting `create` on `/projects/{projectId}`.
5. **Shadow / Ghost Field Injection**: Creating a deliverable with extra key `isApprovedBySystem: true`.
6. **Oversized ID Poisoning**: Creating a document with a 300-character ID or invalid characters (`../hack`).
7. **Client Timestamp Forgery**: Creating a project or deliverable with `createdAt` set to a past client date instead of `request.time`.
8. **Cross-User Preferences / Snapshot Hijack**: User A reading or writing `/userPreferences/{userB_uid}` or `/userPreferences/{userB_uid}/backupSnapshots/{id}`.
9. **PII Directory Scraping**: Non-admin user issuing a `get` on another user's `/workspaceMembers/{otherKey}` document.
10. **Orphaned Deliverable Creation**: Creating `/projects/nonexistent/deliverables/d1` where parent project does not exist.
11. **Viewer Mutation Attempt**: Viewer user attempting to update a deliverable's status or upload attachment metadata.
12. **Cross-Project Project Manager Escalation**: Project Manager of `projA` attempting to update metadata, permissions, or deliverables inside unassigned `projB`.
