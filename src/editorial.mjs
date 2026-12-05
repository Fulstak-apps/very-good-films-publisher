import {createHash} from 'node:crypto';
import {approvedSource} from './source-policy.mjs';
import {sourceDetailsComplete,verifiedSourceIdentity} from './source-metadata.mjs';
import {isClassic,classicDailyProgress} from './classics.mjs';
import {sceneFirstMetadata,sceneFirstCompare} from './scene-first.mjs';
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
export function caption(x,preferred='film_info',threads=false,sceneFirstSettings=null){
 const sceneFirst=sceneFirstMetadata(x,sceneFirstSettings);
 if(sceneFirst){
  const d=x.source_details||{};
  const title=x.kind==='source_repost'?verifiedSourceIdentity(d,x.source_caption):x.film?.title;
  const year=x.kind==='source_repost'?d.year:x.film?.year;
  if(!title)throw new Error('Verified movie title required before caption rendering');
  // No film synopsis, invented scene claim, or borrowed source-caption copy.
  // With no reviewed hook, use the verified ID instead of making one up.
  const heading=`${title}${year?` (${year})`:''} 🎬`;
  const text=sceneFirst.hook?`${sceneFirst.hook}

${heading}`:heading;
  return {style:'scene_first',text:[...text].slice(0,threads?500:2200).join('')};
 }
 if(x.kind==='source_repost'){
  // Source posts often contain advertisements, hashtags, account mentions,
  // and stale promotion copy. Captions use the verified catalog record only,
  // so the page never republishes that noise as film context.
  const d=x.source_details||{};
  const truncate=(value,n)=>[...value].length<=n?value:[...value].slice(0,Math.max(0,n-1)).join('').trimEnd()+'…';
  // Threads accepts 500 characters. Instagram retains the exact caption;
  // Threads only trims when its platform limit makes that unavoidable.
  const title=verifiedSourceIdentity(d,x.source_caption);
  if(!title)throw new Error('Verified movie title required before caption rendering');
  const limit=threads?500:2200;
  const heading=`${title.toUpperCase()}${d.year?` (${d.year})`:''} 🎬`;
  const creditLines=[];
  if(d.director)creditLines.push(`Directed by ${d.director}`);
  if(Array.isArray(d.cast)&&d.cast.length)creditLines.push(`Starring ${d.cast.join(', ')}`);
  const credits=creditLines.length?`\n\n${creditLines.join('\n')}`:'';
  const synopsisRoom=Math.max(0,limit-[...heading+credits].length-18);
  const overview=d.synopsis&&synopsisRoom>1?`\n\nAbout the film:\n${truncate(d.synopsis,synopsisRoom)}`:'';
  let rendered=`${heading}${overview}${credits}`;
  rendered=truncate(rendered,limit);
  return {style:'source_repost',text:rendered};
 }
 const f=x.film,s=x.scene; let style=preferred;
 const needed={did_you_know:s.trivia,hidden_gem:s.why_watch,performance:s.performance,director:s.direction,quote_scene:s.quote};
 if(style in needed&&!evidenceValid(needed[style])) style='film_info';
 let heading=`${f.title.toUpperCase()} (${f.year}) 🎬`, body;
 switch(style){
 case 'scene_context':body=s.context.text;break;
 case 'did_you_know':body=`Did you know? ${s.trivia.text}`;break;
 case 'hidden_gem':body=s.why_watch.text;break;
 case 'performance':body=s.performance.text;break;
 case 'director':body=s.direction.text;break;
 case 'quote_scene':body=`“${s.quote.text}”`;break;
 default:body=f.synopsis.text;
 }
 const credits=style==='film_info'?`\n\nDirected by ${f.director.join(' & ')}\nStarring ${f.cast.slice(0,3).join(', ')}`:'';
 const rating=f.imdb_rating!=null?`\n\n⭐ IMDb: ${f.imdb_rating}`:'';
 let text=`${heading}\n\n${body}${credits}${rating}\n\nVery Good Films.`;
 const limit=threads?500:2200;
 if([...text].length>limit){const tail='\n\nVery Good Films.'; const prefix=heading+'\n\n';text=prefix+[...body].slice(0,limit-[...prefix+tail].length-1).join('').trimEnd()+'…'+tail;}
 return {text,style};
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
