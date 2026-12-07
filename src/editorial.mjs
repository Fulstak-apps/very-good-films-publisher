import {createHash} from 'node:crypto';
import {approvedSource} from './source-policy.mjs';
import {verifiedSourceIdentity} from './source-metadata.mjs';
import {isClassic,classicDailyProgress} from './classics.mjs';
import {sceneFirstCompare} from './scene-first.mjs';
export const styles=['film_info','scene_context','did_you_know','hidden_gem','performance','director','quote_scene'];
export function sceneKey(x){return createHash('sha256').update(`${x.film.id}|${x.scene.id}`).digest('hex');}
export function evidenceValid(e){return !!e && typeof e.text==='string' && e.text.trim().length>0 && /^https:\/\//.test(e.source_url||'');}
export function validate(x,ready=false){
 const errors=[]; const f=x.film||{}, s=x.scene||{};
 if(x.kind==='source_repost'){
  if(!approvedSource(x.source_post_url)||!f.id||!s.id)errors.push('Approved exact source post required');
  if(!x.source_caption?.trim()||x.qa?.source_verified!==true)errors.push('Verified source caption required');
  if(!(s.end>s.start&&s.start>=0&&s.end-s.start<=90))errors.push('Invalid scene interval');
  if(ready&&!verifiedSourceIdentity(x.source_details,x.source_caption))errors.push('Exact title, year, and media type must be verified before publishing');
  if(ready&&x.qa?.frame_preserved!==true)errors.push('Full source frame required before publishing');
  if(ready&&(!/^https:\/\//.test(x.video_url||'')||!/^[a-f0-9]{64}$/.test(x.asset_sha256||'')||x.qa?.media_verified!==true||x.qa?.branding!=='very-good-films-only-v1'))errors.push('Verified VGF-only video required');
  return errors;
 }
 if(!f.id||!f.title||!Number.isInteger(f.year)||f.year<1888||f.year>new Date().getFullYear()+1) errors.push('Invalid film identity/title/year');
 if(!['movie','tv'].includes(f.type)||!f.director?.length||!f.cast?.length||!f.genres?.length||!evidenceValid(f.synopsis)||!f.metadata_sources?.some(u=>/^https:\/\//.test(u))) errors.push('Missing sourced film metadata');
 if(f.imdb_rating!=null&&(!/^tt\d+$/.test(f.imdb_id||'')||!/^https:\/\//.test(f.imdb_rating_source||'')||!(f.imdb_rating>=0&&f.imdb_rating<=10)||!Number.isFinite(Date.parse(f.rating_checked_at)))) errors.push('IMDb rating needs IMDb identity, source and timestamp');
 if(!s.id||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<=s.start||s.end-s.start>90) errors.push('Invalid scene interval (maximum 90 seconds)');
 if(!evidenceValid(s.context)) errors.push('Scene context must have evidence');
 if(!/^https:\/\//.test(x.source_url||'')) errors.push('HTTPS clip source required');
 if(!['licensed','owned','public_domain'].includes(x.rights?.status)||!/^https:\/\//.test(x.rights?.evidence_url||'')) errors.push('Clip source needs documented reuse rights');
 if(x.qa?.identity_verified!==true||x.qa?.scene_verified!==true) errors.push('Film and scene identity must be verified');
 if(ready&&(!x.video_url||!/^https:\/\//.test(x.video_url)||!x.asset_sha256||x.qa?.media_verified!==true)) errors.push('Formatted and verified video required');
 return errors;
}
const profileHandle='verygood.films';
const captionText=value=>String(value??'').replace(/<[^>]*>/g,' ').replace(/https?:\/\/\S+|(?:^|\s)[@#][\p{L}\p{N}_.]+/gu,' ').replace(/\s+/gu,' ').trim();
const length=text=>[...text].length;
function fitText(text,limit){
 if(length(text)<=limit)return text;
 const clipped=[...text].slice(0,Math.max(0,limit-1)).join('');
 // Prefer a complete sentence instead of leaving half a plot sentence.
 const ended=[...clipped.matchAll(/[.!?](?=\s|$)/g)].at(-1);
 if(ended&&ended.index>=clipped.length*.62)return clipped.slice(0,ended.index+1);
 return clipped.replace(/\s+\S*$/,'').trimEnd()+'…';
}
export function caption(x,_preferred='film_info',threads=false,destination=threads?'threads':'instagram'){
 const repost=x.kind==='source_repost', f=repost?x.source_details||{}:x.film||{};
 const title=repost?verifiedSourceIdentity(f,x.source_caption):f.title;
 if(!title||!Number.isInteger(f.year))throw new Error('Verified movie title and year required before caption rendering');
 let synopsis=captionText(repost?f.synopsis:f.synopsis?.text);
 // Older Wikipedia imports are cut at a fixed character count upstream.
 // Drop the truncated final fragment when there is a complete sentence.
 if(repost&&/^https:\/\/en\.wikipedia\.org\/wiki\//.test(f.metadata_source||'')&&!/[.!?]$/.test(synopsis)){
  const boundary=[...synopsis.matchAll(/[.!?](?=\s+[\p{Lu}\d])/gu)].at(-1);
  if(boundary&&boundary.index>=synopsis.length*.45)synopsis=synopsis.slice(0,boundary.index+1);
 }
 const director=captionText(Array.isArray(f.director)?f.director.join(' & '):f.director);
 if(!synopsis||!director)throw new Error('Verified synopsis and director or series credit required before caption rendering');
 const heading=captionText(title).toUpperCase()+` (${f.year}) 🎬`;
 const credit=f.type==='tv'?`Series credit: ${director}`:`Directed by ${director}`;
 // Keep the original editorial byline layout. Only add a second editorial
 // paragraph when an editor has supplied sourced direction notes.
 const direction=!repost&&evidenceValid(x.scene?.direction)?captionText(x.scene.direction.text):'';
 const limit=threads?500:2200;
 const section=f.type==='tv'?'About the series':'About the film';
 const prefix=heading+'\n\n'+section+'\n';
 // Instagram and Threads link native @mentions. Facebook's video description
 // uses the full Instagram link rather than relying on plain text tagging.
 const footer=destination==='facebook'
  ?`Follow @${profileHandle}: https://www.instagram.com/${profileHandle}/`
  :`Follow @${profileHandle}`;
 const tail='\n\n'+footer;
 const credits='\n\n'+credit;
 const room=limit-length(prefix+credits+tail);
 if(room<=0)throw new Error('Credit line is too long for caption rendering');
 const second=!threads&&direction&&length(synopsis)+length(direction)+2<=room?'\n\n'+direction:'';
 return {style:'film_info',text:prefix+fitText(synopsis,room-length(second))+second+credits+tail};
}
const workValue=x=>({title:x.source_details?.title||x.film?.title,year:x.source_details?.year||x.film?.year,type:x.source_details?.type||x.film?.type});
export function sameWork(a,b){
 const x=workValue(a),y=workValue(b),normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g,'');
 return Boolean(normalize(x.title)&&normalize(x.title)===normalize(y.title)&&Number(x.year)===Number(y.year)&&String(x.type||'movie')===String(y.type||'movie'));
}
export function duplicate(x,items){return items.some(y=>y.key!==x.key&&['ready','partial','publishing','published'].includes(y.status||'ready')&&(sameWork(x,y)||y.key===sceneKey(x)||y.asset_sha256&&y.asset_sha256===x.asset_sha256||y.film.id===x.film.id&&y.scene.start<x.scene.end&&x.scene.start<y.scene.end));}
export function eligible(items,brand,now=Date.now()){
 const active=items.find(x=>x.status==='publishing'); if(active)return active;
 const posted=items.filter(x=>x.instagram_published_at);
 if(posted.filter(x=>now-Date.parse(x.instagram_published_at)<86400000).length>=brand.daily_cap)return null;
 if(posted.some(x=>now-Date.parse(x.instagram_published_at)<brand.minimum_gap_minutes*60000))return null;
 const recentSources=posted.slice().sort((a,b)=>Date.parse(b.instagram_published_at)-Date.parse(a.instagram_published_at)).slice(0,6).map(x=>x.source_post_url?.split('/')[3]).filter(Boolean);
 const candidates=items.filter(x=>{
  if(!['ready','partial'].includes(x.status)||Date.parse(x.publish_after||'')>now)return false;
  // A partial record already has a durable platform container.  Polling that
  // container is idempotent and guarded by advanceContainer's two-minute
  // check interval, so a generic retry timer must not bury a finished Reel
  // behind unrelated ready items for another full posting slot.
  const resumable=x.status==='partial'&&['instagram','threads','facebook'].some(p=>x[`${p}_container_id`]&&!x[`${p}_media_id`]&&!x[`${p}_abandoned_at`]);
  if(!resumable&&Date.parse(x.publish_retry_at||'')>now)return false;
  return x.status==='partial'||!posted.some(y=>sameWork(x,y));
 });
 const diversified=candidates.filter(x=>{const source=x.source_post_url?.split('/')[3];return !source||recentSources.filter(y=>y===source).length<2;});
 const progress=classicDailyProgress(items,brand,now);
 if(progress.confirmed<progress.due){const classic=candidates.find(isClassic);if(classic)return classic;}
 const compare=sceneFirstCompare(items,brand.scene_first);
 const choose=(a,b)=>(a.status==='ready'?0:1)-(b.status==='ready'?0:1)||(compare?.(a,b)??0)||(b.priority||0)-(a.priority||0);
 const modern=diversified.filter(x=>!isClassic(x));
 if(modern.length)return modern.sort(choose)[0];
 // Public-domain films have explicit daily slots. Never use them as an
 // unlimited fallback when the modern approved-source queue is empty. A
 // valid modern clip from a recently used source is still better than an
 // idle account, so only relax source diversity as a final fallback.
 const anyModern=candidates.filter(x=>!isClassic(x));
 const nextModern=anyModern.sort(choose)[0];
 if(nextModern)return nextModern;
 // Emergency continuity reserve: when every approved-source clip is gone,
 // use an already prepared classic rather than leaving both feeds silent.
 return candidates.find(isClassic)||null;
}
