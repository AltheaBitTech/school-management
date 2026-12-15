-- Register document.regenerate and grant it to School Admin in every organization.
-- Grant file.create to Receptionist so visitor photo upload works without a re-seed.
INSERT INTO "Permission" ("id", "code", "description", "updatedAt")
VALUES
  (gen_random_uuid(), 'document.regenerate', 'Regenerate a document that already exists for the same person', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON (
     (p."code" = 'document.regenerate' AND r."code" = 'SCHOOL_ADMIN')
  OR (p."code" = 'file.create' AND r."code" = 'RECEPTIONIST')
)
WHERE r."organizationId" IS NOT NULL
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
