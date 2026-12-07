import test from 'node:test';
import assert from 'node:assert/strict';
import {caption} from '../src/editorial.mjs';
import {enrichSourceMetadata} from '../src/source-metadata.mjs';
const source='Airplane Mode (2019)\n#movie';
const overview='A nervous flyer finds himself on a chaotic trip.';
const nameList='David Dinetz & Dylan Trussell';
const claim=id=>({mainsnak:{datavalue:{value:{id}}}});
for(const provider of ['wikidata','tmdb']){
 test(provider+' keeps both Airplane Mode co-directors in the final Reel caption',async t=>{
  const token=process.env.TMDB_READ_TOKEN;
  if(provider==='tmdb')process.env.TMDB_READ_TOKEN='fixture';
  else delete process.env.TMDB_READ_TOKEN;
  t.after(()=>{if(token===undefined)delete process.env.TMDB_READ_TOKEN;else process.env.TMDB_READ_TOKEN=token;});
  t.mock.method(globalThis,'fetch',async url=>{
   const u=new URL(url);
   if(u.hostname==='api.themoviedb.org'){
    if(u.pathname.endsWith('/search/multi'))return Response.json({results:[{id:1,title:'Airplane Mode',media_type:'movie',release_date:'2019-08-02'}]});
    return Response.json({title:'Airplane Mode',release_date:'2019-08-02',overview,credits:{crew:[{name:'David Dinetz',job:'Director'},{name:'Dylan Trussell',job:'Director'},{name:'David Dinetz',job:'Director'},{name:'Another Name',job:'Writer'}],cast:[{name:'Logan Paul'}]}});
   }
   if(u.searchParams.get('list')==='search')return Response.json({query:{search:[{title:'Airplane Mode (2019 film)',pageid:1}]}});
   if(u.searchParams.get('pageids')==='1')return Response.json({query:{pages:{1:{title:'Airplane Mode (2019 film)',pageprops:{wikibase_item:'Q1'},extract:'Airplane Mode is a 2019 film. '+overview}}}});
   if(u.pathname.endsWith('/Q1.json'))return Response.json({entities:{Q1:{claims:{P57:[claim('Q2'),claim('Q3'),claim('Q2'),{...claim('Q5'),rank:'deprecated'}],P161:[claim('Q4')]}}}});
   if(u.searchParams.get('action')==='wbgetentities'){
    assert.equal(u.searchParams.get('ids'),'Q2|Q3|Q4');
    return Response.json({entities:Object.fromEntries(Object.entries({Q2:'David Dinetz',Q3:'Dylan Trussell',Q4:'Logan Paul'}).map(([id,value])=>[id,{labels:{en:{value}}}]))});
   }
   throw new Error('Unexpected URL '+u);
  });
  const details=await enrichSourceMetadata(source);
  assert.equal(details.identity_verified,true);
  assert.equal(details.director,nameList);
  const text=caption({kind:'source_repost',source_details:details,source_caption:source}).text;
  assert.ok(text.includes('Directed by '+nameList));
  assert.ok(text.endsWith('Follow Very Good Films.'));
 });
}
