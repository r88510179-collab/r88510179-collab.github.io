-- Read-only fingerprint of everything Pool Alerts installs in a Commercial database: the private schema's tables,
-- sequences, columns, defaults, constraints, indexes and grants; every pool_platform_alerts function (private and
-- browser RPC) with its exact definition and grants; the two capture triggers; the sender role's settings.
--
-- The digests do not depend on which role ran the migration (Neon's neondb_owner, a test's postgres): the owner of an
-- object is written as <owner>, so a fresh disposable database and production give the same schema digest for the same
-- migrations. Whether the sender role may log in is reported apart (the owner gives it a password at deployment) and is
-- not part of schema_sha256. Every text ordering is COLLATE "C", so the value does not depend on the database's collation
-- (CI's postgres image is en_US.UTF-8, Neon is C.UTF-8), and indexes are listed by definition, not by their physical
-- order in pg_index. Run with psql -X -At -f ops/alerts/fingerprint.sql; it changes nothing.
--
-- Named policy checks (policy_checks below) report what is not as reviewed around Pool Alerts: the backup role's shape,
-- settings, memberships, ownerships and privileges (backup-*), the alerts schema's and relations' ACLs (alerts-acl-*), who
-- owns the Pool Alerts objects (alerts-ownership) and the sender role's ownerships, memberships, per-database settings
-- and data access (sender-*). Any finding replaces schema_sha256 by unreviewed-backup-acl or unreviewed-role-privileges
-- and is listed by name in policy_findings. None of them changes a digest of a reviewed catalog.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
WITH owner_names AS (
  SELECT DISTINCT r.rolname FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE n.nspname='pool_platform_alerts'
),
backup_role AS (
  SELECT * FROM pg_roles WHERE rolname='pool_platform_backup'
),
sender_role AS (
  SELECT * FROM pg_roles WHERE rolname='pool_platform_alerts_sender'
),
alert_relations AS (
  SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='pool_platform_alerts' AND c.relkind IN ('r','S')
),
backup_rel_grants AS (
  SELECT c.oid AS id, c.relowner, a.grantor, a.privilege_type, a.is_grantable
  FROM alert_relations c CROSS JOIN LATERAL aclexplode(c.relacl) a
  JOIN backup_role b ON b.oid=a.grantee
),
alert_schema_acl AS (
  SELECT n.nspowner AS owner, a.grantee, a.grantor, a.privilege_type, a.is_grantable
  FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
  WHERE n.nspname='pool_platform_alerts'
),
backup_schema_grants AS (
  SELECT a.* FROM alert_schema_acl a JOIN backup_role b ON b.oid=a.grantee
),
definer_reach AS (
  -- Functions that are SECURITY DEFINER, or reach one through functions with SQL-standard bodies (BEGIN ATOMIC, RETURN),
  -- which bind what they call when they are created (pg_depend), so calling them needs no USAGE on the schema of the callee.
  -- Extension functions aside.
  WITH RECURSIVE r(oid) AS (
    SELECT p.oid FROM pg_proc p WHERE p.prosecdef
      AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid='pg_proc'::regclass AND e.objid=p.oid AND e.deptype='e')
    UNION
    SELECT d.objid FROM r JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.refclassid='pg_proc'::regclass AND d.refobjid=r.oid
    WHERE d.objid<>r.oid)
  SELECT oid FROM r
),
definer_views AS (
  -- Views and materialized views whose rule calls such a function, also through other views: they run it for whoever reads.
  WITH RECURSIVE v(oid) AS (
    SELECT rw.ev_class FROM pg_rewrite rw JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=rw.oid
      AND d.refclassid='pg_proc'::regclass AND d.refobjid IN (SELECT oid FROM definer_reach)
    UNION
    SELECT rw.ev_class FROM v JOIN pg_depend d ON d.refclassid='pg_class'::regclass AND d.refobjid=v.oid
      AND d.classid='pg_rewrite'::regclass JOIN pg_rewrite rw ON rw.oid=d.objid WHERE rw.ev_class<>v.oid)
  SELECT v.oid FROM v JOIN pg_class c ON c.oid=v.oid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('v','m') AND n.nspname !~ '^(pg_catalog|information_schema)'
),
policy_checks AS (
  -- Named checks of the roles and permissions around Pool Alerts (failed = true is a finding). They never change a
  -- digest: a catalog with a finding is reported by name and never matches a reviewed state. backup-* and alerts-acl-*
  -- keep the backup role read-only and its grants exactly the reviewed ones, alerts-ownership and sender-* keep the
  -- sender role EXECUTE-only and the Pool Alerts objects owned by one role.
  SELECT v.name, v.failed FROM (VALUES
    ('backup-role-shape', EXISTS (SELECT 1 FROM backup_role b WHERE
      NOT b.rolcanlogin OR NOT b.rolbypassrls OR b.rolinherit OR b.rolsuper OR b.rolcreatedb
      OR b.rolcreaterole OR b.rolreplication OR b.rolconnlimit<>4)),
    -- Role-wide and per-database settings alike (pg_db_role_setting, since pg_roles.rolconfig shows only role-wide ones).
    ('backup-role-settings', EXISTS (SELECT 1 FROM backup_role b JOIN pg_db_role_setting x ON x.setrole=b.oid)),
    ('backup-role-membership', EXISTS (SELECT 1 FROM backup_role b JOIN pg_auth_members m ON m.member=b.oid)),
    -- PG16+ CREATEROLE can give the database owner an ADMIN-only membership on creation, and the production catalog has
    -- exactly that membership. Never allow another principal to inherit or SET ROLE into this BYPASSRLS login.
    ('backup-role-assumable', EXISTS (SELECT 1 FROM backup_role b JOIN pg_auth_members m ON m.roleid=b.oid WHERE NOT (
      m.member=(SELECT datdba FROM pg_database WHERE datname=current_database())
      AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))),
    -- It owns nothing in this database or cluster-wide: no table, function (a SECURITY DEFINER function it owned would
    -- let any caller act as it), schema, large object or database.
    -- Temporary tables and functions of a session (pg_temp) are not kept and are left aside.
    ('backup-role-owns-objects', EXISTS (SELECT 1 FROM backup_role b JOIN pg_shdepend d ON d.refobjid=b.oid
      AND d.refclassid='pg_authid'::regclass AND d.deptype='o'
      AND d.dbid IN (0,(SELECT oid FROM pg_database WHERE datname=current_database()))
      WHERE NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE d.classid='pg_class'::regclass AND c.oid=d.objid AND n.nspname ~ '^pg_(toast_)?temp_')
        AND NOT EXISTS (SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace
          WHERE d.classid='pg_proc'::regclass AND f.oid=d.objid AND n.nspname ~ '^pg_temp_'))
      OR EXISTS (SELECT 1 FROM backup_role b JOIN alert_relations c ON c.relowner=b.oid)
      OR EXISTS (SELECT 1 FROM backup_role b JOIN pg_namespace n ON n.nspowner=b.oid AND n.nspname='pool_platform_alerts')),
    ('backup-role-create', EXISTS (SELECT 1 FROM backup_role b WHERE has_database_privilege(b.oid,current_database(),'CREATE')
      OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^(pg_toast|pg_temp)' AND has_schema_privilege(b.oid,n.oid,'CREATE')))),
    ('backup-role-executes-application-function', EXISTS (SELECT 1 FROM backup_role b JOIN pg_proc p ON true JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('public','pool_platform_private','pool_platform_alerts')
        AND p.prorettype<>'trigger'::regtype
        AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid='pg_proc'::regclass AND e.objid=p.oid AND e.deptype='e')
        AND has_function_privilege(b.oid,p.oid,'EXECUTE'))),
    ('backup-role-can-write', EXISTS (SELECT 1 FROM backup_role b JOIN pg_class c ON true JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
        AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(b.oid,c.oid,'USAGE, UPDATE')
          WHEN c.relkind IN ('r','p','v','m','f') THEN
            has_table_privilege(b.oid,c.oid,'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
            OR has_any_column_privilege(b.oid,c.oid,'INSERT, UPDATE, REFERENCES')
            OR CASE WHEN current_setting('server_version_num')::integer>=170000 THEN has_table_privilege(b.oid,c.oid,'MAINTAIN') ELSE false END
          ELSE false END)),
    ('backup-role-reads-auth-secrets', EXISTS (SELECT 1 FROM backup_role b JOIN pg_class c ON true JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='neon_auth' AND c.relname<>'user' AND
        CASE WHEN c.relkind='S' THEN has_sequence_privilege(b.oid,c.oid,'SELECT')
        WHEN c.relkind IN ('r','p','v','m','f') THEN has_any_column_privilege(b.oid,c.oid,'SELECT') ELSE false END)
      OR EXISTS (SELECT 1 FROM backup_role b JOIN pg_class c ON true JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='neon_auth' AND c.relname='user' AND c.relkind IN ('r','p')
          AND (has_table_privilege(b.oid,c.oid,'SELECT') OR
            (SELECT array_agg(a.attname::text ORDER BY a.attname::text COLLATE "C")
             FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
               AND has_column_privilege(b.oid,c.oid,a.attnum,'SELECT'))
            IS DISTINCT FROM ARRAY['banned','createdAt','email','emailVerified','id','name']::text[]))),
    -- The same secrets through a view or materialized view outside neon_auth (also through views of views), which the
    -- SELECT of the backup role on every table of public would otherwise cover.
    ('backup-role-reads-auth-secrets-indirectly', EXISTS (
      WITH RECURSIVE secret(oid) AS (
        SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='neon_auth' AND c.relname<>'user'
        UNION
        SELECT rw.ev_class FROM secret s JOIN pg_depend d ON d.refclassid='pg_class'::regclass AND d.refobjid=s.oid
          AND d.classid='pg_rewrite'::regclass JOIN pg_rewrite rw ON rw.oid=d.objid WHERE rw.ev_class<>s.oid)
      SELECT 1 FROM secret s JOIN pg_class v ON v.oid=s.oid JOIN pg_namespace vn ON vn.oid=v.relnamespace JOIN backup_role b ON true
      WHERE vn.nspname<>'neon_auth' AND v.relkind IN ('v','m') AND has_any_column_privilege(b.oid,v.oid,'SELECT'))),
    -- A SECURITY DEFINER function it may call (EXECUTE, and USAGE on the schema) runs as its owner, who can read anything:
    -- none, in any schema, extension functions aside.
    ('backup-role-executes-definer-function', EXISTS (SELECT 1 FROM backup_role b JOIN pg_proc p ON p.oid IN (SELECT oid FROM definer_reach)
      JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
        AND p.prorettype NOT IN ('trigger'::regtype,'event_trigger'::regtype)
        AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid='pg_proc'::regclass AND e.objid=p.oid AND e.deptype='e')
        AND has_function_privilege(b.oid,p.oid,'EXECUTE') AND has_schema_privilege(b.oid,n.oid,'USAGE'))),
    -- The same through a view: a view (or a view of it) that calls a SECURITY DEFINER function runs it without any lookup in
    -- its schema, for whoever may read the view.
    ('backup-role-reads-through-definer-view', EXISTS (SELECT 1 FROM definer_views v JOIN backup_role b ON true
      WHERE has_any_column_privilege(b.oid,v.oid,'SELECT'))),
    -- No default privilege for the alerts schema or that would grant the backup role anything (one for the sender would
    -- show among its dependencies): a later table would otherwise get an unreviewed grant.
    ('alerts-acl-default-privileges', EXISTS (SELECT 1 FROM pg_default_acl x
      WHERE x.defaclnamespace=(SELECT oid FROM pg_namespace WHERE nspname='pool_platform_alerts')
        OR EXISTS (SELECT 1 FROM aclexplode(x.defaclacl) a JOIN backup_role b ON b.oid=a.grantee)
        -- global defaults of the role that creates the Pool Alerts tables (the database owner) for tables or sequences,
        -- to anyone but PUBLIC and the Data API roles (whom every migration revokes explicitly)
        OR (x.defaclnamespace=0 AND x.defaclobjtype IN ('r','S')
          AND x.defaclrole IN (SELECT datdba FROM pg_database WHERE datname=current_database()
            UNION SELECT nspowner FROM pg_namespace WHERE nspname='pool_platform_alerts')
          AND EXISTS (SELECT 1 FROM aclexplode(x.defaclacl) a WHERE a.grantee<>0 AND a.grantee<>x.defaclrole
            AND a.grantee NOT IN (SELECT oid FROM pg_roles WHERE rolname IN ('anonymous','authenticated')))))),
    ('alerts-acl-column-grants', EXISTS (SELECT 1 FROM pg_attribute a JOIN alert_relations c ON c.oid=a.attrelid
      WHERE a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL)),
    ('alerts-acl-backup-grants', EXISTS (SELECT 1 FROM backup_rel_grants a WHERE a.grantor<>a.relowner OR a.privilege_type<>'SELECT' OR a.is_grantable)),
    ('alerts-acl-schema', EXISTS (SELECT 1 FROM alert_schema_acl a WHERE
        a.grantor<>a.owner OR a.is_grantable OR NOT (
          (a.grantee=a.owner AND a.privilege_type IN ('CREATE','USAGE'))
          OR (a.grantee IN (SELECT oid FROM pg_roles WHERE rolname='pool_platform_alerts_sender') AND a.privilege_type='USAGE')
          OR (a.grantee IN (SELECT oid FROM backup_role) AND a.privilege_type='USAGE')))
      OR (EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='pool_platform_alerts')
        AND NOT ((SELECT count(*) FROM alert_schema_acl WHERE grantee=owner)=2
          AND (SELECT count(*) FROM alert_schema_acl WHERE grantee IN (SELECT oid FROM pg_roles WHERE rolname='pool_platform_alerts_sender'))=1))),
    ('alerts-acl-backup-coverage', NOT (
      ((SELECT count(*) FROM backup_rel_grants)=0 AND (SELECT count(*) FROM backup_schema_grants)=0)
      OR ((SELECT count(*) FROM alert_relations)>0
        AND (SELECT count(*) FROM backup_schema_grants)=1
        AND (SELECT count(*) FROM backup_rel_grants)=(SELECT count(*) FROM alert_relations)
        AND (SELECT count(DISTINCT id) FROM backup_rel_grants)=(SELECT count(*) FROM alert_relations)))),
    -- The Pool Alerts schema holds tables, sequences and indexes only (the digests cover those): no view, materialized
    -- view, foreign or partitioned table or type, and no trigger or rule on its tables, which could copy or show their rows.
    ('alerts-unreviewed-objects', EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='pool_platform_alerts' AND c.relkind NOT IN ('r','S','i'))
      OR EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='pool_platform_alerts' AND NOT t.tgisinternal)
      OR EXISTS (SELECT 1 FROM pg_rewrite r JOIN pg_class c ON c.oid=r.ev_class JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='pool_platform_alerts')
      -- no table inheritance in either direction (a parent elsewhere shows the alerts rows to whoever reads the parent)
      OR EXISTS (SELECT 1 FROM pg_inherits i JOIN pg_class c ON c.oid IN (i.inhrelid,i.inhparent) JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='pool_platform_alerts')
      -- routines of the Pool Alerts names are plain functions (an aggregate would also break the definitions in the digest)
      OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE (n.nspname='pool_platform_alerts' OR (n.nspname='public' AND p.proname LIKE 'pool\_platform\_alerts\_%')) AND p.prokind<>'f')),
    -- No view, materialized view or rule anywhere reads a Pool Alerts table (also through other views): whoever may read
    -- the view, or write to the table whose rule copies them, would read the push addresses and keys of devices.
    ('alerts-exposed-through-view', EXISTS (
      WITH RECURSIVE reads(oid) AS (
        SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='pool_platform_alerts' AND c.relkind IN ('r','S')
        UNION
        SELECT rw.ev_class FROM reads x JOIN pg_depend d ON d.refclassid='pg_class'::regclass AND d.refobjid=x.oid
          AND d.classid='pg_rewrite'::regclass JOIN pg_rewrite rw ON rw.oid=d.objid WHERE rw.ev_class<>x.oid)
      SELECT 1 FROM reads x JOIN pg_class v ON v.oid=x.oid JOIN pg_namespace vn ON vn.oid=v.relnamespace
      WHERE vn.nspname<>'pool_platform_alerts' OR v.relkind IN ('v','m'))),
    -- No view anyone but its owner may read, and no rule on any table, calls a SECURITY DEFINER function (also through
    -- other functions or views): it would run with the rights of the function owner for them, whatever the function reads
    -- (a function body cannot be checked here, its reach can).
    ('alerts-exposed-through-definer-call', EXISTS (SELECT 1 FROM definer_views v JOIN pg_class c ON c.oid=v.oid
        CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
        WHERE a.grantee<>c.relowner AND a.privilege_type='SELECT')
      OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class t ON t.oid=rw.ev_class JOIN pg_namespace tn ON tn.oid=t.relnamespace
        JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=rw.oid AND d.refclassid='pg_proc'::regclass
        WHERE rw.rulename<>'_RETURN' AND tn.nspname !~ '^(pg_catalog|information_schema)'
          AND d.refobjid IN (SELECT oid FROM definer_reach))),
    -- Every Pool Alerts object belongs to the owner of the schema (the digests write that owner as <owner>, so a change of
    -- owner would otherwise not show).
    ('alerts-ownership', EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='pool_platform_alerts' AND c.relowner<>n.nspowner)
      OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE (n.nspname='pool_platform_alerts' OR (n.nspname='public' AND p.proname LIKE 'pool\_platform\_alerts\_%'))
          AND p.proowner IS DISTINCT FROM (SELECT nspowner FROM pg_namespace WHERE nspname='pool_platform_alerts'))),
    ('sender-role-owns-objects', EXISTS (SELECT 1 FROM sender_role s JOIN pg_shdepend d ON d.refobjid=s.oid
      AND d.refclassid='pg_authid'::regclass AND d.deptype='o'
      AND d.dbid IN (0,(SELECT oid FROM pg_database WHERE datname=current_database()))
      WHERE NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE d.classid='pg_class'::regclass AND c.oid=d.objid AND n.nspname ~ '^pg_(toast_)?temp_')
        AND NOT EXISTS (SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace
          WHERE d.classid='pg_proc'::regclass AND f.oid=d.objid AND n.nspname ~ '^pg_temp_'))),
    -- A member of no role (pg_read_all_data, pg_write_all_data, the owner, ...), and nobody inherits or SETs into it
    -- except the ADMIN-only membership of the owner that PG16+ CREATEROLE gives on creation (as on Neon).
    ('sender-role-membership', EXISTS (SELECT 1 FROM sender_role s JOIN pg_auth_members m ON m.member=s.oid)),
    ('sender-role-assumable', EXISTS (SELECT 1 FROM sender_role s JOIN pg_auth_members m ON m.roleid=s.oid WHERE NOT (
      m.member=(SELECT datdba FROM pg_database WHERE datname=current_database())
      AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))),
    -- It may execute its own functions only: no function outside the Pool Alerts schema beyond what PUBLIC may (a SECURITY
    -- DEFINER function there runs as its owner).
    ('sender-role-executes-other-functions', EXISTS (SELECT 1 FROM sender_role s JOIN pg_proc p ON true JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)' AND n.nspname<>'pool_platform_alerts'
        AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid='pg_proc'::regclass AND e.objid=p.oid AND e.deptype='e')
        AND has_function_privilege(s.oid,p.oid,'EXECUTE') AND has_schema_privilege(s.oid,n.oid,'USAGE')
        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))),
    -- It may create nothing: a function it created in a schema on the search path of a SECURITY DEFINER function would
    -- run as the owner of that function.
    ('sender-role-create', EXISTS (SELECT 1 FROM sender_role s WHERE has_database_privilege(s.oid,current_database(),'CREATE')
      OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^(pg_toast|pg_temp)' AND has_schema_privilege(s.oid,n.oid,'CREATE')))),
    -- Everything that depends on the role is exactly what the migrations grant it: USAGE on the Pool Alerts schema and
    -- EXECUTE on its functions. Anything else (a grant elsewhere, a large object, a default privilege, an object in another
    -- database) is named here, and most of it would also stop the DROP ROLE of the rollback. Temporary objects of a
    -- session aside.
    ('sender-role-unreviewed-dependencies', EXISTS (SELECT 1 FROM sender_role s JOIN pg_shdepend d ON d.refobjid=s.oid AND d.refclassid='pg_authid'::regclass
      WHERE NOT (d.deptype='a' AND d.dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
        AND ((d.classid='pg_namespace'::regclass AND d.objid=(SELECT oid FROM pg_namespace WHERE nspname='pool_platform_alerts'))
          OR (d.classid='pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='pool_platform_alerts'))))
        AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE d.classid='pg_class'::regclass AND d.deptype='o' AND c.oid=d.objid AND n.nspname ~ '^pg_(toast_)?temp_')
        AND NOT EXISTS (SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace
          WHERE d.classid='pg_proc'::regclass AND d.deptype='o' AND f.oid=d.objid AND n.nspname ~ '^pg_temp_'))),
    -- Settings for one database override the reviewed role-wide ones (statement_timeout ...), which the digest covers.
    ('sender-role-database-settings', EXISTS (SELECT 1 FROM sender_role s JOIN pg_db_role_setting x ON x.setrole=s.oid AND x.setdatabase<>0)),
    -- No privilege on any relation anywhere (table, view, materialized view, foreign table, sequence, table or column)
    -- beyond what PUBLIC itself is granted, extension objects aside.
    ('sender-role-data-access', EXISTS (SELECT 1 FROM sender_role s JOIN pg_class c ON true JOIN pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL unnest(CASE WHEN c.relkind='S' THEN ARRAY['SELECT','USAGE','UPDATE']
        ELSE ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
          || CASE WHEN current_setting('server_version_num')::integer>=170000 THEN ARRAY['MAINTAIN'] ELSE ARRAY[]::text[] END END) AS p(priv)
      WHERE n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)' AND c.relkind IN ('r','p','v','m','f','S')
        AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid='pg_class'::regclass AND e.objid=c.oid AND e.deptype='e')
        AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(s.oid,c.oid,p.priv) ELSE has_table_privilege(s.oid,c.oid,p.priv) END
        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 's' ELSE 'r' END::"char",c.relowner))) a
          WHERE a.grantee=0 AND a.privilege_type=p.priv))
      OR EXISTS (SELECT 1 FROM sender_role s JOIN pg_attribute a ON a.attacl IS NOT NULL JOIN pg_class c ON c.oid=a.attrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(a.attacl) x
        WHERE n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)' AND x.grantee=s.oid))
  ) AS v(name, failed)
),
backup_policy AS (
  -- Validate before normalization: partial or excessive grants never match a reviewed state. The only ACL delta
  -- normalized below is a complete owner-issued, non-delegable SELECT on every reviewed alerts relation, with exactly one
  -- owner-issued schema USAGE.
  SELECT NOT EXISTS (SELECT 1 FROM policy_checks WHERE failed AND (name LIKE 'backup-%' OR name LIKE 'alerts-acl-%')) AS valid,
    NOT EXISTS (SELECT 1 FROM policy_checks WHERE failed AND (name LIKE 'sender-%' OR name IN ('alerts-ownership','alerts-unreviewed-objects','alerts-exposed-through-view','alerts-exposed-through-definer-call'))) AS roles_valid,
    coalesce((SELECT string_agg(name, ',' ORDER BY name COLLATE "C") FROM policy_checks WHERE failed),'') AS findings,
    CASE WHEN (SELECT count(*) FROM backup_rel_grants)=0 AND (SELECT count(*) FROM backup_schema_grants)=0
         THEN 'none' ELSE 'complete' END AS mode
),
acl AS (
  -- One line per privilege: grantee (the owner as <owner>, PUBLIC for 0), privilege, grantable. Grantor omitted.
  SELECT kind, id, string_agg(grantee||'='||privilege_type||CASE WHEN is_grantable THEN '*' ELSE '' END, ',' ORDER BY grantee COLLATE "C", privilege_type COLLATE "C") AS acl
  FROM (
    SELECT 'f' AS kind, p.oid AS id, CASE WHEN a.grantee=0 THEN 'PUBLIC' WHEN r.rolname IN (SELECT rolname FROM owner_names) OR a.grantee=p.proowner THEN '<owner>' ELSE r.rolname END AS grantee,
      a.privilege_type, a.is_grantable
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE n.nspname='pool_platform_alerts' OR (n.nspname='public' AND p.proname LIKE 'pool\_platform\_alerts\_%')
    UNION ALL
    SELECT 'r', c.oid, CASE WHEN a.grantee=0 THEN 'PUBLIC' WHEN r.rolname IN (SELECT rolname FROM owner_names) OR a.grantee=c.relowner THEN '<owner>' ELSE r.rolname END,
      a.privilege_type, a.is_grantable
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind='S' THEN 's' ELSE 'r' END::"char", c.relowner))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE n.nspname='pool_platform_alerts' AND c.relkind IN ('r','S')
      AND NOT ((SELECT valid FROM backup_policy) AND a.grantee IN (SELECT oid FROM backup_role)
               AND a.grantor=c.relowner AND a.privilege_type='SELECT' AND NOT a.is_grantable)
  ) x GROUP BY kind, id
),
functions AS (
  SELECT n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS id,
    CASE WHEN p.prokind='a' THEN 'aggregate' ELSE pg_get_functiondef(p.oid) END||'|'||coalesce((SELECT acl FROM acl WHERE kind='f' AND acl.id=p.oid),'') AS def
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='pool_platform_alerts' OR (n.nspname='public' AND p.proname LIKE 'pool\_platform\_alerts\_%')
),
relations AS (
  SELECT c.relname AS id, c.relkind::text||'|'||coalesce((SELECT acl FROM acl WHERE kind='r' AND acl.id=c.oid),'')||'|'||
    coalesce((SELECT string_agg(a.attname||' '||format_type(a.atttypid,a.atttypmod)||CASE WHEN a.attnotnull THEN ' not null' ELSE '' END||
      coalesce(' default '||pg_get_expr(d.adbin,d.adrelid),'')||CASE WHEN a.attidentity<>'' THEN ' identity '||a.attidentity::text ELSE '' END, ', ' ORDER BY a.attnum)
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),'')||'|'||
    coalesce((SELECT string_agg(pg_get_constraintdef(k.oid), '; ' ORDER BY pg_get_constraintdef(k.oid) COLLATE "C") FROM pg_constraint k WHERE k.conrelid=c.oid),'')||'|'||
    coalesce((SELECT string_agg(ix.def, '; ' ORDER BY ix.def COLLATE "C") FROM (SELECT regexp_replace(pg_get_indexdef(i.indexrelid),'^CREATE (UNIQUE )?INDEX \S+ ','CREATE \1INDEX ') AS def
      FROM pg_index i WHERE i.indrelid=c.oid) ix),'') AS def
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='pool_platform_alerts' AND c.relkind IN ('r','S')
),
triggers AS (
  SELECT t.tgname AS id, pg_get_triggerdef(t.oid)||'|'||t.tgenabled::text AS def FROM pg_trigger t
  WHERE t.tgname LIKE 'pool\_platform\_alerts\_%' AND NOT t.tgisinternal
),
sender AS (
  SELECT 'connlimit='||rolconnlimit||' super='||rolsuper||' createrole='||rolcreaterole||' createdb='||rolcreatedb||' inherit='||rolinherit||
    ' replication='||rolreplication||' bypassrls='||rolbypassrls||' config='||coalesce(array_to_string(ARRAY(SELECT s FROM unnest(rolconfig) AS s ORDER BY s COLLATE "C"),','),'') AS def,
    rolcanlogin AS can_login
  FROM pg_roles WHERE rolname='pool_platform_alerts_sender'
),
parts AS (
  SELECT
    encode(sha256(convert_to(coalesce((SELECT string_agg(id||'='||def, E'\n' ORDER BY id COLLATE "C") FROM functions),''),'UTF8')),'hex') AS functions_sha256,
    encode(sha256(convert_to(coalesce((SELECT string_agg(id||'='||def, E'\n' ORDER BY id COLLATE "C") FROM relations),''),'UTF8')),'hex') AS relations_sha256,
    encode(sha256(convert_to(coalesce((SELECT string_agg(id||'='||def, E'\n' ORDER BY id COLLATE "C") FROM triggers),''),'UTF8')),'hex') AS triggers_sha256,
    encode(sha256(convert_to(coalesce((SELECT def FROM sender),''),'UTF8')),'hex') AS sender_role_sha256,
    (SELECT count(*) FROM functions) AS functions, (SELECT count(*) FROM relations) AS relations, (SELECT count(*) FROM triggers) AS triggers,
    (SELECT can_login FROM sender) AS sender_can_login
)
SELECT 'schema_sha256='||CASE WHEN NOT (SELECT valid FROM backup_policy) THEN 'unreviewed-backup-acl'
    WHEN NOT (SELECT roles_valid FROM backup_policy) THEN 'unreviewed-role-privileges'
    ELSE encode(sha256(convert_to(functions_sha256||relations_sha256||triggers_sha256||sender_role_sha256,'UTF8')),'hex') END,
  'functions='||functions||' relations='||relations||' triggers='||triggers||' sender_can_login='||coalesce(sender_can_login::text,'no-role'),
  'functions_sha256='||functions_sha256, 'relations_sha256='||relations_sha256, 'triggers_sha256='||triggers_sha256,
  'sender_role_sha256='||sender_role_sha256,
  'backup_acl_mode='||(SELECT CASE WHEN valid THEN mode ELSE 'invalid' END FROM backup_policy),
  'policy_findings='||(SELECT findings FROM backup_policy)
FROM parts;
COMMIT;
