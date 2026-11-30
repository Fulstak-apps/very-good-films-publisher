import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readJSON,saveMemory,withLock} from '../src/store.mjs';
import {discover,discoverTMDB,enrichFilm} from '../src/discovery.mjs';
import {download,formatVideo,sha256,upload,trustedURL} from '../src/media.mjs';
import {duplicate,validate,caption,sameWork} from '../src/editorial.mjs';
import {publish,accounts,verifyAccount} from '../src/meta.mjs';
import {queuePlan} from '../src/queue.mjs';
import {holdUnreviewed} from '../src/review.mjs';
import {enforceSourcePolicy,approvedSource} from '../src/source-policy.mjs';
import {importPrepared} from '../src/imports.mjs';
import {importClassics} from '../src/classic-imports.mjs';
import {enrichSourceMetadata,sourceDetailsComplete,verifiedSourceIdentity} from '../src/source-metadata.mjs';
// Reasons that mean "held only until the three-way source identity verifies".
// The metadata loop below may release exactly these holds once verification
// passes. Anything else (unapproved source, branding, platform rejection,
// uncertain publish outcome) stays held for a human or a dedicated repair path.
const verificationHoldReasons=new Set([
 'Exact title, year, and media type must be verified before publishing',
 'Source identity must pass current three-way verification',
]);
const releasableVerificationHold=(reason)=>typeof reason==='string'&&(reason.startsWith('Verified')||verificationHoldReasons.has(reason));
const command=process.argv[2]||'status';
await withLock(async()=>{
 const memory=await readJSON('state/memory.json'),brand=await readJSON('config/brand.json'),sources=await readJSON('config/sources.json');const save=()=>saveMemory(memory);
 const readOnly=['status','doctor'].includes(command);
 if(!readOnly&&holdUnreviewed(memory.items))await save();
 if(!readOnly&&sources.source_feed_only&&enforceSourcePolicy(memory.items))await save();
 if(!readOnly&&(await importPrepared(memory)).added)await save();
 if(!readOnly&&(await importClassics(memory)).added)await save();
 // Older inbox imports may predate import-time movie deduplication. Sweep
 // only against confirmed publication history; never let two candidates mark
 // each other duplicate and accidentally remove the sole usable new title.
 if(!readOnly){
  const confirmed=memory.items.filter(x=>x.status==='published'||x.instagram_media_id||x.threads_media_id);
  let changed=false;
  for(const item of memory.items)if(['ready','partial'].includes(item.status)&&!item.instagram_media_id&&!item.threads_media_id&&confirmed.some(post=>post.key!==item.key&&sameWork(item,post))){
   item.status='duplicate';item.review_reason='This movie has already been published; only one clip per movie is allowed';changed=true;
  }
  if(changed)await save();
 }
 let sourceMetadataChanged=false;
 // Metadata enrichment can make network requests.  Do not walk the entire
 // historical review backlog before checking a ready/partial delivery: that
 // turned a 30-minute publishing loop into a multi-minute (and sometimes
 // timed-out) metadata job.  Prioritize resumable delivery, then make bounded
 // progress through other eligible source clips on each cycle.
 const metadataBatch=(readOnly?[]:memory.items
  .filter(item=>item.kind==='source_repost'&&approvedSource(item.source_post_url)&&!item.instagram_media_id&&!item.threads_media_id)
  .sort((a,b)=>{
   const rank=x=>x.status==='partial'?0:x.status==='ready'?1:x.status==='discovered'?2:3;
   const rankDelta=rank(a)-rank(b);
   if(rankDelta)return rankDelta;
   // Resume active delivery in FIFO order, but work the review backlog from
   // newest to oldest.  When the queue is empty, newly collected clips are
   // the best recovery candidates; putting them behind a large historical
   // review backlog can otherwise starve publishing for hundreds of cycles.
   if(rank(a)<3)return Date.parse(a.discovered_at||0)-Date.parse(b.discovered_at||0);
   return Date.parse(b.updated_at||b.discovered_at||0)-Date.parse(a.updated_at||a.discovered_at||0);
  })
  .slice(0,6));
 for(const item of metadataBatch){
  if(!sourceDetailsComplete(item.source_details)){
   // Metadata refreshes can be throttled, but title eligibility cannot be:
   // an old retry timer must never let an unnamed clip reach the publisher.
   if(!(item.source_details?.version==='source-caption-film-info-v3'&&Date.parse(item.metadata_retry_at||'')>Date.now())){
    item.source_details=await enrichSourceMetadata(item.source_caption,item.source_details);
    item.metadata_retry_at=new Date(Date.now()+6*3600000).toISOString();sourceMetadataChanged=true;
   }
  }
  if(sourceDetailsComplete(item.source_details)){
   if(item.caption_style!=='source_repost'){item.caption_style='source_repost';delete item.metadata_pending;sourceMetadataChanged=true;}
   if(item.status==='needs_review'&&releasableVerificationHold(item.review_reason)){item.status='ready';delete item.review_reason;sourceMetadataChanged=true;}
  }
  if(verifiedSourceIdentity(item.source_details,item.source_caption)){
   if(item.caption_style!=='source_repost'){item.caption_style='source_repost';delete item.metadata_pending;sourceMetadataChanged=true;}
   if(item.status==='needs_review'&&releasableVerificationHold(item.review_reason)){item.status='ready';delete item.review_reason;sourceMetadataChanged=true;}
  }
  if(!verifiedSourceIdentity(item.source_details,item.source_caption)&&['ready','discovered','publishing'].includes(item.status)){item.status='needs_review';item.review_reason='Exact title, year, and media type must be verified before publishing';sourceMetadataChanged=true;}
 }
 if(sourceMetadataChanged)await save();
 async function ingest(){const result=await discover(memory,sources);const metadata=await discoverTMDB(memory);await save();console.log(JSON.stringify({discovery:result,metadata}));return {discovery:result,metadata};}
 async function prepareOne(){
  const x=memory.items.find(x=>x.status==='discovered'&&!(Date.parse(x.prepare_retry_at)>Date.now()));if(!x)return {status:'empty'};
  try{
  const issues=validate(x);if(issues.length)throw new Error(issues.join('; '));trustedURL(x.source_url,sources.allowed_media_hosts);
  await fs.mkdir('work',{recursive:true});const sourceKey=createHash('sha256').update(x.source_url).digest('hex'),input=`work/source-${sourceKey}.mp4`,output=`work/${x.key}.mp4`;
  try{await fs.access(input);}catch{await download(x.source_url,input,sources.allowed_media_hosts);}const qa=formatVideo(input,output,x.scene);x.asset_sha256=await sha256(output);
  if(duplicate(x,memory.items)){x.status='duplicate';await save();return {status:'duplicate',key:x.key};}
  x.film=await enrichFilm(x.film);x.instagram_caption=caption(x,x.caption_style).text;x.threads_caption=caption(x,x.caption_style,true).text;
  x.video_url=await upload(output,x.asset_sha256);x.qa={...x.qa,media_verified:true,media:qa};x.status='ready';delete x.prepare_error;delete x.prepare_retry_at;
  }catch(error){
   x.prepare_failures=(x.prepare_failures||0)+1;x.prepare_error=error.message;
   x.prepare_retry_at=new Date(Date.now()+Math.min(240,15*2**(x.prepare_failures-1))*60000).toISOString();
   await save();return {status:'prepare_failed',key:x.key,error:error.message};
  }
  await save();const result={status:'prepared',key:x.key,title:x.film.title};console.log(JSON.stringify(result));return result;
 }
 async function refillQueue(){
  let plan=queuePlan(memory.items,brand);
  if(plan.full){const result={status:'queue_full',...plan,prepared:0,processed:0};console.log(JSON.stringify(result));return result;}
  await ingest();plan=queuePlan(memory.items,brand);
  let prepared=0,processed=0,duplicates=0;
  while(processed<plan.refill&&memory.items.some(x=>x.status==='discovered')&&!queuePlan(memory.items,brand).full){
   const result=await prepareOne();processed++;
   if(result.status==='prepared')prepared++;
   else if(result.status==='duplicate')duplicates++;
   else if(result.status==='prepare_failed')console.log(JSON.stringify(result));
   else break;
  }
  const after=queuePlan(memory.items,brand);const result={status:after.full?'queue_full':'queue_refill',...after,prepared,processed,duplicates};console.log(JSON.stringify(result));return result;
 }
 if(command==='discover')await ingest();
 else if(command==='prepare')console.log(JSON.stringify(await prepareOne()));
 else if(command==='refill')console.log(JSON.stringify(await refillQueue()));
 else if(command==='publish')console.log(JSON.stringify(await publish(memory,brand,save)));
 else if(command==='cycle'){
  let queue;
  try{queue=await refillQueue();}catch(error){
   const awaitingCollector=error.message==='source_feed_only is enabled but no scene feeds are configured';
   queue={status:awaitingCollector?'awaiting_local_source_collector':'refill_failed',error:error.message};
   memory.events.push({at:new Date().toISOString(),type:awaitingCollector?'awaiting_local_source_collector':'refill_failed',error:error.message});
   await save();
  }
  // publish() verifies each enabled platform independently. Do not let a
  // Threads credential/cooldown issue prevent an eligible Instagram reel.
  const publication=!brand.enabled?{status:'paused'}:await publish(memory,brand,save);
  console.log(JSON.stringify({queue,publication}));
  if(brand.enabled&&!memory.items.some(x=>['ready','partial','publishing','discovered'].includes(x.status))&&publication.status!=='published')throw new Error('Publishing starved: no eligible prepared videos available. Source ingestion or metadata recovery requires repair.');
 }
 else if(command==='doctor'){
  const checks={};for(const bin of ['ffmpeg','ffprobe']){try{execFileSync(bin,['-version'],{stdio:'pipe'});checks[bin]='available';}catch{checks[bin]='missing';}}
  for(const a of accounts(process.env,brand)){try{const me=await verifyAccount(a,brand[`${a.name}_handle`]);checks[a.name]=`verified @${me.username}`;}catch(e){checks[a.name]=e.message;}}
  const q=queuePlan(memory.items,brand);checks.media=process.env.GITHUB_REPOSITORY?'GitHub release assets':'missing GitHub repository configuration';checks.enabled=brand.enabled;checks.scene_sources=sources.feeds.length;checks.catalog_scenes=memory.items.length;checks.queue=`${q.ready}/${q.target} ready`;console.log(JSON.stringify(checks,null,2));
 }else if(command==='status'){
  const q=queuePlan(memory.items,brand);console.log(JSON.stringify({enabled:brand.enabled,queue:q,counts:memory.items.reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{}),platforms:memory.platforms,unresolved:memory.items.filter(x=>x.instagram_reconcile_required||x.threads_reconcile_required).map(x=>x.key)},null,2));
 }else throw new Error(`Unknown command ${command}`);
});
