-- El rol Técnico de sistema necesita "servicios.tecnico" para que sus usuarios figuren como técnicos
INSERT INTO "rol_permisos" ("rol_id", "permiso")
SELECT r."id", 'servicios.tecnico' FROM "roles" r
WHERE r."slug" = 'tecnico'
ON CONFLICT DO NOTHING;
