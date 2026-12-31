import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import gate from '../site-gate.js';

function fixture(){
  const config = {accessPass:randomUUID()};
  let rows = [];
  async function request(url, cookie='', body='', extra={}){
    const req = Object.assign(Readable.from([Buffer.from(body)]),{
      method:body?'POST':'GET',url,socket:{remoteAddress:'127.0.0.1'},
      headers:{host:'board.test',origin:'https://board.test','x-forwarded-for':'192.0.2.1',
        'content-type':'application/x-www-form-urlencoded',cookie,...extra}
    });
    const headers = {};
    const res = {setHeader(k,v){headers[k]=v},writeHead(code,h){this.status=code;Object.assign(headers,h)},end(){}};
    const allowed = await gate(req,res,config,()=>rows,r=>{rows=r});
    assert.ok(!Object.keys(headers).some(k=>k.toLowerCase()==='www-authenticate'));
    return {allowed,status:res.status,headers};
  }
  const login = async()=>{
    const r = await request('/site-login','','username=board&password='+config.accessPass);
    assert.equal(r.status,303);
    const value = r.headers['Set-Cookie'];
    assert.ok(value.includes('HttpOnly; Secure; SameSite=Lax; Max-Age=2592000'));
    assert.ok(!JSON.stringify(rows).includes(value.split('=')[1].split(';')[0]));
    return value.split(';')[0];
  };
  return {login,request,config,expire(){rows[0].until=0}};
}
test('document, missing session, wrong login and foreign origin never trigger native prompts',async()=>{
  const {request}=fixture();
  assert.equal((await request('/')).status,401);
  for(const path of ['/api/auth/status','/api/version','/assets/index.js'])
    assert.equal((await request(path)).status,403);
  assert.equal((await request('/site-login','','username=x&password=x')).status,403);
  assert.equal((await request('/site-login','','x',{origin:'https://else.test'})).status,403);
});
test('session survives repeated clicks but not secret rotation or expiry',async()=>{
  const f=fixture(),id=await f.login();
  for(const path of ['/','/api/version','/api/version','/assets/index.js'])
    assert.ok((await f.request(path,id)).allowed);
  f.config.accessPass=randomUUID();
  assert.ok(!(await f.request('/',id)).allowed);
  const other=fixture(),second=await other.login();
  other.expire();
  assert.ok(!(await other.request('/',second)).allowed);
});
test('logout revokes only this browser',async()=>{
  const {login,request}=fixture(),a=await login(),b=await login();
  assert.ok((await request('/api/auth/logout',a,'{}',{'x-repo-board':'1'})).allowed);
  assert.ok(!(await request('/',a)).allowed);
  assert.ok((await request('/',b)).allowed);
});

// A missing remote password is not an authenticated REST owner session.
test('REST owner verification fails closed for remote unconfigured or unavailable settings',()=>{
  const forwarded={socket:{remoteAddress:'127.0.0.1'},headers:{'x-repo-board':'1','x-forwarded-for':'192.0.2.1'}};
  const local={socket:{remoteAddress:'127.0.0.1'},headers:{'x-repo-board':'1'}};
  assert.equal(gate.verifySession(forwarded,{},()=>[]),false);
  assert.equal(gate.verifySession({...forwarded,headers:{...forwarded.headers,cookie:'__Host-board='+'a'.repeat(64)}},{accessPass:''},()=>[]),false);
  assert.equal(gate.verifySession(local,{},()=>[]),true);
  const configured={accessPass:'synthetic-pass',gateUser:'board'};
  assert.equal(gate.verifySession(forwarded,configured,()=>[]),false);
  const basic={...forwarded,headers:{...forwarded.headers,authorization:'Basic '+Buffer.from('board:synthetic-pass').toString('base64')}};
  assert.equal(gate.verifySession(basic,configured,()=>[]),true);
});
