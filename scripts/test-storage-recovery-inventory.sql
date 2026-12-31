-- Aggregate-only, read-only evidence. Run separately against the exact verified
-- Test source and isolated local restore. Never return bucket rows or paths.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL timezone = 'UTC';
WITH relations AS (
 SELECT c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,
        pg_get_userbyid(c.relowner) AS owner_name,c.relacl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='storage' AND c.relname IN ('buckets','objects')
   AND c.relkind='r'
), policy_entries AS (
 SELECT jsonb_build_array(r.relname,p.polname,p.polcmd::text,p.polpermissive,
   (SELECT coalesce(jsonb_agg(role_name ORDER BY role_name),'[]'::jsonb)
    FROM (SELECT CASE WHEN x.role_oid=0 THEN 'PUBLIC' ELSE roles.rolname::text END AS role_name
          FROM unnest(p.polroles) x(role_oid) LEFT JOIN pg_roles roles ON roles.oid=x.role_oid) names),
   pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)) AS item
 FROM pg_policy p JOIN relations r ON r.oid=p.polrelid
)
SELECT jsonb_build_object(
 'format',1,
 'capturedAt',to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'bucketCount',(SELECT count(*) FROM storage.buckets),
 'publicBucketCount',(SELECT count(*) FROM storage.buckets WHERE public IS TRUE),
 'listingImagesPrivate',COALESCE((SELECT NOT public FROM storage.buckets WHERE id='listing-images'),false),
 'objectCount',(SELECT count(*) FROM storage.objects),
 'orphanMetadataCount',(SELECT count(*) FROM storage.objects o LEFT JOIN storage.buckets b ON b.id=o.bucket_id WHERE b.id IS NULL),
 'bucketsRls',COALESCE((SELECT relrowsecurity FROM relations WHERE relname='buckets'),false),
 'objectsRls',COALESCE((SELECT relrowsecurity FROM relations WHERE relname='objects'),false),
 'bucketSettingsSha256',encode(sha256(convert_to(
   (SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]'::jsonb)::text FROM storage.buckets b),'UTF8')),'hex'),
 'relationSecuritySha256',encode(sha256(convert_to(
   (SELECT coalesce(jsonb_agg(jsonb_build_array(relname,relrowsecurity,relforcerowsecurity,owner_name,relacl) ORDER BY relname),'[]'::jsonb)::text FROM relations),'UTF8')),'hex'),
 'policySha256',encode(sha256(convert_to(
   (SELECT coalesce(jsonb_agg(item ORDER BY item::text),'[]'::jsonb)::text FROM policy_entries),'UTF8')),'hex')
) AS inventory;
ROLLBACK;
