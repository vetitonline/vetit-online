// The product-only pilot is a deliberately narrower scope, not a public launch.
// Use the same selection for preparation and exact-public-read verification.
export const TEST_FIXTURE_SCOPES=Object.freeze(['initial','expanded','initial-products']);
export function selectTestFixtures(manifest,scope){
 if(!TEST_FIXTURE_SCOPES.includes(scope))throw Error('invalid_fixture_scope');
 const owners=new Map(manifest.ownerSlots.map(owner=>[owner.key,owner]));
 const included=spec=>scope==='expanded'||owners.get(spec.owner)?.phase==='initial';
 const products=manifest.products.filter(included);
 const services=scope==='initial-products'?[]:manifest.services.filter(included);
 // Fail closed if a scope unexpectedly loses its fixture cohort.
 if(scope==='initial-products'&&(products.length!==7||products.some(p=>p.owner!=='pilot-seller')))throw Error('invalid_product_pilot_manifest');
 return {products,services,serviceScopeIncluded:scope!=='initial-products'};
}
