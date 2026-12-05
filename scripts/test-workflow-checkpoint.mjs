import { createHash } from 'node:crypto';

// Observed on Vetit Online Test after c444a26. These are the hosted ledger
// bytes, which may differ from local payloads because of the original installer.
const checkpoint = [
  ['20261008223605', 'vetit_marketplace_baseline_20261009000000', '59e66cfd4d5bd6d4a2654b8f249fb1d105f9a01ba50836a6b7fc7172ae14997f'],
  ['20261008233606', 'vetit_business_private_fields', '7db897e8080df2e79b819c632f1d1fb896671af88e7505b390c64a97a079ad56'],
  ['20261009000613', 'vetit_seller_backend_foundation', '80260cb7a9f6564348eed4008a21efe2fc5a1c87a509354f3a959a41d1879ff9'],
  ['20261009082833', 'vetit_seller_security_hardening', '3d9580ccdf22335caa32977b7c965270c442098401c919b676f87c44ff4c4fba'],
  ['20261205104248', 'vetit_20261024134913_public_catalogue_page', '2d6f15b7d2d80ac0f0de65990bf2025452cc91aa2428f5a2b41e938884c56a3f'],
  ['20261205104431', 'vetit_20261024151034_catalogue_indexed_search_cursor', 'e35e620351bb519b962e3232c7560034507fc2eb9e3847244fec9b5c280e8521'],
  ['20261205105137', 'vetit_20261205104935_test_catalogue_anon_membership_policy_dependencies', 'ac7a964bc7939e733cc3d426e69beee45d57870225eb4f59ee2103e83ce315cf'],
];
const catalogueVersions = checkpoint.slice(4).map(([version]) => version);

// Only the three exact, independently applied reader entries are outside
// the frozen workflow prefix. Any other extra or missing entry is drift.
export function workflowLedger(rows, hostedCheckpoint = false) {
  if (!hostedCheckpoint) return rows;
  if (!Array.isArray(rows)) throw Error('Hosted Test ledger required');
  for (const [version, name, sha] of checkpoint) {
    const matches = rows.filter(row => row.version === version);
    const row = matches[0];
    if (matches.length !== 1 || row.name !== name || row.statements?.length !== 1 ||
        typeof row.statements[0] !== 'string' ||
        createHash('sha256').update(row.statements[0]).digest('hex') !== sha) {
      throw Error(`Hosted Test checkpoint drift: ${version}`);
    }
  }
  return rows.filter(row => !catalogueVersions.includes(row.version));
}

export function workflowLedgerSql(hostedCheckpoint = false) {
  if (!hostedCheckpoint) return { where: '', verify: '' };
  const where = ` where version not in (${catalogueVersions.map(version => `'${version}'`).join(',')})`;
  const verify = checkpoint.map(([version, name, sha]) =>
    `if not exists(select 1 from supabase_migrations.schema_migrations
        where version='${version}' and name='${name}' and cardinality(statements)=1
          and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1],'UTF8')),'hex')='${sha}')
      then raise exception 'Hosted Test checkpoint drift: ${version}';end if;`).join('\n');
  return { where, verify };
}
