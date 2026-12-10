// In-memory synthetic PostgreSQL only. Never accepts a database connection.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFourteenPackage, buildFourteenStep, schemaFingerprintSql } from '../scripts/fourteen-step-executor.mjs';
import { buildAtomicPlan } from '../scripts/onboarding-atomic-plan.mjs';
import { buildCataloguePlan } from '../scripts/catalogue-release-plan.mjs';
import { syntheticSupabaseSchema } from './synthetic-supabase-schema.mjs';

const runtime = process.env.VETIT_PGLITE_MODULE ?? '';
assert.ok(process.argv[2] === '--run-memory' && path.isAbsolute(runtime), 'Explicit in-memory rehearsal and PGlite module path required');
const { PGlite } = await import(pathToFileURL(runtime));
const { pg_trgm } = await import(new URL('./contrib/pg_trgm.js', pathToFileURL(runtime)));
const db = new PGlite({ extensions: { pg_trgm } });
const release = 'supabase/test-project/releases/';
const frozen = release + 'vetit-test-20261021-r1';
const pkg = readFourteenPackage(frozen);
const read = file => fs.readFileSync(file, 'utf8');
const scalar = async (sql, args) => Object.values((await db.query(sql, args)).rows[0])[0];
const executorRole = 'vetit_test_admin';
const testProject = 'apfyfmokcynqiaxqvvxx';
let rehearsalFailed = false;

function approvalFixture() {
  const timestamp = new Date().toISOString();
  return { executorRole, backup: {
    projectId: testProject, verified: true, successfulAt: timestamp, inspectedAt: timestamp, retentionHours: 24,
    evidenceRef: 'Synthetic rehearsal only', restoreProcedureRef: 'No hosted backup or restore performed',
  } };
}

async function asUser(identity, action, claims = {}) {
  await db.exec('begin');
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [identity, JSON.stringify(claims)]);
    await db.exec('set local role authenticated');
    const result = await action();
    await db.exec('commit');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}

try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create role ${executorRole} superuser; set role ${executorRole}; create schema extensions; ${syntheticSupabaseSchema}`);
  for (const foundation of pkg.manifest.foundationPreserve) await db.exec(read(foundation.path));
  // Rehearse the already-installed reader schema as well as its anonymous ACL.
  // The synthetic ledger below still uses the frozen sequence for all DDL checks.
  for (const file of [
    'supabase/migrations/20261024134913_public_catalogue_page.sql',
    'supabase/migrations/20261024151034_catalogue_indexed_search_cursor.sql',
    'supabase/test-project/development/20261205104935_test_catalogue_anon_membership_policy_dependencies.sql',
  ]) await db.exec(read(file));
  await db.exec('create schema supabase_migrations;create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[])');
  for (const record of pkg.manifest.foundationPreserve) {
    await db.query("insert into supabase_migrations.schema_migrations values($1,$2,array['synthetic foundation']);", [record.version, record.name]);
  }
  await db.exec('set search_path=pg_catalog,public');
  for (let step = 1; step <= pkg.steps.length; step++) {
    const plan = buildFourteenStep(frozen, { ...approvalFixture(), step, preflight: {
      projectId: testProject, reviewed: true, observedAt: new Date().toISOString(), prefix: step - 1,
      schemaHash: await scalar(schemaFingerprintSql),
      evidenceRef: 'Synthetic schema only',
    } });
    if (step === 7) {
      const before = await scalar(schemaFingerprintSql);
      const ledgerCount = () => scalar('select count(*)::int from supabase_migrations.schema_migrations');
      const count = await ledgerCount();
      const boundary = '-- FAULT_TEST_BOUNDARY: production builder never injects failures.';
      assert.ok(plan.sql.includes(boundary));
      await assert.rejects(db.exec(plan.sql.replace(boundary, "raise exception 'Local recovery rehearsal';")), /Local recovery rehearsal/);
      await db.exec('rollback');
      assert.equal(await scalar(schemaFingerprintSql), before);
      assert.equal(await ledgerCount(), count);
      assert.equal(await scalar('select max(step) from vetit_release_executor.steps'), step - 1);
      console.log('PASS interrupted prerequisite rolled back its DDL and preserved the migration ledger');
    }
    try { await db.exec(plan.sql); }
    catch (error) { throw Error(`Prerequisite ${step} failed: ${error.message}`); }
  }
  console.log('PASS fourteen frozen workflow prerequisites');
  await db.exec(buildAtomicPlan(release + 'vetit-onboarding-20261022-r2', approvalFixture()).sql);
  await db.exec(`set vetit.verified_test_project='${testProject}'`);
  await db.exec(buildCataloguePlan(release + 'vetit-catalogue-20261022-r1', approvalFixture()).sql);
  console.log('PASS onboarding and revision-aware catalogue migrations');

  const seller = '50000000-0000-4000-8000-000000000001';
  const outsider = '50000000-0000-4000-8000-000000000002';
  const reviewer = '50000000-0000-4000-8000-000000000003';
  for (const id of [seller, outsider]) {
    await db.query("insert into auth.users(id,raw_user_meta_data,raw_app_meta_data) values($1,'{}','{}')", [id]);
  }
  await db.exec(read('supabase/test-project/development/catalogue-mobile-test-seed.sql'));
  await db.exec(read('supabase/test-project/development/marketplace-launch-taxonomy.sql'));
  const category = await scalar("select id from public.categories where slug='feeding-accessories'");
  const species = await scalar("select id from public.animal_species where slug='dogs'");
  const business = await asUser(seller, () => scalar("select public.create_seller_business('Synthetic workflow seller',null,'individual','seller@example.invalid',null,null)"));
  const save = (id, revision, slug = 'synthetic-feeding-bowl') => scalar(`select public.save_seller_product_v2(
    $1,$2,'Feeding Bowl',$6,'Synthetic only',$3,array[$4]::uuid[],49900,'[]',$5)`,
    [id, business, category, species, revision, slug]);
  const draft = await asUser(seller, () => save(null, null));
  assert.ok(draft.listingId && draft.revision);
  await assert.rejects(asUser(outsider, () => save(draft.listingId, draft.revision)), /access denied/i);
  await db.exec('begin;set local role anon;');
  assert.equal(await scalar("select count(*)::int from public.listings where slug='synthetic-feeding-bowl'"), 0);
  assert.equal(await scalar('select count(business_id)::int from public.business_memberships'), 0);
  assert.deepEqual(await scalar("select public.read_public_catalogue_page()->'products'"), []);
  await db.exec('rollback');
  console.log('PASS synthetic seller onboarding, revision-aware draft save, outsider denial and anonymous draft exclusion');

  // Provision only an in-memory scoped reviewer. No evidence is manufactured.
  const reviewerClaims = { app_metadata: { vetit_reviewer: true } };
  await db.query("insert into auth.users(id,raw_user_meta_data,raw_app_meta_data) values($1,'{}',$2)", [reviewer, JSON.stringify(reviewerClaims.app_metadata)]);
  await db.query('insert into vetit_moderation.reviewers(profile_id,enabled) values($1,true)', [reviewer]);
  await db.query(`insert into vetit_moderation.reviewer_scopes(profile_id,business_id,can_review,can_publish,enabled,expires_at)
    values($1,$2,true,true,true,now()+interval '1 hour')`, [reviewer, business]);
  const sellerCase = await asUser(seller, () => scalar("select public.moderation_open('seller',$1)", [business]));
  await assert.rejects(asUser(outsider, () => scalar("select public.moderation_open('seller',$1)", [business])), /Subject access denied/);
  const screened = await asUser(reviewer, () => scalar("select public.moderation_decide($1,$2,'screen',gen_random_uuid())",
    [sellerCase.caseId, sellerCase.version]), reviewerClaims);
  assert.equal(screened.state, 'screened');
  await assert.rejects(asUser(reviewer, () => scalar("select public.moderation_decide($1,$2,'approve',gen_random_uuid())",
    [screened.caseId, screened.version]), reviewerClaims), /Mandatory screening has not passed/);
  assert.equal(await scalar('select verification_status from public.businesses where id=$1', [business]), 'pending');
  console.log('PASS scoped reviewer screening and denial of approval without evidence');

  const imagePath = `${business}/${draft.listingId}/50000000-0000-4000-8000-000000000004.png`;
  const reserve = () => db.query('insert into public.listing_images(listing_id,storage_object_path,alt_text) values($1,$2,$3)',
    [draft.listingId, imagePath, 'Synthetic reservation without upload']);
  await assert.rejects(asUser(outsider, reserve), /catalog access|row-level security/i);
  await asUser(seller, reserve);
  const submit = (id, revision) => scalar('select public.submit_seller_product_v2($1,$2,$3)', [business, id, revision]);
  await assert.rejects(asUser(seller, () => submit(draft.listingId, draft.revision)), /Catalogue changed/);
  const revision = await scalar('select catalogue_revision::text from public.listings where id=$1', [draft.listingId]);
  await assert.rejects(asUser(seller, () => submit(draft.listingId, revision)), /incomplete product photo reservations/i);
  await db.query(`insert into vetit_moderation.policies(version,subject_kind,market,category_id,classification)
    values('synthetic-product-policy','product','IN',$1,'ordinary')`, [category]);
  const cleanDraft = await asUser(seller, () => save(null, null, 'synthetic-bowl-without-reservation'));
  const receipt = await asUser(seller, () => submit(cleanDraft.listingId, cleanDraft.revision));
  assert.ok(BigInt(receipt.revision) > BigInt(cleanDraft.revision));
  assert.equal(await scalar('select moderation_status from public.listings where id=$1', [cleanDraft.listingId]), 'submitted');
  const productCase = await asUser(reviewer, () => scalar("select public.moderation_open('product',$1)", [cleanDraft.listingId]), reviewerClaims);
  const productScreen = await asUser(reviewer, () => scalar("select public.moderation_decide($1,$2,'screen',gen_random_uuid())",
    [productCase.caseId, productCase.version]), reviewerClaims);
  assert.ok(productScreen.reasons.includes('IMAGES_REQUIRED'));
  assert.ok(productScreen.reasons.includes('SELLER_NOT_VERIFIED'));
  await db.exec('begin;set local role anon;');
  assert.deepEqual(await scalar("select public.read_public_catalogue_page()->'products'"), []);
  await db.exec('rollback');
  console.log('PASS image reservation ownership, stale revision and incomplete upload denials, and submission of a separate clean draft');
} catch (error) {
  rehearsalFailed = true;
  console.error(error.message);
} finally {
  await db.close();
}
if (rehearsalFailed) process.exitCode = 1;
