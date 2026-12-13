const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, scryptSync, createHash } = require('node:crypto');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { createDatabaseFixture } = require('../helpers/database-fixture.cjs');
const { directory: temporaryDirectory, databasePath } = createDatabaseFixture();
process.env.NODE_ENV = 'test';
process.env.SQLITE_DATABASE_PATH = databasePath;
const { createAuth, loadUsers, hashOptions } = require('../../src/security/auth');
const { createApp } = require('../../src/app');
const { sequelize, models } = require('../../src/models');
const engine = require('../../src/services/elasticsearch');
const { reconcilePending } = require('../../src/services/search-sync');
const { searchConfiguration } = require('../../src/libs/elasticsearch');
const roleNames = ['viewer', 'editor', 'admin'];
const password = randomBytes(24).toString('base64url');
const users = roleNames.map(role => {
  const salt = randomBytes(16);

  return { username: role, role, salt: salt.toString('hex'), hash: scryptSync(password, salt, 64, hashOptions).toString('hex') };
});
let clock = 1000000;
let server, base;
const tokens = {};
const origin = 'http://127.0.0.1:4187';
const resources = ['articles', 'authors', 'categories', 'comments', 'authorships'];
let engineCalls = 0, blocked = false;
const names = ['Article','Author','Category','Comment','Authorship','ArticleCategory','SearchPendingArticle'];

async function rows() {
  const values = await Promise.all(names.map(name => models[name].findAll({raw:true})));

  return values.map(items => createHash('sha256').update(JSON.stringify(items.map(row => JSON.stringify(row)).sort())).digest('hex'));
}

let before;

async function call(method, route, role, body, extra = {}) {
  const headers = { ...extra };

  if (role) headers.Authorization = 'Bearer ' + (tokens[role] || role);

  if (body !== undefined && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(base + '/api' + route, { method, headers, body, redirect:'manual' });
  const raw = await response.text();
  const data = raw && JSON.parse(raw);

  return { status:response.status, headers:response.headers, data };
}

test.before(async () => {
  await sequelize.sync();
  before = await rows();
  engine.requireWritableIndex = async () => {};
  engine.countDocuments = () => models.Article.count();
  engine.indexDocument = async () => {
    engineCalls++;

    if (blocked) throw new Error('synthetic search write failure');
  };
  engine.bulkIndexDocument = engine.indexDocument;
  engine.removeIndexDocument = engine.indexDocument;
  engine.client = { search: async () => {
    engineCalls++;

    return { body: { timed_out:false, took:1, _shards:{failed:0}, hits:{total:{value:0,relation:'eq'},hits:[]} } };
  } };
  server = createApp(createAuth(users,{now:()=>clock,ttl:60000}), [origin]).listen(0,'127.0.0.1');
  await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));

  await sequelize.close();
  fs.rmSync(temporaryDirectory,{recursive:true,force:true});
});
test('private configuration and secure search transport requirements', () => {
  const file = path.join(temporaryDirectory,'users.json');
  fs.writeFileSync(file,JSON.stringify(users),{mode:0o600});
  assert.equal(loadUsers(file).length,3);
  fs.chmodSync(file,0o644);
  assert.throws(()=>loadUsers(file),/permissions/);
  assert.throws(()=>createAuth([{...users[0],role:'owner'}]),/Invalid/);

  for (const config of [
    {NODE_ENV:'production'},
    {NODE_ENV:'production',ELASTICSEARCH_URL:'http://127.0.0.1:9200',defaultIndex:'articles'},
    {ELASTICSEARCH_URL:'http://remote.invalid:9200'},
    {ELASTICSEARCH_URL:'https://embedded:invalid@remote.invalid'},
    {ELASTICSEARCH_URL:'https://remote.invalid',defaultIndex:'*'},
    {NODE_ENV:'production',ELASTICSEARCH_URL:'https://remote.invalid',defaultIndex:'articles'}
  ]) assert.throws(()=>searchConfiguration(config));

  const config = searchConfiguration({NODE_ENV:'production',ELASTICSEARCH_URL:'https://remote.invalid',defaultIndex:'articles',ELASTICSEARCH_USERNAME:'test',ELASTICSEARCH_PASSWORD:'disposable'});
  assert.equal(config.options.ssl.rejectUnauthorized,true);
});
test('login failure is generic; valid sessions have identity and no-store', async () => {
  const unknownUserResponse = await call('POST','/auth/login',null,{username:'unknown',password});
  const invalidPasswordResponse = await call('POST','/auth/login',null,{username:'viewer',password:'invalid'});
  assert.equal(unknownUserResponse.status,401); assert.equal(unknownUserResponse.data.code,'INVALID_CREDENTIALS'); assert.equal(invalidPasswordResponse.data.code,unknownUserResponse.data.code);

  for (const role of roleNames) {
    const result = await call('POST','/auth/login',null,{username:role,password});
    assert.equal(result.status,200);
    assert.equal(result.headers.get('cache-control'),'no-store');
    assert.deepEqual(result.data.user,{username:role,role});
    assert.ok(typeof result.data.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(result.data.token), 'session token shape');
    tokens[role]=result.data.token;
    assert.deepEqual((await call('GET','/auth/me',role)).data,{user:{username:role,role}});
  }
});
test('unauthenticated requests and forged sessions cannot read or mutate', async () => {
  const prior = engineCalls;

  for (const resource of resources) {
    for (const [method,suffix] of [['GET',''],['HEAD','/1'],['POST',''],['PUT','/1'],['PATCH','/1'],['DELETE','/1']]) {
      assert.equal((await call(method,'/'+resource+suffix,null)).status,401);
      assert.equal((await call(method,'/'+resource+suffix,'invalid-session')).status,401);
    }
  }

  assert.equal((await call('GET','/search/articles',null)).status,401);
  assert.equal(engineCalls,prior);
  assert.deepEqual(await rows(),before);
});
test('all roles read five resources and search; forbidden writes never reach SQL or index',async()=>{
  for (const role of roleNames) {
    for (const resource of resources) assert.equal((await call('GET','/'+resource+'?take=1&showTotal=true',role)).status,200);

    assert.equal((await call('GET','/search/articles?q=synthetic',role)).status,200);
  }

  const prior=engineCalls;

  for (const resource of resources) {
    for(const [method,suffix] of [['POST',''],['PUT','/1'],['PATCH','/1'],['DELETE','/1']]) assert.equal((await call(method,'/'+resource+suffix,'viewer',{})).status,403);

    assert.equal((await call('DELETE','/'+resource+'/1','editor')).status,403);

    for(const role of roleNames) for(const method of ['GET','HEAD']) assert.equal((await call(method,'/'+resource+'/1/delete',role)).status,404);
  }

  assert.equal(engineCalls,prior);
  assert.deepEqual(await rows(),before);
});
test('filtered lists and relational article navigation return exact seeded records', async () => {
  const prior = engineCalls;

  for (const [route, expectedTotal] of [
    ['/articles?title=fictional&showTotal=true&loadRelation=true', 1],
    ['/articles?title=absent&showTotal=true', 0],
    ['/authors?name=Demo%20Writer&showTotal=true', 1],
    ['/categories?title=Engineering&showTotal=true', 1],
    ['/authors/1/articles?title=fictional&showTotal=true', 1],
    ['/authors/1/articles?title=fictional&showTotal=true&loadRelation=true', 1],
    ['/categories/1/articles?title=fictional&showTotal=true', 1],
    ['/categories/1/articles?title=fictional&showTotal=true&loadRelation=true', 1],
    ['/articles/1/comments?showTotal=true', 1],
    ['/comments?loadRelation=true&showTotal=true', 1],
    ['/authorships?loadRelation=true&showTotal=true', 1],
    ['/articles?skip=1&take=1&showTotal=true', 1]
  ]) {
    const response = await call('GET', route, 'viewer');
    assert.equal(response.status, 200, route);
    assert.equal(response.data.total, expectedTotal, route);

    if (route.includes('skip=1') || expectedTotal === 0) assert.deepEqual(response.data.data, [], route);
    else assert.equal(response.data.data[0].id, 1, route);
  }

  assert.equal(engineCalls, prior);
  assert.deepEqual(await rows(), before);
});
test('expanded detail returns associated records without changing SQL or search', async () => {
  const prior = engineCalls;
  const article = await call('GET', '/articles/1?loadRelation=true', 'viewer');
  assert.equal(article.status, 200);
  assert.equal(article.data.authors[0].first_name, 'Demo');
  assert.equal(article.data.categories[0].title, 'Engineering');
  assert.equal(article.data.comments[0].body, 'An invented example comment.');

  for (const resource of ['comments', 'authorships']) {
    const detail = await call('GET', '/' + resource + '/1?loadRelation=true', 'viewer');
    assert.equal(detail.status, 200, resource);
    assert.equal(detail.data.article.id, 1, resource);
  }

  assert.equal(engineCalls, prior);
  assert.deepEqual(await rows(), before);
});
test('CORS, media type, size, identifiers and bounded field validation',async()=>{
  const preflight=await call('OPTIONS','/articles',null,undefined,{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'});
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  assert.equal((await call('GET','/articles','admin',undefined,{Origin:'https://untrusted.invalid'})).status,403);
  assert.equal((await call('OPTIONS','/articles',null,undefined,{Origin:'https://untrusted.invalid','Access-Control-Request-Method':'DELETE'})).status,403);
  assert.equal((await call('GET','/articles','admin',undefined,{Origin:origin})).headers.get('access-control-allow-origin'),origin);
  assert.equal((await call('POST','/categories','editor','title=x',{'Content-Type':'application/x-www-form-urlencoded'})).status,415);
  assert.equal((await call('POST','/categories','editor','{',{'Content-Type':'application/json'})).status,400);
  assert.equal((await call('POST','/categories','editor',{title:'x'.repeat(1100000)})).status,413);
  assert.equal((await call('POST','/auth/login',null,{username:'viewer',password:'x'.repeat(5000)})).status,413);

  for(const route of ['/articles/0','/articles/1e2','/articles/9007199254740992','/articles?take=51','/articles?take=1&take=2','/authors?name[x]=y','/comments?skip=-1','/categories?showTotal=unknown']) assert.equal((await call('GET',route,'admin')).status,400);

  for(const [route,body] of [['/categories',{title:' '}],['/authors',{first_name:'valid',role:'admin'}],['/articles',{title:'valid',authors:[1,1]}],['/articles',{title:'valid',published_on:'2026-02-29'}],['/comments',{article_id:'1',user:'x',body:'x'}],['/authorships',{article_id:1,author_id:0}]]) assert.equal((await call('POST',route,'admin',body)).status,400);

  assert.equal((await call('PATCH','/articles/1','editor',{title:'missing relations'})).status,400);
  assert.equal((await call('POST','/articles','admin',{title:'invalid relation',authors:[9007199254740991],categories:[]})).status,400);
  assert.equal((await call('GET','/search/articles?scope=invalid','admin')).data.code,'INVALID_SEARCH_QUERY');
  assert.deepEqual(await rows(),before);
});
test('missing records return 404 without SQL or index changes', async () => {
  const prior = engineCalls;
  const payloads = {
    articles:{title:'Missing',content:null,abstract:null,shares:0,published_on:null,authors:[],categories:[]},
    authors:{first_name:'Missing',last_name:null},
    categories:{title:'Missing'},
    comments:{article_id:1,user:'Missing',body:'Missing',user_location:null,stars:null,pick:null},
    authorships:{article_id:1,author_id:1}
  };

  for (const resource of resources) {
    const route = '/' + resource + '/9007199254740991';
    const get = await call('GET',route,'viewer');
    assert.equal(get.status,404); assert.equal(get.data.code,'NOT_FOUND');
    assert.equal((await call('HEAD',route,'viewer')).status,404);

    for (const method of ['PUT','PATCH']) {
      const result = await call(method,route,'editor',payloads[resource]);
      assert.equal(result.status,404,resource+' '+method); assert.equal(result.data.code,'NOT_FOUND');
      assert.equal(result.data.sqlCommitted,false);
    }
  }

  assert.equal(engineCalls,prior);
  assert.deepEqual(await rows(),before);
});
test('author projection omits missing names and preserves valid full names', () => {
  assert.equal(models.Author.build({first_name:'Ada',last_name:null}).full_name(),'Ada');
  assert.equal(models.Author.build({first_name:' Ada ',last_name:' Lovelace '}).full_name(),'Ada Lovelace');
  assert.equal(models.Author.build({first_name:null,last_name:null}).full_name(),'');
  assert.equal(models.Author.build({first_name:'A'.repeat(255),last_name:'B'.repeat(255)}).full_name().length,511);
});
test('request logs contain only method, status and duration', async context => {
  const logs = context.mock.method(console,'info',()=>{});
  const marker = 'private-query-marker';
  assert.equal((await call('GET','/search/articles?q='+marker,'viewer')).status,200);
  const entry = JSON.parse(logs.mock.calls.at(-1).arguments[0]);
  assert.deepEqual(Object.keys(entry).sort(),['durationMs','event','method','status']);
  assert.equal(entry.event,'http_request'); assert.equal(entry.method,'GET'); assert.equal(entry.status,200);
  assert.ok(Number.isInteger(entry.durationMs) && entry.durationMs>=0);
  assert.ok(!JSON.stringify(logs.mock.calls.map(call => call.arguments)).includes(marker));
});
test('authorized HTTP CRUD for all resources with isolated SQL and simulated index transport',async()=>{
  const fixtures={};
  const create=async(resource,payload)=>{
    const result=await call('POST','/'+resource,'editor',payload);
    assert.equal(result.status,200);
    assert.ok(result.data.id);
    fixtures[resource]=result.data.id;

    return result.data.id;
  };
  const author=await create('authors',{first_name:'Security',last_name:'Fixture'});
  const category=await create('categories',{title:'Security fixture category'});
  const articlePayload={title:'Security fixture article',content:'',abstract:'',published_on:null,shares:0,authors:[],categories:[category]};
  const article=await create('articles',articlePayload);
  const commentPayload={article_id:article,user:'Fixture',body:'Fixture comment',user_location:'',stars:null,pick:false};
  await create('comments',commentPayload);
  await create('authorships',{article_id:article,author_id:author});
  const updates={authors:{first_name:'Updated',last_name:'Fixture'},categories:{title:'Updated category'},articles:{...articlePayload,title:'Updated article',authors:[author]},comments:{...commentPayload,body:'Updated comment'},authorships:{article_id:article,author_id:author}};

  for(const resource of resources) {
    const result=await call('PUT','/'+resource+'/'+fixtures[resource],'editor',updates[resource]);
    assert.equal(result.status,200); assert.equal(result.data.id,fixtures[resource]);
    const patch=await call('PATCH','/'+resource+'/'+fixtures[resource],'admin',updates[resource]);
    assert.equal(patch.status,200); assert.equal(patch.data.id,fixtures[resource]);
  }

  blocked=true;
  const pending=await call('PUT','/articles/'+article,'editor',{...updates.articles,title:'Committed once'});
  assert.equal(pending.status,503);assert.equal(pending.data.code,'SEARCH_SYNC_PENDING');assert.equal(pending.data.sqlCommitted,true);assert.equal(pending.data.retryMutation,false);
  assert.equal((await models.Article.findByPk(article)).title,'Committed once');
  assert.equal(await models.SearchPendingArticle.count(),1);
  assert.equal((await call('GET','/search/articles','viewer')).status,503);
  blocked=false;
  assert.equal(await reconcilePending(),1);
  assert.equal(await models.SearchPendingArticle.count(),0);
  assert.equal((await call('GET','/search/articles','viewer')).status,200);

  for(const resource of ['authorships','comments','articles','authors','categories']) {
    assert.equal((await call('DELETE','/'+resource+'/'+fixtures[resource],'editor')).status,403);
    assert.equal((await call('DELETE','/'+resource+'/'+fixtures[resource],'admin')).status,200);
  }

  assert.deepEqual(await rows(),before);
});
test('safe error logging does not expose authorization, query, body or raw exceptions',async()=>{
  const sentinel=randomBytes(24).toString('hex');
  const captured=[];
  const debug=require('debug');
  const savedDebug=debug.log, savedOut=console.log, savedErr=console.error;
  const savedNamespaces=debug.disable();
  const savedFind=models.Author.findAll;
  const capture=(...values)=>{captured.push(values.map(String).join(' '));};
  let result, missing;

  try {
    debug.log=capture;
    debug.enable('elasticsearch-articles-api-nodejs*');
    console.log=capture;
    console.error=capture;
    models.Author.findAll=async()=>{throw new Error(sentinel);};
    result=await call('GET','/authors','admin',undefined,{'X-Test-Private':sentinel});
    missing=await call('POST','/missing?private='+sentinel,'admin',{private:sentinel});
  } finally {
    models.Author.findAll=savedFind;
    debug.log=savedDebug;
    debug.enable(savedNamespaces);
    console.log=savedOut;
    console.error=savedErr;
  }

  assert.equal(result.status,500);
  assert.equal(missing.status,404);
  const text=captured.join('');
  assert.ok(!text.includes(sentinel) && !text.includes(password) && !Object.values(tokens).some(token=>text.includes(token)));
  assert.ok(!JSON.stringify([result.data,missing.data]).includes(sentinel));
  assert.ok(text.includes('API request failed.'),'safe diagnostic emitted');
  assert.ok(text.includes('Error getAll'),'safe debug diagnostic emitted');
});
test('server-side provisioning writes only private hashed credentials',()=>{
  const file=path.join(temporaryDirectory,'provisioned.json');
  const secret=randomBytes(24).toString('base64url');
  const command=()=>spawnSync(process.execPath,['src/manual/provision-user.js','disposable','viewer'],{
    env:{...process.env,AUTH_USERS_FILE:file},input:secret+'\n',encoding:'utf8',cwd:path.join(__dirname,'../..')
  });
  const first=command();
  assert.equal(first.status,0);
  assert.ok(!first.stdout.includes(secret)&&!first.stderr.includes(secret));
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  const data=fs.readFileSync(file,'utf8');
  assert.ok(!data.includes(secret));
  const loaded=loadUsers(file);
  assert.equal(loaded.length,1);
  assert.equal(loaded[0].role,'viewer');
  assert.ok(scryptSync(secret,Buffer.from(loaded[0].salt,'hex'),64,hashOptions).toString('hex')===loaded[0].hash);
  assert.equal(command().status,1);
  assert.ok(fs.readFileSync(file,'utf8')===data);
});
test('logout revokes session, expiry is enforced, login concurrency is bounded',async()=>{
  assert.equal((await call('POST','/auth/logout','viewer')).status,204);
  assert.equal((await call('GET','/auth/me','viewer')).status,401);
  clock+=60001;
  assert.equal((await call('GET','/auth/me','editor')).status,401);
  const attempts=await Promise.all(Array.from({length:5},()=>call('POST','/auth/login',null,{username:'admin',password})));
  assert.ok(attempts.some(attempt => attempt.status===429));assert.ok(attempts.some(attempt => attempt.status===200));
});

test('global login rate window and reset',async()=>{
  clock+=60001;

  for (let attemptIndex=0;attemptIndex<30;attemptIndex++) assert.equal((await call('POST','/auth/login',null,{username:'unknown',password:'invalid'})).status,401);

  const limited=await call('POST','/auth/login',null,{username:'unknown',password:'invalid'});
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get('retry-after'),'60');
  clock+=60001;
  assert.equal((await call('POST','/auth/login',null,{username:'unknown',password:'invalid'})).status,401);
});
