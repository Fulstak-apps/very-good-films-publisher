import {readFile} from 'node:fs/promises';
import {advanceContainer} from './container-state.mjs';
import {caption,eligible,validate} from './editorial.mjs';
import {sceneFirstMetadata} from './scene-first.mjs';
import {cleanupLocalMedia} from './media.mjs';
export async function graph(base,token,path,params={},method='GET'){
 const url=new URL(`${base}/${path}`); const init={method,headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(60000)};
 if(method==='GET')for(const [k,v]of Object.entries(params))url.searchParams.set(k,v);else init.body=new URLSearchParams(params);
 const res=await fetch(url,init);let data;try{data=await res.json();}catch{throw new Error(`Meta returned unreadable response (${res.status})`);}
 if(!res.ok||data.error){const detail=data.error?.error_user_msg||data.error?.message||data.error?.type||'no detail';const e=new Error(`Meta HTTP ${res.status}, code ${data.error?.code??'unknown'}, subcode ${data.error?.error_subcode??'none'}: ${detail}`);e.code=data.error?.code;e.subcode=data.error?.error_subcode;e.definitiveRejection=res.status<500&&!!data.error;e.rateLimited=res.status===429||[4,17,32,613,9].includes(data.error?.code);throw e;}return data;
}
export function accounts(env=process.env,brand={}){return [{name:'instagram',base:'https://graph.instagram.com',id:env.INSTAGRAM_USER_ID,token:env.INSTAGRAM_ACCESS_TOKEN},{name:'threads',base:'https://graph.threads.net/v1.0',id:env.THREADS_USER_ID,token:env.THREADS_ACCESS_TOKEN},{name:'facebook',base:'https://graph.facebook.com/v24.0',id:env.FACEBOOK_PAGE_ID,token:env.FACEBOOK_PAGE_ACCESS_TOKEN}].filter(a=>brand.platforms?.[a.name]!==false && a.id && a.token);}
export function facebookCredentialStatus(env=process.env,brand={}){
 if(brand.platforms?.facebook!==true)return 'disabled';
 return env.FACEBOOK_PAGE_ID?.trim()&&env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim()?'configured':'missing_credentials';
}
export function facebookBacklogEligible(item,now=Date.now()){
 const at=Date.parse(item.published_at||'');
 return item.status==='published'&&Boolean(item.instagram_media_id)&&item.facebook_pending===true&&!item.facebook_media_id&&!item.facebook_publish_requested_at&&!item.facebook_abandoned_at&&Number.isFinite(at)&&at<=now&&now-at<24*3600_000;
}
export async function repairFacebookCaption(a,memory,save,fix){
 const item=memory.items.find(x=>x.key===fix.key&&x.facebook_media_id===fix.video_id);
 if(!item||item.facebook_caption_repaired_at||item.facebook_caption_repair_failed_at)return false;
 const read=()=>graph(a.base,a.token,fix.video_id,{fields:'id,description,from'});
 try{
  const live=await read();
  if(String(live.id)!==fix.video_id||String(live.from?.id)!==String(a.id))throw new Error('Facebook caption repair stopped: Page or video identity mismatch');
  if(live.description!==fix.new_caption){
   if(!live.description?.includes(fix.old_phrase))throw new Error('Facebook caption repair stopped: live caption changed since review');
   const updated=await graph(a.base,a.token,fix.video_id,{description:fix.new_caption},'POST');
   if(updated?.success!==true)throw new Error('Facebook did not confirm caption edit');
   const check=await read();
   if(check.description!==fix.new_caption)throw new Error('Facebook caption edit did not verify on readback');
  }
  item.facebook_caption=fix.new_caption;item.facebook_caption_repaired_at=new Date().toISOString();await save();return true;
 }catch(e){
  item.facebook_caption_repair_failed_at=new Date().toISOString();item.facebook_caption_repair_error=e.message;await save();return false;
 }
}
export function facebookCatchupEligible(item,keys){
 return keys.has(item.key)&&item.status==='published'&&Boolean(item.instagram_media_id)&&!item.facebook_media_id&&!item.facebook_publish_requested_at&&!item.facebook_abandoned_at;
}
export function facebookSlotOpen(items,brand,now=Date.now()){
 const dates=items.map(x=>Date.parse(x.facebook_published_at||'')).filter(t=>Number.isFinite(t)&&t<=now);
 const latest=dates.reduce((n,t)=>Math.max(n,t),0);
 const gap=Math.max(30,Number(brand.minimum_gap_minutes)||0);
 return (!latest||now-latest>=gap*60000)&&dates.filter(t=>now-t<86400000).length<Math.min(48,Number(brand.daily_cap)||48);
}
const facebookTitleLine=text=>String(text||'').split('\n')[0].normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
async function facebookCatchupDuplicate(a,item){
 const expected=facebookTitleLine(caption(item,item.caption_style,false,'facebook').text);
 if(!expected)throw new Error('missing title for Facebook duplicate check');
 const [reels,posts]=await Promise.all([
  graph(a.base,a.token,`${a.id}/video_reels`,{fields:'id,description',limit:'100'}),
  graph(a.base,a.token,`${a.id}/published_posts`,{fields:'id,message',limit:'100'}),
 ]);
 if(!Array.isArray(reels.data)||!Array.isArray(posts.data))throw new Error('Facebook inventory unavailable');
 return [...reels.data,...posts.data].find(v=>[v.description,v.message].some(t=>facebookTitleLine(t)===expected))?.id||null;
}
async function sendFacebookVideo(a,item,state,save){
 const text=caption(item,item.caption_style,false,'facebook').text;
 item.facebook_publish_requested_at=new Date().toISOString();
 await save();
 let response;
 try{
  response=await graph(a.base,a.token,`${a.id}/videos`,{file_url:item.video_url,description:text},'POST');
  if(!response?.id)throw new Error('Facebook returned no video ID; check the Page before retrying');
 }catch(error){
  const kind=classifyMetaError(error);
  item.facebook_error_class=kind;
  item.facebook_error=error.message;
  if(error.definitiveRejection){
   delete item.facebook_publish_requested_at;
   if(kind==='permanent'||kind==='caption_too_long')item.facebook_abandoned_at=new Date().toISOString();
  }
  state.retry_at=new Date(Date.now()+(kind==='rate_limited'?60:15)*60000).toISOString();
  await save();
  return false;
 }
 item.facebook_caption=text;item.facebook_media_id=response.id;item.facebook_published_at=new Date().toISOString();
 delete item.facebook_pending;delete item.facebook_error;delete item.facebook_error_class;
 await save();
 return true;
}
export function threadsBacklogEligible(item,state={},now=Date.now()){
 if(item.status!=='published'||item.threads_pending!==true||item.threads_media_id||item.threads_abandoned_at)return false;
 if(Date.parse(state.retry_at||'')>now)return false;
 if(!item.threads_reconcile_required)return true;
 const requested=Date.parse(item.threads_publish_requested_at||'');
 return Number.isFinite(requested)&&now-requested>=35*60_000;
}
export function selectPublishCandidate(items,brand,now=Date.now()){
 const quarantined=[];
 for(let attempts=0;attempts<=items.length;attempts++){
  const item=eligible(items,brand,now);
  if(!item)return {item:null,quarantined};
  const errors=validate(item,true);
  if(!errors.length)return {item,quarantined};
  item.status='needs_review';item.review_reason=`Pre-publish validation failed: ${errors.join('; ')}`;item.updated_at=new Date(now).toISOString();quarantined.push({key:item.key,errors});
 }
 return {item:null,quarantined};
}
export function releaseFailedItem(item,platformNames,platformState,now=Date.now(),force=false){
 if(item.status!=='publishing'||platformNames.some(name=>item[`${name}_media_id`]))return false;
 const uncertain=platformNames.some(name=>item[`${name}_reconcile_required`]);
 const activeContainer=platformNames.some(name=>item[`${name}_container_id`]&&!item[`${name}_abandoned_at`]);
 if(activeContainer&&!uncertain&&!force)return false;
 if(uncertain){
  item.status='needs_review';item.review_reason='A platform publish result is uncertain; held to prevent a duplicate post.';
 }else{
  item.status='ready';
  const retryTimes=platformNames.map(name=>Date.parse(platformState[name]?.retry_at||'')).filter(t=>Number.isFinite(t)&&t>now);
  item.publish_retry_at=new Date(retryTimes.length?Math.max(...retryTimes):now+15*60000).toISOString();
 }
 item.updated_at=new Date(now).toISOString();
 return true;
}
export function classifyMetaError(error){const code=Number(error?.code),sub=Number(error?.subcode);if(code===36004&&sub===2207010)return 'caption_too_long';if(code===4||code===17||code===32||code===613||code===9||error?.rateLimited)return 'rate_limited';if(code===190)return 'auth';if(error?.definitiveRejection)return 'permanent';return 'transient';}
export async function verifyAccount(a,handle){if(!a.id||!a.token)throw new Error(`${a.name}: missing credentials`);const fields=a.name==='facebook'?'id,name':'id,username';const me=await graph(a.base,a.token,a.name==='facebook'?'me':a.id,{fields});if(String(me.id)!==String(a.id))throw new Error(`${a.name}: account identity mismatch`);if(handle&&((['instagram','threads'].includes(a.name)&&me.username?.toLowerCase()!==handle.toLowerCase())||(a.name==='facebook'&&me.name?.trim().toLowerCase()!==handle.trim().toLowerCase())))throw new Error(`${a.name}: account identity mismatch`);return me;}
export async function publish(memory,brand,save){
 if(!brand.enabled)return {status:'paused'};
 // Verify each destination independently. A Threads outage must never prevent
 // Instagram from publishing (or vice versa); the unavailable platform will be
 // resumed from the same item on a later run.
 const configured=accounts(process.env,brand), verificationErrors=[];
 const fbCredentialStatus=facebookCredentialStatus(process.env,brand);
 if(fbCredentialStatus!=='disabled'){
  const state=memory.platforms.facebook??={};
  if(state.credentials!==fbCredentialStatus){state.credentials=fbCredentialStatus;await save();}
  if(fbCredentialStatus==='missing_credentials')verificationErrors.push('Facebook: missing FACEBOOK_PAGE_ID or FACEBOOK_PAGE_ACCESS_TOKEN');
 }
 const aa=[];
 for(const a of configured){
  const state=memory.platforms[a.name]??={};
  if(Date.parse(state.retry_at||'')>Date.now()){verificationErrors.push(`${a.name}: cooling down until ${state.retry_at}`);continue;}
  try{await verifyAccount(a,brand[`${a.name}_handle`]);aa.push(a);if(state.last_error){delete state.last_error;await save();}}
  catch(error){
   state.retry_at=new Date(Date.now()+15*60_000).toISOString();
   state.last_error=error.message;
   verificationErrors.push(`${a.name}: ${error.message}`);
  }
 }
 if(!aa.length){
  let released=false;
  for(const pending of memory.items.filter(x=>x.status==='publishing'))released=releaseFailedItem(pending,configured.map(a=>a.name),memory.platforms,Date.now(),true)||released;
  await save();return {status:'no_available_platform',errors:verificationErrors,released};
 }
 // A state save can succeed after the platform returned a media ID but before
 // the final status write. Close that partial completion before selecting the
 // next item so a stale `publishing` state never blocks the queue.
 for(const pending of memory.items.filter(x=>x.status==='publishing')){
  if(configured.every(a=>pending[`${a.name}_media_id`])){
   pending.status='published';pending.published_at??=new Date().toISOString();
   for(const a of aa)delete pending[`${a.name}_error`];
   await save();
  }
 }
 // A confirmed Instagram Reel completes the primary delivery lane. If Threads
 // was down, retain its outstanding delivery separately so it cannot hold the
 // next Instagram slot hostage.
 const threadsAvailable=aa.some(a=>a.name==='threads');
 let backlogQuarantined=false;
 let threadsBacklog=null;
 if(threadsAvailable){
  for(const pending of memory.items){
   if(!threadsBacklogEligible(pending,memory.platforms.threads))continue;
   const errors=validate(pending,true);
   if(!errors.length){
    threadsBacklog=pending;
    if(pending.threads_review_reason){delete pending.threads_review_reason;backlogQuarantined=true;}
    break;
   }
   // This is only a missing Threads delivery; existing IG/FB posts remain
   // published and must continue to count toward pacing and duplicate checks.
   const reason=`Pre-publish validation failed: ${errors.join('; ')}`;
   if(pending.threads_review_reason!==reason){pending.threads_review_reason=reason;backlogQuarantined=true;}
  }
 }
 const selection=threadsBacklog?{item:threadsBacklog,quarantined:[]}:aa.some(a=>a.name!=='facebook')?selectPublishCandidate(memory.items,brand):{item:null,quarantined:[]};
 const item=selection.item;
 if(selection.quarantined.length||backlogQuarantined)await save();
 const facebook=aa.find(a=>a.name==='facebook');
 if(facebook&&brand.facebook_catchup){
  const corrections=JSON.parse(await readFile(new URL('../config/facebook-caption-repairs.json',import.meta.url),'utf8'));
  for(const fix of corrections)if(await repairFacebookCaption(facebook,memory,save,fix))return {status:'facebook_caption_repaired',key:fix.key,errors:verificationErrors};
 }
 const facebookCanPost=facebook&&facebookSlotOpen(memory.items,brand);
 if(!item){
  const keys=new Set(brand.facebook_catchup?.keys||[]);
  const pending=facebookCanPost&&memory.items.find(x=>facebookBacklogEligible(x)&&!validate(x,true).length);
  const historical=facebookCanPost&&!pending&&memory.items.filter(x=>facebookCatchupEligible(x,keys)&&!x.facebook_catchup_duplicate_id&&!validate(x,true).length).sort((a,b)=>b.published_at.localeCompare(a.published_at))[0];
  const next=pending||historical;
  if(next){
   if(historical){
    let duplicate;
    try{duplicate=await facebookCatchupDuplicate(facebook,historical);}
    catch(e){return {status:'facebook_inventory_check_failed',errors:[...verificationErrors,e.message]};}
    if(duplicate){
     historical.facebook_catchup_duplicate_id=duplicate;await save();
     return {status:'facebook_duplicate_skipped',key:historical.key,errors:verificationErrors};
    }
   }
   const delivered=await sendFacebookVideo(facebook,next,memory.platforms.facebook,save);
   return {status:delivered?'facebook_published':'facebook_pending',key:next.key,errors:[...verificationErrors,...[next.facebook_error].filter(Boolean)]};
  }
  return {status:'no_eligible_scene',quarantined:selection.quarantined,errors:verificationErrors};
 }
 const existingDelivery=['instagram','threads','facebook'].some(p=>item[`${p}_container_id`]||item[`${p}_media_id`]||item[`${p}_reconcile_required`]);
 const sceneFirstSettings=brand.scene_first?.enabled&&(!existingDelivery||item.scene_first_trial)?brand.scene_first:null;
 const sceneFirst=sceneFirstMetadata(item,sceneFirstSettings);
 if(!threadsBacklog){
  if(sceneFirst&&!existingDelivery)item.scene_first_trial={lane:sceneFirst.lane,cover_offset_ms:sceneFirst.cover_offset_ms};
  item.status='publishing';item.updated_at=new Date().toISOString();await save();
 }
 for(const a of aa){
  if(a.name==='facebook')continue;
  if(item[`${a.name}_media_id`]||item[`${a.name}_abandoned_at`])continue;
  memory.platforms[a.name]??={};const state=memory.platforms[a.name];if(Date.parse(state.retry_at||'')>Date.now())continue;
  try{
   if(a.name==='instagram'){
    const q=await graph(a.base,a.token,`${a.id}/content_publishing_limit`,{fields:'quota_usage,config'});const d=q.data?.[0];if(!d||!Number.isFinite(d.quota_usage)||!d.config?.quota_total)throw new Error('Cannot verify Instagram quota');if(d.quota_usage>=d.config.quota_total){state.retry_at=new Date(Date.now()+3600000).toISOString();await save();continue;}
   }
   const text=caption(item,item.caption_style,a.name==='threads',a.name).text;
   await advanceContainer({item,prefix:a.name,save,
    create:async()=>{
     const created=await graph(a.base,a.token,`${a.id}/${a.name==='instagram'?'media':'threads'}`,a.name==='instagram'?{media_type:'REELS',video_url:item.video_url,caption:text,share_to_feed:'true',...(Number.isInteger(sceneFirst?.cover_offset_ms)?{thumb_offset:String(sceneFirst.cover_offset_ms)}:{})}:{media_type:'VIDEO',video_url:item.video_url,text},'POST');
     if(created?.id)item[`${a.name}_caption`]=text;
     return created;
    },
    inspect:id=>graph(a.base,a.token,id,{fields:a.name==='instagram'?'status_code,status':'status,error_message'}),
    publish:id=>graph(a.base,a.token,`${a.id}/${a.name==='instagram'?'media_publish':'threads_publish'}`,{creation_id:id},'POST')});
  }catch(e){const kind=classifyMetaError(e);item[`${a.name}_error`]=e.message;item[`${a.name}_error_class`]=kind;state.retry_at=new Date(Date.now()+(kind==='rate_limited'?3600000:kind==='transient'?15*60000:0)).toISOString();if(['caption_too_long','permanent'].includes(kind)){item.status='needs_review';item.review_reason=`${a.name} rejected this item: ${kind}`;}await save();}
 }
 if(item.instagram_media_id){
  item.status='published';item.published_at??=new Date().toISOString();item.updated_at=new Date().toISOString();
  if(configured.some(a=>a.name==='threads')&&!item.threads_media_id&&!item.threads_abandoned_at)item.threads_pending=true;
  else delete item.threads_pending;
  if(!threadsBacklog&&fbCredentialStatus!=='disabled'&&!item.facebook_media_id&&!item.facebook_abandoned_at)item.facebook_pending=true;
  await save();
  if(facebookCanPost&&facebookBacklogEligible(item))await sendFacebookVideo(facebook,item,memory.platforms.facebook,save);
  const allEnabledConfirmed=configured.every(a=>item[`${a.name}_media_id`]||item[`${a.name}_abandoned_at`]);
  if(allEnabledConfirmed)await cleanupLocalMedia(item);
 }
 else if(aa.some(a=>item[`${a.name}_media_id`])&&item.status==='publishing'){item.status='partial';item.publish_retry_at=new Date(Date.now()+15*60000).toISOString();item.updated_at=new Date().toISOString();await save();}
 else if(releaseFailedItem(item,configured.map(a=>a.name),memory.platforms)){await save();}
 return {status:item.status,key:item.key,errors:[...verificationErrors,...configured.map(a=>item[`${a.name}_error`]).filter(Boolean)]};
}
