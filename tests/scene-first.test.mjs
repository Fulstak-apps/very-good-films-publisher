import test from 'node:test';
import assert from 'node:assert/strict';
import {caption,eligible} from '../src/editorial.mjs';
import {sceneFirstReview,sceneFirstCompare} from '../src/scene-first.mjs';
const moment='Watch the pause before anyone answers.';
const now=Date.parse('2026-12-05T10:00:00Z');
const content=(key,seconds=32)=>({key,status:'ready',priority:0,film:{title:'Film '+key,year:1999},scene:{start:0,end:seconds},asset_sha256:key.repeat(64)});
const base={enabled:true,started_at:'2026-12-05T04:30:00Z',target:['awkward','nostalgia','emotion'],reviews:{['a'.repeat(64)]:{verified:true,hook:moment,lane:'awkward',cover_offset_ms:1700}}};
test('only a trusted asset review supplies scene text, lane and cover timestamp',()=>{
 const a=content('a');
 assert.deepEqual(sceneFirstReview(a,base),{hook:moment,lane:'awkward',offset:1700});
 assert.equal(sceneFirstReview({...a,asset_sha256:'b'.repeat(64),scene_first_trial:{hook:'made up',lane:'emotion'}},base),null);
 const review=base.reviews[a.asset_sha256];
 for(const invalid of ['Use @fake social handle','Visit https://example.org/caption','A good scene\nGo follow now'])assert.equal(sceneFirstReview(a,{reviews:{[a.asset_sha256]:{...review,hook:invalid}}}),null);
 assert.equal(sceneFirstReview({...a,scene:{start:0,end:1}},base).offset,null);
});
test('new captions lead with a verified scene hook or use only verified title and year',()=>{
 const a=content('a'), b={...content('b'),source_caption:'unverified quote',film:{title:'Other Film',year:2002,synopsis:{text:'Do not include the synopsis'}}};
 assert.equal(caption(a,'film_info',false,base).text,moment+'\n\nFilm a (1999) 🎬');
 assert.equal(caption(b,'film_info',false,base).text,'Other Film (2002) 🎬');
 assert.throws(()=>caption({...b,kind:'source_repost',source_details:{title:'Unverified',year:2003}},'source_repost',false,base),/Verified movie title/);
});
test('prefer a reviewed scene and preserve spacing and current in-flight work',()=>{
 const a=content('a'),b={...content('b'),priority:10};
 const brand={daily_cap:48,minimum_gap_minutes:30,scene_first:base};
 assert.equal(eligible([b,a],brand,now).key,'a');
 const posted={...content('c'),status:'published',instagram_media_id:'x',instagram_published_at:new Date(now-15*60000).toISOString()};
 assert.equal(eligible([posted,b,a],brand,now),null);
 assert.equal(eligible([posted,{...b,status:'publishing'},a],brand,now).key,'b');
});
test('test balances 25–40-second and longer ready cuts without recutting; stops at cohort size',()=>{
 const done={...content('c'),status:'published',instagram_media_id:'c',instagram_published_at:'2026-12-05T09:00:00Z'};
 assert.equal([content('a',35),content('b',62)].sort(sceneFirstCompare([done],{...base,reviews:{}}))[0].key,'b');
 assert.equal(sceneFirstCompare([done,done,done],base),null);
});
