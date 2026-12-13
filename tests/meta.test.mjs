import test from 'node:test';
import assert from 'node:assert/strict';
import {accounts,threadsBacklogEligible,selectPublishCandidate,releaseFailedItem,publish,repairFacebookCaption} from '../src/meta.mjs';

test('disabled destinations do not block an active publisher',()=>{
 const env={INSTAGRAM_USER_ID:'ig',INSTAGRAM_ACCESS_TOKEN:'igt'};
 const active=accounts(env,{platforms:{instagram:true,threads:false}});
 assert.deepEqual(active.map(a=>a.name),['instagram']);
 assert.equal(active[0].id,'ig');
});
test('Threads retry and reconciliation windows never hold an Instagram slot',()=>{
 const now=Date.now(),item={status:'published',threads_pending:true};
 assert.equal(threadsBacklogEligible(item,{retry_at:new Date(now+60000).toISOString()},now),false);
 item.threads_reconcile_required=true;item.threads_publish_requested_at=new Date(now-10*60000).toISOString();
 assert.equal(threadsBacklogEligible(item,{},now),false);
 item.threads_publish_requested_at=new Date(now-36*60000).toISOString();
 assert.equal(threadsBacklogEligible(item,{},now),true);
});
test('abandoned Threads backlog is skipped permanently',()=>{
 const item={status:'published',threads_pending:true,threads_abandoned_at:new Date().toISOString()};
 assert.equal(threadsBacklogEligible(item,{},Date.now()),false);
});
test('invalid active queue item is quarantined and the next valid video is selected',()=>{
 const valid={kind:'source_repost',key:'valid',status:'ready',film:{id:'instagram:x',title:'Film'},scene:{id:'scene',start:0,end:30},source_post_url:'https://www.instagram.com/film.fission/reel/x/',source_caption:'Film (2020)',source_details:{title:'Film',year:2020,type:'movie',director:'Director',cast:['Actor'],synopsis:'Synopsis',metadata_source:'https://www.themoviedb.org/movie/1',identity_verified:true,identity:{version:'source-catalog-identity-v2',evidence:['caption_literal_title','catalog_exact_title','source_year_match'],source_title:'Film',catalog_title:'Film',source_year:2020,catalog_year:2020,catalog_type:'movie'}},caption_style:'source_repost',video_url:'https://example.org/v.mp4',asset_sha256:'a'.repeat(64),qa:{source_verified:true,media_verified:true,branding:'very-good-films-only-v1',frame_preserved:true}};
 const invalid={...valid,key:'bad',status:'publishing',source_details:{}};
 const result=selectPublishCandidate([invalid,valid],{daily_cap:20,minimum_gap_minutes:30,movie_cooldown_days:0});
 assert.equal(result.item,valid);assert.equal(invalid.status,'needs_review');assert.equal(result.quarantined.length,1);
});
test('definite platform failure releases the item with backoff; processing stays in flight; ambiguous outcome is quarantined',()=>{
 const now=Date.now(),retryAt=new Date(now+3600000).toISOString(),item={status:'publishing'};
 assert.equal(releaseFailedItem(item,['instagram','threads'],{instagram:{retry_at:retryAt}},now),true);
 assert.equal(item.status,'ready');assert.equal(item.publish_retry_at,retryAt);
 const processing={status:'publishing',instagram_container_id:'container'};
 assert.equal(releaseFailedItem(processing,['instagram','threads'],{},now),false);assert.equal(processing.status,'publishing');
 assert.equal(releaseFailedItem(processing,['instagram','threads'],{},now,true),true);assert.equal(processing.status,'ready');
 const uncertain={status:'publishing',instagram_reconcile_required:true};
 releaseFailedItem(uncertain,['instagram','threads'],{},now);assert.equal(uncertain.status,'needs_review');
});

test('Instagram Reel creation sends and records long-form caption with the scene-first trial enabled',async t=>{
 const item={kind:'source_repost',key:'sunshine-test',status:'ready',film:{id:'instagram:sunshine'},scene:{id:'scene',start:0,end:33},source_post_url:'https://www.instagram.com/film.fission/reel/sunshine-test/',source_caption:'Sunshine (2007) #not-our-caption',source_details:{title:'Sunshine',year:2007,type:'movie',director:'Danny Boyle',cast:['Cillian Murphy'],synopsis:'A crew sets out to reignite the dying sun. The mission is humanity’s last chance to turn back a global freeze. A production note that was cut off midsente',metadata_source:'https://en.wikipedia.org/wiki/Sunshine_(2007_film)',identity_verified:true,identity:{version:'source-catalog-identity-v2',evidence:['caption_literal_title','catalog_exact_title','source_year_match'],source_title:'Sunshine',catalog_title:'Sunshine',source_year:2007,catalog_year:2007,catalog_type:'movie'}},video_url:'https://example.org/v.mp4',asset_sha256:'a'.repeat(64),qa:{source_verified:true,media_verified:true,branding:'very-good-films-only-v1',frame_preserved:true}};
 const previous={INSTAGRAM_USER_ID:process.env.INSTAGRAM_USER_ID,INSTAGRAM_ACCESS_TOKEN:process.env.INSTAGRAM_ACCESS_TOKEN};
 Object.assign(process.env,{INSTAGRAM_USER_ID:'test-account',INSTAGRAM_ACCESS_TOKEN:'test-token'});
 t.after(()=>{for(const [k,v]of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 let form;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const path=new URL(url).pathname;
  let data;
  if(path==='/test-account')data={id:'test-account',username:'verygood.films'};
  else if(path==='/test-account/content_publishing_limit')data={data:[{quota_usage:0,config:{quota_total:100}}]};
  else if(path==='/test-account/media'){form=init.body;data={id:'test-container'};}
  else if(path==='/test-container')data={status_code:'IN_PROGRESS'};
  else throw new Error('Unexpected mocked request: '+path);
  return Response.json(data);
 });
 const brand={enabled:true,instagram_handle:'verygood.films',platforms:{threads:false,facebook:false},daily_cap:48,minimum_gap_minutes:30,scene_first:{enabled:true,reviews:{[item.asset_sha256]:{verified:true,hook:'Watch the pause.',lane:'awkward',cover_offset_ms:1700}}}};
 await publish({platforms:{},items:[item]},brand,async()=>{});
 const text=form.get('caption');
 assert.match(text,/^SUNSHINE \(2007\) 🎬\n\nAbout the film\nA crew sets out/);
 assert.match(text,/Directed by Danny Boyle/);
 assert.match(text,/Follow @verygood\.films$/);
 assert.doesNotMatch(text,/Watch the pause|not-our-caption|midsente/);
 assert.equal(form.get('thumb_offset'),'1700');
 assert.equal(item.instagram_caption,text);
});

const facebookFixture=()=>({kind:'source_repost',key:'sunshine-test',status:'ready',film:{id:'instagram:sunshine'},scene:{id:'scene',start:0,end:33},source_post_url:'https://www.instagram.com/film.fission/reel/sunshine-test/',source_caption:'Sunshine (2007) #not-our-caption',source_details:{title:'Sunshine',year:2007,type:'movie',director:'Danny Boyle',cast:['Cillian Murphy'],synopsis:'A crew sets out to reignite the dying sun. The mission is humanity’s last chance to turn back a global freeze. A production note that was cut off midsente',metadata_source:'https://en.wikipedia.org/wiki/Sunshine_(2007_film)',identity_verified:true,identity:{version:'source-catalog-identity-v2',evidence:['caption_literal_title','catalog_exact_title','source_year_match'],source_title:'Sunshine',catalog_title:'Sunshine',source_year:2007,catalog_year:2007,catalog_type:'movie'}},video_url:'https://example.org/v.mp4',asset_sha256:'a'.repeat(64),qa:{source_verified:true,media_verified:true,branding:'very-good-films-only-v1',frame_preserved:true}});
const facebookBrand={enabled:true,facebook_handle:'Very Good Films',platforms:{instagram:false,threads:false,facebook:true},daily_cap:48,minimum_gap_minutes:30};
function facebookEnv(t,id,token){
 for(const [key,value] of Object.entries({FACEBOOK_PAGE_ID:id,FACEBOOK_PAGE_ACCESS_TOKEN:token})){
  const prior=process.env[key];t.after(()=>{if(prior===undefined)delete process.env[key];else process.env[key]=prior;});
  if(value===undefined)delete process.env[key];else process.env[key]=value;
 }
}
function mirroredSource(){
 return {...facebookFixture(),status:'published',published_at:new Date(Date.now()-60000).toISOString(),instagram_media_id:'ig-id',facebook_pending:true};
}
test('Facebook missing secrets are reported without sending a network request',async t=>{
 facebookEnv(t,undefined,undefined);
 const fetch=t.mock.method(globalThis,'fetch',async()=>{throw new Error('unexpected request')});
 const memory={items:[],platforms:{}};
 const result=await publish(memory,facebookBrand,async()=>{});
 assert.match(result.errors[0],/missing FACEBOOK_PAGE_ID or FACEBOOK_PAGE_ACCESS_TOKEN/);
 assert.equal(memory.platforms.facebook.credentials,'missing_credentials');
 assert.equal(fetch.mock.callCount(),0);
});
test('Facebook delivers only a recently queued mirror once and records its own ID',async t=>{
 facebookEnv(t,'page-id','page-token');
 let writes=0;
 const pending=mirroredSource(), historical={...mirroredSource(),key:'historical',facebook_pending:undefined};
 const memory={platforms:{},items:[historical,pending]};
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(new URL(url).pathname.endsWith('/me'))return Response.json({id:'page-id',name:'Very Good Films'});
  assert.equal(new URL(url).pathname,'/v24.0/page-id/videos');
  assert.equal(init.method,'POST');
  assert.ok(pending.facebook_publish_requested_at);
  assert.match(init.body.get('description'),/SUNSHINE/);
  writes++;return Response.json({id:'fb-video'});
 });
 assert.equal((await publish(memory,facebookBrand,async()=>{})).status,'facebook_published');
 assert.equal(pending.facebook_media_id,'fb-video');
 assert.equal(historical.facebook_media_id,undefined);
 await publish(memory,facebookBrand,async()=>{});
 assert.equal(writes,1);
});
test('Facebook never repeats an upload with an uncertain outcome',async t=>{
 facebookEnv(t,'page-id','page-token');
 const pending=mirroredSource(),memory={platforms:{},items:[pending]};
 let attempts=0;
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(new URL(url).pathname.endsWith('/me'))return Response.json({id:'page-id',name:'Very Good Films'});
  attempts++;throw new Error('timeout');
 });
 await publish(memory,facebookBrand,async()=>{});
 assert.ok(pending.facebook_publish_requested_at);
 delete memory.platforms.facebook.retry_at;
 await publish(memory,facebookBrand,async()=>{});
 assert.equal(attempts,1);
});
test('Facebook Page identity mismatch blocks writes',async t=>{
 facebookEnv(t,'page-id','page-token');
 const request=t.mock.method(globalThis,'fetch',async()=>Response.json({id:'wrong-page',name:'Very Good Films'}));
 const result=await publish({platforms:{},items:[mirroredSource()]},facebookBrand,async()=>{});
 assert.match(result.errors[0],/account identity mismatch/);
 assert.equal(request.mock.callCount(),1);
});
test('Facebook catch-up only sends a selected historical clip after checking live inventory',async t=>{
 facebookEnv(t,'page-id','page-token');
 const old={...mirroredSource(),published_at:'2026-01-01T12:00:00Z',facebook_pending:undefined};
 const browse=[{...old,key:'not-allowlisted'},old];let posts=0,reads=0;
 t.mock.method(globalThis,'fetch',async (url,init)=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/me'))return Response.json({id:'page-id',name:'Very Good Films'});
  if(/\/(video_reels|published_posts)$/.test(path)){reads++;return Response.json({data:[]});}
  assert.equal(init.method,'POST');assert.equal(reads,2);
  posts++; return Response.json({id:'new-backfill-video'});
 });
 const brand={...facebookBrand,facebook_catchup:{keys:[old.key]}};
 const memory={items:browse,platforms:{}};
 assert.equal((await publish(memory,brand,async()=>{})).status,'facebook_published');
 assert.equal(old.facebook_media_id,'new-backfill-video');
 assert.equal(browse[0].facebook_media_id,undefined);
 await publish(memory,brand,async()=>{});
 assert.equal(posts,1);
});
test('Facebook catch-up fails closed when inventory is unavailable and skips a matching title',async t=>{
 facebookEnv(t,'page-id','page-token');
 const old={...mirroredSource(),facebook_pending:undefined}; let offline=true;
 t.mock.method(globalThis,'fetch',async (url,init)=>{
  const path=new URL(url).pathname;assert.equal(init.method,'GET');
  if(path.endsWith('/me'))return Response.json({id:'page-id',name:'Very Good Films'});
  if(path.endsWith('/published_posts'))return Response.json({data:[]});
  if(offline)throw new Error('inventory unavailable');
  return Response.json({data:[{id:'already-live',description:'Sunshine (2007) 🎬\nOld copy'}]});
 });
 const brand={...facebookBrand,facebook_catchup:{keys:[old.key]}};
 const memory={items:[old],platforms:{}};
 assert.equal((await publish(memory,brand,async()=>{})).status,'facebook_inventory_check_failed');
 assert.equal(old.facebook_publish_requested_at,undefined);
 offline=false;
 assert.equal((await publish(memory,brand,async()=>{})).status,'facebook_duplicate_skipped');
 assert.equal(old.facebook_catchup_duplicate_id,'already-live');
});


test('Facebook caption fix targets only the expected Page and requires readback',async t=>{
 const fix={key:'exact',video_id:'video',old_phrase:'old information',new_caption:'new description'};
 const item={key:'exact',facebook_media_id:'video'};
 const account={id:'page',base:'https://example.test/v24',token:'unused'};
 let owner='other',description='old information',writes=0;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(new URL(url).pathname,'/v24/video');
  if(init.method==='POST'){writes++;description=init.body.get('description');return Response.json({success:true});}
  return Response.json({id:'video',from:{id:owner},description});
 });
 assert.equal(await repairFacebookCaption(account,{items:[item]},async()=>{},fix),false);
 assert.equal(writes,0);
 delete item.facebook_caption_repair_failed_at; owner='page';
 assert.equal(await repairFacebookCaption(account,{items:[item]},async()=>{},fix),true);
 assert.equal(item.facebook_caption,fix.new_caption);
 assert.equal(writes,1);
});

test('invalid Threads-only backlog preserves confirmed Instagram and Facebook publication',async t=>{
 const previous={THREADS_USER_ID:process.env.THREADS_USER_ID,THREADS_ACCESS_TOKEN:process.env.THREADS_ACCESS_TOKEN};
 Object.assign(process.env,{THREADS_USER_ID:'threads-id',THREADS_ACCESS_TOKEN:'threads-token'});
 t.after(()=>{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const item={status:'published',threads_pending:true,instagram_media_id:'ig-confirmed',facebook_media_id:'fb-confirmed',published_at:'2026-12-12T00:00:00Z'};
 const state={items:[item],platforms:{}};
 const req=t.mock.method(globalThis,'fetch',async(_u,init)=>{
  assert.equal(init.method,'GET');
  return Response.json({id:'threads-id',username:'verygood.films'});
 });
 const result=await publish(state,{enabled:true,threads_handle:'verygood.films',platforms:{instagram:false,facebook:false,threads:true}},async()=>{});
 assert.equal(result.status,'no_eligible_scene');assert.equal(item.status,'published');
 assert.equal(item.instagram_media_id,'ig-confirmed');assert.equal(item.facebook_media_id,'fb-confirmed');
 assert.equal(item.threads_pending,true);assert.match(item.threads_review_reason,/validation failed/);assert.equal(req.mock.callCount(),1);
});
