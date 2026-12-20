import {refillHealth} from '../src/refill-health.mjs';
import fs from 'node:fs/promises';
const memory=JSON.parse(await fs.readFile('state/memory.json','utf8'));
const brand=JSON.parse(await fs.readFile('config/brand.json','utf8'));
const now=Date.now();
const published=memory.items.filter(x=>x.instagram_published_at&&x.instagram_media_id).sort((a,b)=>Date.parse(b.instagram_published_at)-Date.parse(a.instagram_published_at));
const last=published[0]?Date.parse(published[0].instagram_published_at):0;
// Treat resumable partial deliveries as available capacity.  A partial record
// is not an empty queue: it has a persisted container that the next cycle can
// safely inspect without recreating an upload.
const ready=memory.items.filter(x=>['ready','partial'].includes(x.status)).length;
const publishing=memory.items.filter(x=>x.status==='publishing').length;
const needsReview=memory.items.filter(x=>x.status==='needs_review').length;
const recentErrors=memory.items.filter(x=>x.instagram_error||x.threads_error).slice(-10).map(x=>({key:x.key,instagram:x.instagram_error_class,threads:x.threads_error_class}));
const hoursSinceLast=last?(now-last)/3600000:null;
const stalePublishing=memory.items.filter(x=>x.status==='publishing'&&now-Date.parse(x.updated_at||x.instagram_container_created_at||x.threads_container_created_at||0)>15*60_000).length;
const delivery=Object.fromEntries(['instagram','threads'].filter(p=>brand.platforms?.[p]!==false).map(p=>{
 const latest=memory.items.filter(x=>x.video_url&&x[`${p}_media_id`]&&x[`${p}_published_at`]).sort((a,b)=>Date.parse(b[`${p}_published_at`])-Date.parse(a[`${p}_published_at`]))[0];
 const age=latest?(now-Date.parse(latest[`${p}_published_at`]))/3600000:null;
 // A partial item completed on Instagram already carries a confirmed
 // delivery to this platform from an earlier slot (its media ID exists),
 // so no fresh post to this platform is possible or needed for that slot.
 // Counting only wall-clock freshness fails the watchdog for the whole
 // partial-drain phase even though the publisher just posted: e.g. on
 // 2026-10-30 the 14:35 and 11:40 PT watchdog runs failed with a fresh
 // Instagram post minutes old, solely because Threads' latest timestamp
 // was the 20:17Z / 09:28Z post while the queue held only partials whose
 // Threads delivery dated to Oct 28. A fresh Instagram-only post with no
 // media ID on this platform (threads_pending) must still fail, so this
 // exception applies only when the latest Instagram post itself already
 // has a confirmed media ID on this platform.
 const headItemConfirmed=Boolean(published[0]?.[`${p}_media_id`]&&published[0]?.[`${p}_published_at`]&&hoursSinceLast!==null&&hoursSinceLast<=1);
 return [p,{mediaId:latest?.[`${p}_media_id`]||null,hoursSinceVideo:age,headItemConfirmed,healthy:age!==null&&(age<=1||headItemConfirmed)}];
}));
// Report Facebook separately: missing credentials require a Page admin, not watchdog dispatches.
const facebookLatest=memory.items.filter(x=>x.facebook_media_id&&x.facebook_published_at).sort((a,b)=>Date.parse(b.facebook_published_at)-Date.parse(a.facebook_published_at))[0];
const facebook={enabled:brand.platforms?.facebook===true,credentials:memory.platforms?.facebook?.credentials||'unknown',lastError:memory.platforms?.facebook?.last_error||null,mediaId:facebookLatest?.facebook_media_id||null,publishedAt:facebookLatest?.facebook_published_at||null,pending:memory.items.filter(x=>x.facebook_pending&&!x.facebook_publish_requested_at&&!x.facebook_abandoned_at&&now-Date.parse(x.published_at||'')<24*3600_000).length,needsReconciliation:memory.items.filter(x=>x.facebook_publish_requested_at&&!x.facebook_media_id).length};
let sourceLedger={};try{sourceLedger=JSON.parse(await fs.readFile('monitor/source-ledger.json','utf8'));}catch{}
const sourceRecovery={restricted:Boolean(sourceLedger.session_error),reason:sourceLedger.session_error||null,retryAfter:sourceLedger.retry_after||null};
// A low queue is a refill warning, not a publishing outage. Treating it as a
// hard failure made the five-minute watchdog dispatch overlapping recovery
// jobs immediately after a confirmed post. The watchdog must wake the
// publisher only for actual delivery, processing, or source-session trouble.
// An expired collector login is degraded refill capacity, not a current video
// outage while several hours of prepared inventory remain. Escalate it to an
// unhealthy watchdog state only when the ready reserve falls below two hours.
const deliveryHealthy=Object.values(delivery).every(x=>x.healthy)&&stalePublishing===0;
const refillStatus=refillHealth(memory.items,brand,sourceLedger,now);
const {readyReserveHours}=refillStatus;
const refillNeeded=brand.enabled&&refillStatus.refillNeeded;
const queueHours=readyReserveHours;
const refillHealthy=!refillNeeded||(!sourceRecovery.restricted&&!refillStatus.refill.exhausted);
const blockage=sourceRecovery.restricted?'collector_session_restricted':refillStatus.refill.exhausted?'approved_inventory_exhausted':readyReserveHours===0?'no_dispatchable_reserve':null;
const healthy=!brand.enabled||(deliveryHealthy&&refillHealthy);
const report={at:new Date().toISOString(),healthy,ready,publishing,stalePublishing,needsReview,lastInstagramPost:published[0]?.instagram_published_at||null,lastInstagramMediaId:published[0]?.instagram_media_id||null,hoursSinceLast,sourceAccounts:JSON.parse(await fs.readFile('config/sources.json','utf8')).instagram_source_accounts.map(x=>x.handle),recentErrors};
Object.assign(report,refillStatus,{blockage});
Object.assign(report,{delivery,facebook,queueHours,queueLow:queueHours<2,readyReserveHours,refillNeeded,sourceRecovery,deliveryHealthy,refillHealthy});
await fs.writeFile('health-report.json',JSON.stringify(report,null,2)+'\n');
const summary=process.env.GITHUB_STEP_SUMMARY;
if(summary)await fs.appendFile(summary,`### Very Good Films health\n\n- Status: **${healthy?'healthy':'attention required'}**\n- Ready queue: **${ready}**\n- Publishing: **${publishing}**\n- Needs review: **${needsReview}**\n- Last Instagram post: **${report.lastInstagramPost||'none'}**\n- Hours since last post: **${hoursSinceLast===null?'n/a':hoursSinceLast.toFixed(2)}**\n`);
console.log(JSON.stringify(report));
if(summary)await fs.appendFile(summary,`\n- Source refill: **${sourceRecovery.restricted?'restricted':'no session restriction recorded'}**\n- Refill retry: **${sourceRecovery.retryAfter||'normal schedule'}**\n- Source detail: ${sourceRecovery.reason||'none'}\n`);
if(summary&&facebook.enabled)await fs.appendFile(summary,`\n- Facebook credentials: **${facebook.credentials}**\n- Last Facebook video ID: **${facebook.mediaId||'none'}**\n- Facebook uploads needing manual reconciliation: **${facebook.needsReconciliation}**\n`);
if(!healthy&&process.env.VGF_HEALTH_STRICT==='1')process.exitCode=1;
