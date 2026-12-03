import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as investing from "../src/lib/investing.ts";

const source = readFileSync(new URL("../src/app/api/investing/route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const fixedTime = "2026-12-03T12:00:00.000Z";
const transaction = {id:'buy',asset:'BTC',network:'bitcoin',side:'buy',quantity:2,priceUsd:100,feeUsd:2,date:'2026-12-03',note:'Synthetic'};
function harness() {
  let user: unknown = {uid:'owner',email:investing.INVESTING_ADMIN,email_verified:true};
  let row: {user_id:string;setting_key:string;data:Record<string,unknown>;updated_at:string}|null = null;
  let calls = 0;
  const db = { from(table:string) {
    calls++;
    assert.equal(table,'user_settings');
    let mode='read';let next:typeof row=null;const filters:Record<string,string>={};
    const query = {
      select: () => query,
      eq: (key:string,value:string) => {filters[key]=value;return query;},
      insert: (value:NonNullable<typeof row>) => {mode='insert';next=value;return query;},
      update: (value:NonNullable<typeof row>) => {mode='update';next=value;return query;},
      maybeSingle: async () => ({data:row&&row.user_id===filters.user_id&&row.setting_key===filters.setting_key?structuredClone(row):null,error:null}),
      then: (resolve:(r:unknown)=>unknown) => {
        if(mode==='insert'&&row) return Promise.resolve(resolve({data:null,error:{code:'23505'}}));
        if(mode==='update'&&(!row||row.user_id!==filters.user_id||row.setting_key!==filters.setting_key||row.updated_at!==filters.updated_at)) return Promise.resolve(resolve({data:[],error:null}));
        row=structuredClone(next);return Promise.resolve(resolve({data:[{updated_at:row!.updated_at}],error:null}));
      },
    };return query;
  }};
  const dependencies:Record<string,unknown>={
    'next/server':{NextResponse:{json:(body:unknown,init?:ResponseInit)=>Response.json(body,init)}},
    '@/lib/firebase-admin':{verifyFirebaseUser:async()=>user,readBoundedJson:async(r:Request)=>({data:await r.json()})},
    '@/lib/supabase-admin':{getSupabaseAdminClient:()=>db},
    '@/lib/investing':investing,
  };
  const routeModule={exports:{} as {GET:(r:Request)=>Promise<Response>;PUT:(r:Request)=>Promise<Response>}};
  class Clock extends Date { constructor(value: string | number = fixedTime){super(value);} static now(){return Date.parse(fixedTime);} }
  new Function('require','exports','Date','Buffer',compiled)((name:string)=>{assert.ok(name in dependencies);return dependencies[name];},routeModule.exports,Clock,Buffer);
  const put=(book:unknown,version:unknown)=>routeModule.exports.PUT(new Request('https://test/api/investing',{method:'PUT',body:JSON.stringify({book,version})}));
  return {api:routeModule.exports,put,setUser:(v:unknown)=>{user=v;},setRow:(v:NonNullable<typeof row>)=>{row=v;},getRow:()=>row,getCalls:()=>calls};
}
test('save, reload and edit preserve amounts and unrelated preferences',async()=>{
  const h=harness();h.setRow({user_id:'owner',setting_key:'preferences',data:{rules:{keep:true}},updated_at:'2026-12-02T00:00:00.000Z'});
  const book={...investing.emptyInvestingBook(),transactions:[transaction]};
  const saved=await h.put(book,'2026-12-02T00:00:00.000Z');assert.equal(saved.status,200);
  const reloaded=await (await h.api.GET(new Request('https://test'))).json();assert.deepEqual(reloaded.book,book);
  const edited={...book,transactions:[{...transaction,quantity:3,note:'Edited'}]};
  const result=await h.put(edited,reloaded.version);assert.equal(result.status,200);
  assert.deepEqual(h.getRow()?.data.rules,{keep:true});
  assert.deepEqual((await (await h.api.GET(new Request('https://test'))).json()).book,edited);
});
test('every successful edit changes version, including saves in the same millisecond',async()=>{
  const h=harness();const book={...investing.emptyInvestingBook(),transactions:[transaction]};
  const first=await (await h.put(book,null)).json();
  const second=await h.put({...book,transactions:[{...transaction,quantity:3}]},first.version);assert.equal(second.status,200);
  assert.notEqual((await second.json()).version,first.version);
  assert.equal((await h.put(book,first.version)).status,409);
});
test('anonymous, other accounts and unverified owner cannot read or save',async()=>{
  for(const user of [null,{uid:'other',email:'other@example.com',email_verified:true},{uid:'owner',email:investing.INVESTING_ADMIN,email_verified:false}]){
    const h=harness();h.setUser(user);
    assert.equal((await h.api.GET(new Request('https://test'))).status,404);
    assert.equal((await h.put(investing.emptyInvestingBook(),null)).status,404);
    assert.equal(h.getCalls(),0);
  }
});
test('invalid sale cannot write; stale saves do not overwrite records',async()=>{
  const h=harness();assert.equal((await h.put({...investing.emptyInvestingBook(),transactions:[{...transaction,side:'sell'}]},null)).status,400);
  const first=await h.put(investing.emptyInvestingBook(),null);assert.equal(first.status,200);
  assert.equal((await h.put(investing.emptyInvestingBook(),null)).status,409);
});
