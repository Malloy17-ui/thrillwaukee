import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { normalizeEvent, makeHandler } from '../netlify/lib/performance-store.mjs';
import { createSessionToken, COOKIE_NAME } from '../netlify/lib/admin-session.mjs';
const require = createRequire(import.meta.url);
const { calculate, scenario } = require('../admin-performance.js');

const sample = {
  name:'Example night', date:'2027-03-15', venue:'Test venue', status:'completed',
  target:200, attendance:120, onlineTickets:90, doorTickets:20, newContacts:33,
  ticketRevenue:2200, sponsorRevenue:250, otherRevenue:50, expenses:1250, marketingSpend:100, reserve:250,
};

test('event calculates gross, profit and four equal shares after retention', () => {
  assert.deepEqual(calculate(sample), {revenue:2500,profit:1250,owner:250,tickets:110});
  assert.equal(calculate({...sample,expenses:5000}).owner,0);
});

test('target calculator respects reserves, other revenue and cost', () => {
  assert.deepEqual(scenario({tickets:1000,price:35,sponsor:12000,other:0,cost:22000,reserve:5000}),
    {revenue:47000,profit:25000,owner:5000,needed:1000});
  assert.equal(scenario({tickets:0,price:0,sponsor:0,other:0,cost:0,reserve:0}).needed,null);
  assert.equal(scenario({tickets:0,price:0,sponsor:20000,other:0,cost:0,reserve:0}).needed,0);
});

test('validation rejects invalid dates, values and incomplete records', () => {
  assert.equal(normalizeEvent({...sample,attendance:null}).attendance,null);
  assert.throws(() => normalizeEvent({...sample,date:'2027-02-30'}));
  assert.throws(() => normalizeEvent({...sample,onlineTickets:1.5}));
  assert.throws(() => normalizeEvent({...sample,expenses:99}));
  assert.throws(() => normalizeEvent({...sample,sponsorRevenue:-10}));
  assert.throws(() => normalizeEvent({...sample,target:0}));
  assert.throws(() => normalizeEvent({...sample,name:' '}));
});

test('authenticated storage supports create, read, edit, stale-write protection and delete', async () => {
  process.env.ADMIN_PASSWORD='local-test-only';
  let entry = null;
  let version = 0;
  const store = {
    async getWithMetadata() { return entry; },
    async setJSON(key,data,options) {
      if (options.onlyIfNew && entry || options.onlyIfMatch && options.onlyIfMatch !== entry?.etag) return {modified:false};
      const etag = '"' + (++version) + '"';
      entry = {data: structuredClone(data), etag};
      return {modified:true,etag};
    }
  };
  const handler = makeHandler(() => store);
  const cookie = COOKIE_NAME + '=' + createSessionToken();
  const request = (body, authenticated = true, origin = 'https://example.test') => new Request('https://example.test/.netlify/functions/admin-performance',{
    method:body ? 'POST' : 'GET',
    headers:{...(authenticated ? {cookie} : {}),'content-type':'application/json',origin},
    ...(body ? {body:JSON.stringify(body)} : {}),
  });
  assert.equal((await handler(request(null,false))).status,401);
  assert.equal((await handler(request({action:'save',event:sample,revision:null},false))).status,401);
  assert.equal((await handler(request({action:'save',event:sample,revision:null},true,'https://wrong.test'))).status,403);
  let response = await handler(request(null));
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await response.json(),{events:[],revision:null});
  response = await handler(request({action:'save',event:sample,revision:null}));
  assert.equal(response.status,200);
  let result = await response.json();
  const id = result.events[0].id;
  assert.ok(id);
  assert.equal(result.events[0].attendance,120);
  assert.equal((await handler(request({action:'save',event:sample,revision:null}))).status,409);
  response = await handler(request({action:'save',event:{...sample,attendance:135},id,revision:result.revision}));
  assert.equal(response.status,200);
  result = await response.json();
  assert.equal(result.events[0].attendance,135);
  assert.equal((await handler(request(null))).status,200);
  response = await handler(request({action:'delete',id,revision:result.revision}));
  assert.deepEqual((await response.json()).events,[]);
});
