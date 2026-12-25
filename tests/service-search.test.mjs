import test from 'node:test';
import assert from 'node:assert/strict';
import {
  haversineDistanceKm,
  matchServiceLocation,
  normalizePostalCode,
  normalizeServiceSearch,
  ServiceSearchError, serviceCategoryBranch, serviceCategoryOptions, serviceSearchBounds, serviceCoverageNotice, serviceEmptyNotice,
} from '../src/lib/services/service-search.js';

const publicLocation = {
  country_code: 'IN', is_public: true, is_active: true,
  city: 'Pune', locality: 'Koregaon Park', postal_code: '411 001', latitude: 18.5362, longitude: 73.8939,
};

test('shared service search normalizes India defaults and bounds location/radius input', () => {
  assert.deepEqual(normalizeServiceSearch(new URLSearchParams('city=%20Pune%20&postalCode=411-001')), {
    category: '', city: 'Pune', locality: '', postalCode: '411-001', countryCode: 'IN',
    latitude: null, longitude: null, radiusKm: null, limit: 60,
  });
  assert.throws(() => normalizeServiceSearch({ latitude: 91, longitude: 0 }), ServiceSearchError);
  assert.throws(() => normalizeServiceSearch({ latitude: 18, radiusKm: 25 }), ServiceSearchError);
  assert.throws(() => normalizeServiceSearch({ latitude: 18, longitude: 73, radiusKm: 101 }), ServiceSearchError);
  assert.throws(() => normalizeServiceSearch({ postalCode: '*%' }), ServiceSearchError);
  assert.throws(() => normalizeServiceSearch({ latitude: false, longitude: 73 }), ServiceSearchError);
  assert.throws(() => normalizeServiceSearch({ limit: true }), ServiceSearchError);
});

test('service discovery filters public locations by city, locality, postcode and country without exposing coordinates', () => {
  const search = normalizeServiceSearch({ city: 'pun', locality: 'Koregaon', postalCode: '4110', countryCode: 'IN' });
  assert.deepEqual(matchServiceLocation(publicLocation, search), { matches: true, distanceKm: null });
  assert.equal(normalizePostalCode('411 001'), normalizePostalCode('411-001'));
  assert.equal(matchServiceLocation({ ...publicLocation, country_code: 'GB' }, search).matches, false);
  assert.equal(matchServiceLocation({ ...publicLocation, is_public: false }, search).matches, false);
});

test('distance search uses a bounded Haversine radius and returns only a rounded distance', () => {
  const search = normalizeServiceSearch({ latitude: 18.5362, longitude: 73.8939, radiusKm: 10 });
  assert.deepEqual(matchServiceLocation(publicLocation, search), { matches: true, distanceKm: 0 });
  assert.equal(matchServiceLocation({ ...publicLocation, latitude: 19.076, longitude: 72.8777 }, search).matches, false);
  assert.ok(haversineDistanceKm(18.5362, 73.8939, 19.076, 72.8777) > 100);
  assert.deepEqual(matchServiceLocation({ ...publicLocation, latitude: null, longitude: null }, search), { matches: false, distanceKm: null });
});

test('service category selection traverses all active descendants and handles missing or cyclic links',()=>{
  const rows=[{id:'root',slug:'vet',parent_id:null},{id:'child',slug:'diagnostics',parent_id:'root'},
    {id:'deep',slug:'imaging',parent_id:'child'},{id:'other',slug:'grooming',parent_id:null},
    {id:'sibling',slug:'nails',parent_id:'other'}];
  assert.deepEqual(serviceCategoryBranch(rows,'vet'),['root','child','deep']);
  assert.deepEqual(serviceCategoryBranch(rows,'diagnostics'),['child','deep']);
  assert.deepEqual(serviceCategoryBranch(rows,'imaging'),['deep']);
  assert.deepEqual(serviceCategoryBranch(rows,'no-longer-active'),[]);
  assert.deepEqual(serviceCategoryBranch([{id:'a',slug:'a',parent_id:'b'},{id:'b',slug:'b',parent_id:'a'}],'a'),['a','b']);
});
test('server-owned service category labels distinguish identical leaf names without inventing parents',()=>{
  const cats=[{slug:'vet',name:'Veterinary',parentSlug:null},{slug:'diag',name:'Diagnostics',parentSlug:'vet'},
    {slug:'img',name:'Imaging',parentSlug:'diag'},{slug:'farm',name:'Livestock',parentSlug:null},
    {slug:'farm-img',name:'Imaging',parentSlug:'farm'},{slug:'orphan',name:'Other',parentSlug:'missing'},
    {slug:'cycle-a',name:'A',parentSlug:'cycle-b'},{slug:'cycle-b',name:'B',parentSlug:'cycle-a'}];
  assert.deepEqual(serviceCategoryOptions(cats).map(c=>c.label),['Veterinary','Veterinary › Diagnostics','Veterinary › Diagnostics › Imaging','Livestock','Livestock › Imaging','Other','A','B']);
  assert.equal(cats[2].label,undefined);
});
test('nearby query windows conservatively contain every matching point including polar and dateline cases',()=>{
  const rad=Math.PI/180, earth=6371.0088;
  const destination=(lat,lon,d,b)=>{
    const phi=lat*rad,theta=b*rad,angular=d/earth;
    const next=Math.asin(Math.sin(phi)*Math.cos(angular)+Math.cos(phi)*Math.sin(angular)*Math.cos(theta));
    const nextLon=lon*rad+Math.atan2(Math.sin(theta)*Math.sin(angular)*Math.cos(phi),Math.cos(angular)-Math.sin(phi)*Math.sin(next));
    return {latitude:next/rad,longitude:((nextLon/rad+540)%360)-180};
  };
  for(const [latitude,longitude,radiusKm] of [[18.5,73.9,25],[0,0,100],[80,15,50],[-80,-15,50],[89.9,15,100],[0,179.99,25],[0,-179.99,25]]){
    const input=normalizeServiceSearch({latitude,longitude,radiusKm}),box=serviceSearchBounds(input);
    for(let bearing=0;bearing<360;bearing+=5){
      const point=destination(latitude,longitude,radiusKm*0.9999,bearing);
      assert.ok(point.latitude>=box.minLatitude&&point.latitude<=box.maxLatitude,JSON.stringify({point,box}));
      if(box.minLongitude!==null)assert.ok(point.longitude>=box.minLongitude&&point.longitude<=box.maxLongitude,JSON.stringify({point,box}));
      assert.equal(matchServiceLocation({...publicLocation,...point},input).matches,true);
    }
  }
  assert.equal(serviceSearchBounds(normalizeServiceSearch({city:'Pune'})),null);
  assert.equal(serviceSearchBounds(normalizeServiceSearch({latitude:0,longitude:179.99,radiusKm:25})).minLongitude,null);
  assert.equal(serviceSearchBounds(normalizeServiceSearch({latitude:89.9,longitude:15,radiusKm:100})).maxLongitude,null);
  assert.ok(Number.isFinite(haversineDistanceKm(0,0,0,180)));
});
test('malformed provider coordinates and private location flags cannot appear as nearby results',()=>{
  const input=normalizeServiceSearch({latitude:18.5362,longitude:73.8939,radiusKm:10});
  for(const bad of [{latitude:378.5362},{longitude:433.8939},{is_public:'true'},{is_active:1}]){
    assert.deepEqual(matchServiceLocation({...publicLocation,...bad},input),{matches:false,distanceKm:null});
  }
  const decimal=normalizeServiceSearch({latitude:0,longitude:0,radiusKm:5.06});
  const within=matchServiceLocation({...publicLocation,latitude:5.055/6371.0088*180/Math.PI,longitude:0},decimal);
  assert.equal(within.matches,true);assert.ok(within.distanceKm<=decimal.radiusKm);
  assert.match(serviceCoverageNotice(true,0),/More matching providers may exist/);
  assert.match(serviceCoverageNotice(true,5),/limited set/);
  assert.equal(serviceCoverageNotice(false,0),null);
});

test('successful empty service responses distinguish no published services, filters, radius and bounded coverage',()=>{
  assert.equal(serviceEmptyNotice().title,'No services available yet');
  assert.match(serviceEmptyNotice().message,/when their service listings are published/);
  assert.match(serviceEmptyNotice({filtered:true}).message,/Clear the filters/);
  assert.match(serviceEmptyNotice({nearby:true,filtered:true}).message,/wider radius/);
  for(const options of [{},{filtered:true},{nearby:true}]) {
    const notice=serviceEmptyNotice({...options,truncated:true});
    assert.equal(notice.title,'Limited search results');
    assert.match(notice.message,/More matching providers may exist/);
  }
});
