const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSearchQuery: parse, buildQuery: build, shapeResponse: shape, segments } = require('../../src/services/article-search');

test('defaults and exact bounded pagination', () => {
  assert.deepEqual(parse({}), {q:'',scope:'all',sort:'relevance',from:undefined,to:undefined,minShares:undefined,size:20,page:1});
  assert.equal(build(parse({page:'200',size:'50'})).from,9950);
  assert.throws(()=>parse({page:'201',size:'50'}),/Invalid/);
});
test('strict allowlist rejects duplicate, unknown, raw and malformed parameters', () => {
  for (const params of [{q:['one','two']},{query:'{}'},{'q[x]':'x'},{scope:'author'},{sort:'asc'},{size:'0'},{size:'51'},{page:'0'},{page:'1.5'},{page:'1e2'},{min_shares:'-1'},{min_shares:'9007199254740992'},{q:'x'.repeat(201)},{category:' '},{q:'x\nx'}])
    assert.throws(()=>parse(params),error => error.status===400 && error.code==='INVALID_SEARCH_QUERY');
});
test('strict UTC calendar dates and inclusive range', () => {
  for(const input of [{from:'2013-02-29'},{to:'2014-04-31'},{from:'2013-1-01'},{from:'2014-01-01',to:'2013-12-31'}])assert.throws(()=>parse(input),/Invalid/);

  const searchQuery=build(parse({from:'2012-02-29',to:'2012-02-29',min_shares:'0'}));
  assert.deepEqual(searchQuery.query.bool.filter,[{range:{shares:{gte:0}}},{range:{published_on:{gte:'2012-02-29T00:00:00.000Z',lte:'2012-02-29T23:59:59.999Z'}}}]);
});
test('exact name labels preserve original case and whitespace', () => {
  assert.deepEqual(build(parse({category:' Name ',author:'Ada Lovelace'})).query.bool.filter,[{term:{categories:' Name '}},{term:{'authors.full_name.raw':'Ada Lovelace'}}]);
});
test('author filter accepts complete validated names, category remains bounded', () => {
  const name = 'A'.repeat(255)+' '+'B'.repeat(255);
  assert.equal(build(parse({author:name})).query.bool.filter[0].term['authors.full_name.raw'],name);
  assert.throws(()=>parse({author:'x'.repeat(512)}),/Invalid/);
  assert.throws(()=>parse({category:'x'.repeat(257)}),/Invalid/);
});
test('all searches only allowlisted root and nested fields', () => {
  const searchQuery=build(parse({q:'a OR <script>',scope:'all'}));
  assert.deepEqual(searchQuery.query.bool.should[0].multi_match.fields,['title^3','abstract^2','content']);
  assert.equal(searchQuery.query.bool.should[1].nested.query.match['comments.body'],'a OR <script>');
  assert.equal(searchQuery.query.bool.minimum_should_match,1);
  assert.equal(searchQuery.query.bool.should[1].nested.inner_hits._source,false);
  assert.deepEqual(searchQuery._source,['id','title','published_on','shares']);
  assert.equal(searchQuery.track_total_hits,true);
  assert.equal(searchQuery.timeout,'5s');
});
test('individual scopes and empty term', () => {
  for (const field of ['title','abstract','content']){
    const searchQuery=build(parse({q:'x',scope:field}));assert.equal(searchQuery.query.bool.should.length,1);assert.deepEqual(searchQuery.query.bool.should[0].multi_match.fields,[field]);
  }

  const comments=build(parse({q:'x',scope:'comments'}));assert.equal(comments.query.bool.should.length,1);assert.equal(comments.highlight,undefined);
  assert.deepEqual(build(parse({q:'  ',scope:'comments'})).query.bool.must,[{match_all:{}}]);
});
test('sort stability and missing values', () => {
  assert.deepEqual(build(parse({})).sort,[{_score:'desc'},{id:'asc'}]);
  assert.deepEqual(build(parse({sort:'newest'})).sort,[{published_on:{order:'desc',missing:'_last'}},{id:'desc'}]);
  assert.deepEqual(build(parse({sort:'oldest'})).sort,[{published_on:{order:'asc',missing:'_last'}},{id:'asc'}]);
  assert.deepEqual(build(parse({sort:'shares'})).sort,[{shares:{order:'desc',missing:'_last'}},{id:'asc'}]);
});
test('HTML entities decoded once as plain text, never executable markup', () => {
  assert.deepEqual(segments('&lt;mark&gt;&lt;img src=x&gt; <mark>term</mark> &amp;lt;'),[{text:'<mark><img src=x> ',matched:false},{text:'term',matched:true},{text:' &lt;',matched:false}]);
});
const hit={_id:'1',_source:{id:1,title:'Title',published_on:null,shares:null,content:'never returned'},_score:3,highlight:{title:['<mark>Title</mark>']}};
const body={timed_out:false,_shards:{failed:0},took:2,hits:{total:{value:1,relation:'eq'},hits:[hit]}};
test('response projection, score, exact total, text segments and nested shape', () => {
  const responseBody=structuredClone(body);
  responseBody.hits.hits[0].inner_hits={matching_comments:{hits:{hits:[{highlight:{'comments.body':['<mark>x</mark>']}}]}}};
  const result=shape(responseBody,parse({}));
  assert.deepEqual(result,{data:[{id:1,title:'Title',published_on:null,shares:null,score:3,highlights:{title:[[{text:'Title',matched:true}]],comments:[[{text:'x',matched:true}]]}}],total:1,page:1,size:20,took:2});
  assert.equal(shape(body,parse({sort:'newest'})).data[0].score,null);
});
test('partial, timeout, approximate count, wrong ID and incomplete hits fail closed', () => {
  for(const modify of [
    responseBody=>responseBody.timed_out=true,responseBody=>responseBody._shards.failed=1,responseBody=>responseBody.hits.total.relation='gte',responseBody=>responseBody.hits.total.value=2,responseBody=>responseBody.hits.hits[0]._id='9',responseBody=>responseBody.hits.hits[0]._score=null,responseBody=>responseBody.hits.hits[0].highlight.title=['x','y','z']
  ]){const responseBody=structuredClone(body);modify(responseBody);assert.throws(()=>shape(responseBody,parse({})),error => error.status===503 && error.code==='SEARCH_UNAVAILABLE');}
});
test('valid out of range page returns exact total and no data', () => {
  const responseBody=structuredClone(body);responseBody.hits.hits=[];
  assert.deepEqual(shape(responseBody,parse({page:'2'})),{data:[],total:1,page:2,size:20,took:2});
});
