// Instagram captions frequently use mathematical bold/italic Unicode letters.
// NFKC turns those presentation characters back into ordinary searchable text.
const clean=value=>String(value||'').normalize('NFKC').replace(/\s+/g,' ').trim();
const normal=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,'');
const joinedCredits=values=>[...new Set(values.map(clean).filter(Boolean))].join(' & ')||undefined;
const claimIds=claims=>(claims||[]).filter(claim=>claim.rank!=='deprecated').map(claim=>claim.mainsnak?.datavalue?.value?.id).filter(Boolean);
const strip=value=>clean(String(value||'').replace(/<[^>]+>/g,' '));
const names=value=>clean(value).replace(/\b(?:and|with)\b/gi,',').split(',').map(clean).filter(x=>/^[A-Z][A-Za-z .'-]{1,80}$/.test(x)).slice(0,3);
const releaseYears='(?:19\\d{2}|20\\d{2})(?:\\s*[–—-]\\s*(?:19\\d{2}|20\\d{2}))?';
const trailingReleaseYears=new RegExp(`\\s*\\(${releaseYears}\\)\\s*$`);
const structuredTitleMatch=(caption,title)=>String(caption||'').normalize('NFKC').split(/\r?\n/).some(line=>{
 const candidate=clean(line).replace(/^[🎬🎥📺\uFE0F\s:]+/gu,'').replace(trailingReleaseYears,'');
 return normal(candidate)===normal(title);
});
export function fallbackCredits(extract){
 const text=String(extract||'');
 const creditEnd='(?=\\s+(?:for|from|that|who|and)\\b|[,.]|$)';
 const director=clean(text.match(new RegExp(`(?:written and )?directed(?:\\s+and\\s+(?:co-)?produced)? by ([A-Z][A-Za-z .'-]{2,80}?)${creditEnd}`,'i'))?.[1]||text.match(new RegExp(`(?:created|developed|adapted(?:\\s+for\\s+[^,.]{1,40})?)\\s+by\\s+([A-Z][A-Za-z .'-]{2,80}?)${creditEnd}`,'i'))?.[1]);
 const castText=String(extract||'').match(/(?:stars?|features? an ensemble cast (?:including|that includes)|starring)\s+([^!\n]{3,500}?)(?:\.(?=\s+[A-Z]|$)|!|$)/i)?.[1];
 return {director,cast:names(castText||'')};
}

export function sourceHints(caption){
 const raw=String(caption||'').normalize('NFKC');
 const text=raw.replace(/^[\p{Extended_Pictographic}\uFE0F\t :]+/gmu,'');
 const yearMatch=text.match(/(?:^|\n)\s*(?:🎬\s*)?([^\n()]{2,90}?)\s*(?:\((19\d{2}|20\d{2})(?:\s*[–—-]\s*(?:19\d{2}|20\d{2}))?\)|[,–—-]\s*(19\d{2}|20\d{2}))/i);
 const standaloneYear=text.match(/(?:^|\n)\s*(19\d{2}|20\d{2})(?:\s*[‧·|–—-]|\s*$)/m);
 const titledLine=raw.match(/(?:^|\n)[ \t]*[🎬🎥📺]+[\uFE0F :\t]*([^\n]{2,100})/u);
 const narrative=text.match(/^([^\n]{2,110}?)\s+(?:follows\b|is (?:a|an)\b)/);
 const contextTitle=text.match(/(?:ending|scene|clip|cut|from)\s+(?:of|in|from)\s+([A-Z][A-Za-z0-9'’:& -]{2,80}?)(?:\s*\(\d{4}\)|[.!?\n]|$)/i);
 // Film and television accounts often put the title in running prose rather
 // than a heading (for example, “Silo opening title sequence” or “Silo Season
 // 3 spoilers”). Capture that explicit title token without guessing from a
 // generic sentence.
 const proseTitle=text.match(/\b([A-Z][A-Za-z0-9'’:-]{1,50})\s+(?:Season\s+\d+|opening\s+(?:title|credits)|spoilers?|finale)\b/);
 const screeningTitle=text.match(/\b(?:screening|showing|presentation)\s+of\s+([A-Z][A-Za-z0-9'’:& -]{2,80}?)(?:\s*[🍿🎬🎥]|[.!?\n]|$)/i);
 const sceneInMatch=text.match(/\b(?:scene|sequence|dance|fight|performance|moment)\s+(?:from|in)\s+([A-Z][A-Za-z0-9'’:& -]{2,80}?)\s+(?:was|is|where|when|features?|shows?|directed|starring)\b/i);
 // “dance in the restaurant at Lisbon in Poor Things was…” should resolve
 // to the innermost named work, not the location phrase before it.
 const sceneInTitle=sceneInMatch?.[1]?.split(/\s+in\s+/i).at(-1);
 // Caption writers often introduce a title in prose immediately before its
 // release year.  The generic heading matcher above deliberately avoids
 // treating an entire sentence as a title, so handle the two explicit forms
 // here.  These patterns are anchored by both a film word and a year; they
 // do not infer a title from the video itself.
 const workAfterPreposition=text.match(/\b(?:of|in|from)\s+([A-Z][A-Za-z0-9'’:& -]{1,80}?)\s*\((?:19\d{2}|20\d{2})\)/);
 const workAfterDescriptor=text.match(/\b(?:classic|film|movie|feature)\s+([A-Z][A-Za-z0-9'’:& -]{1,80}?)\s*,\s*(?:19\d{2}|20\d{2})\b/i);
 // “in the 2009 romantic comedy-drama He's Just Not That into You” is a
 // common prose form: the release year and medium precede the literal title.
 // Keep this narrow and line-bounded so an actor biography cannot become a
 // title guess.
 const datedDescriptorTitle=text.match(/\b(?:the\s+)?(19\d{2}|20\d{2})\s+(?:romantic\s+)?(?:comedy(?:-drama)?|drama|thriller|horror|action|film|movie)\s+([A-Z][A-Za-z0-9'’:& -]{2,80}?)(?:\s*[.!?]|\s*$)/im);
 const availableMatch=text.match(/(?:^|\n|\.\s*)([^.\n]{2,90}?)\s+(?:is )?(?:available|streaming|watch(?:ing)?)(?:[^.\n]*)/i);
 // Some source pages put the title only in a single title hashtag. Treat it
 // as a lookup hint only when it is unambiguous; actor and topic tag clouds
 // are never used to guess a movie.
 const tags=[...raw.matchAll(/#([A-Za-z][A-Za-z0-9]{2,80})/g)].map(x=>x[1]);
 const hashtagTitle=tags.length===1?tags[0]:undefined;
 const title=clean(titledLine?.[1]||narrative?.[1]||proseTitle?.[1]||screeningTitle?.[1]||sceneInTitle||contextTitle?.[1]||workAfterPreposition?.[1]||workAfterDescriptor?.[1]||datedDescriptorTitle?.[2]||yearMatch?.[1]||availableMatch?.[1]||hashtagTitle).replace(/^(?:film|movie)\s*[:\-]\s*/i,'').replace(/^In\s+/,'').replace(trailingReleaseYears,'').replace(/[,\s]+$/,'');
 const availability=clean(availableMatch?.[0]);
 const media_type_hint=/\b(?:season|episode|television|tv series|series finale|sitcom)\b|#(?:tv|tvcomedy|tvseries|sitcom)\b/i.test(text)?'tv':/\b(?:film|movie|feature)\b|#(?:movie|movies|horrorfilm)\b/i.test(text)?'movie':undefined;
 return {title_hint:title||undefined,year:yearMatch?Number(yearMatch[2]||yearMatch[3]):standaloneYear?Number(standaloneYear[1]):datedDescriptorTitle?Number(datedDescriptorTitle[1]):undefined,media_type_hint,availability:availability||undefined};
}

export function sourceDetailsComplete(details){return Boolean(details?.title&&Number.isInteger(details.year)&&['movie','tv'].includes(details?.type)&&details?.director&&Array.isArray(details.cast)&&details.cast.length&&details?.synopsis&&details.metadata_source&&details?.identity_verified===true);}
// A parser hint is only a search query. It is never a publishable identity:
// source captions can mention another work, and titles such as Maverick have
// multiple catalog matches. Publication requires an exact source-to-catalog
// identity record produced below.
// Release identity must come from the article/catalog, never from the
// source caption recycled back as catalog evidence.
function declaredIntroYear(text){
 const lead=String(text||'').slice(0,440);
 const explicit=lead.match(/\b(?:is|was)\s+(?:an?\s+)?(19\d{2}|20\d{2})\b[^.!?]{0,92}\b(?:film|movie|series|sitcom)\b/i);
 if(explicit)return Number(explicit[1]);
 const first=lead.split(/(?<=[.!?])\s+/)[0]||'';
 const initialAiring=first.match(/\b(?:originally ran|first aired|premiered|debuted|released|aired from)\b[^.!?]{0,120}?\b(19\d{2}|20\d{2})\b/i);
 return initialAiring?Number(initialAiring[1]):undefined;
}
export function verifiedSourceTitle(details){
 if(!sourceDetailsComplete(details))return undefined;
 const identity=details.identity||{};
 const introYear=identity.method==='wikipedia_exact_title'?declaredIntroYear(details.synopsis):undefined;
 if(introYear&&introYear!==details.year)return undefined;
 if(identity.version!=='source-catalog-identity-v2'||normal(identity.source_title)!==normal(details.title)||normal(identity.catalog_title)!==normal(details.title)||identity.catalog_year!==details.year||identity.catalog_type!==details.type)return undefined;
 if(identity.source_year!=null&&identity.source_year!==details.year)return undefined;
 // Publishing needs three separate checks: a literal title in the source
 // caption, an exact catalog identity, and explicit disambiguation by year or
 // media type. This blocks comparisons such as a Sopranos caption mentioning
 // The Godfather and blocks same-named remakes from inheriting the wrong year.
 const evidence=new Set(identity.evidence||[]);
 if(!evidence.has('caption_literal_title')||!evidence.has('catalog_exact_title')||
   !(evidence.has('source_year_match')||evidence.has('source_type_match')||evidence.has('structured_title_match')))return undefined;
 const title=clean(details?.title);
 return title||undefined;
}
export function verifiedSourceIdentity(details,caption){
 const title=verifiedSourceTitle(details);
 // The catalog identity must be anchored in the source post itself. This
 // blocks stale or injected metadata from relabeling a clip after it was
 // captured (for example, a Sopranos scene becoming The Godfather).
 return title&&normal(caption).includes(normal(details.identity.source_title))?title:undefined;
}

async function wikiMetadata(base){
 const headers={'User-Agent':'VeryGoodFilmsPublisher/1.0 (metadata@verygoodfilms.local)'};
 const workKind=base.media_type_hint==='tv'?'television series':'film';
 const search=new URL('https://en.wikipedia.org/w/api.php');search.search='action=query&format=json&origin=*&list=search&srlimit=5&srsearch='+encodeURIComponent(`intitle:${base.title_hint} ${base.year||''} ${workKind}`);
 const hits=(await (await fetch(search,{headers,signal:AbortSignal.timeout(5000)})).json()).query?.search||[];
 const matching=hits.filter(x=>normal(x.title).includes(normal(base.title_hint))||normal(base.title_hint).includes(normal(x.title)));
 // Prefer an explicitly typed work, then the exact bare-title article. Search
 // often ranks a same-named soundtrack above the film (for example Uncut
 // Gems); accepting the first result makes a valid queued clip unrecoverable.
 const typed=matching.find(x=>base.media_type_hint==='tv'?/\([^)]*\b(?:tv|television) series\)/i.test(x.title):/\((?:\d{4}\s+)?film\)/i.test(x.title));
 const bare=matching.find(x=>normal(x.title)===normal(base.title_hint));
 const exactYear=base.source_year&&matching.find(x=>new RegExp(`\\(${base.source_year}(?:\\s|\\))`).test(x.title)&&! /\((?:[^)]*\b)(?:soundtrack|album|novel|play|song|video game)\)/i.test(x.title));
 const hit=exactYear||typed||bare||matching.find(x=>! /\((?:soundtrack|album|novel|play|song|video game)\)/i.test(x.title));if(!hit)return base;
 const page=new URL('https://en.wikipedia.org/w/api.php');page.search='action=query&format=json&origin=*&prop=extracts|pageprops&exintro=1&explaintext=1&pageids='+hit.pageid;
 const entry=Object.values((await (await fetch(page,{headers,signal:AbortSignal.timeout(5000)})).json()).query?.pages||{})[0];if(!entry?.title)return base;
 const qid=entry.pageprops?.wikibase_item;
 let director,cast=[],year;
 if(qid){
  const entity=await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`,{headers,signal:AbortSignal.timeout(5000)});if(entity.ok){
   const claims=(await entity.json()).entities?.[qid]?.claims||{};
   // Television works commonly store their creator under P170 and have no
   // film-director (P57). Use the catalogued creator as the caption credit.
   const directorClaims=claimIds(claims.P57);
   const directorIds=directorClaims.length?directorClaims:claimIds(claims.P170);
   const castIds=[...(claims.P161||[]),...(claims.P725||[])].map(x=>x.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0,3);
   const ids=[...new Set([...directorIds,...castIds])];
   const labels=ids.length?await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*&ids=${ids.join('|')}&props=labels&languages=en`,{headers,signal:AbortSignal.timeout(5000)}):null;
   const entities=labels?.ok?(await labels.json()).entities||{}:{};
   director=joinedCredits(directorIds.map(id=>entities[id]?.labels?.en?.value));cast=castIds.map(id=>entities[id]?.labels?.en?.value).filter(Boolean);
   const date=claims.P577?.[0]?.mainsnak?.datavalue?.value?.time;if(date){const match=date.match(/[+-](\d{4})/);if(match)year=Number(match[1]);}
  }
 }
 const extract=strip(entry.extract);
 const introYear=declaredIntroYear(extract);
 if(introYear&&((year&&introYear!==year)||(base.source_year&&introYear!==base.source_year)))return {...base,identity_error:'Catalog introduction describes a different release year'};
 year??=introYear;
 if(!year){
  const premiere=extract.match(/\b(?:premiered|debuted|released|aired\s+from)\b[^.]{0,120}?\b(19\d{2}|20\d{2})\b/i);
  if(premiere)year=Number(premiere[1]);
 }
 // Wikidata can omit English labels even when the film page has clearly
 // attributed credits. Use only the page's introductory attribution as a
 // fallback, never a guessed name.
 const fallback=fallbackCredits(extract);
 director??=fallback.director;
 if(!cast.length)cast=fallback.cast;
 const title=entry.title.replace(/\s*\([^)]*\)$/,'');
 const type=/\b(?:television (?:series|show|sitcom)|(?:drama|comedy|limited|streaming|mockumentary) series|sitcom)\b/i.test(extract)?'tv':/\bfilm\b/i.test(extract)?'movie':undefined;
 // Wikipedia is allowed only for an exact, unambiguous title match. A source
 // year, when supplied, must agree with Wikidata; otherwise a same-named work
 // cannot be distinguished safely.
 // Search results can include a soundtrack, horse, or album whose parent
 // title happens to equal the film title.  That must not make an otherwise
 // exact film caption unpublishable.  The selected article itself is the
 // identity evidence, so count only the matching result that won the
 // film/article selection above.
 const exact=normal(hit.title.replace(/\s*\([^)]*\)$/,''))===normal(base.source_title||base.title_hint)?[hit]:[];
 const yearMatches=Number.isInteger(year)&&(!base.source_year||year===base.source_year);
 if(!director||!type||normal(title)!==normal(base.source_title||base.title_hint)||exact.length!==1||!yearMatches)return base;
 const disambiguator=base.source_year?'source_year_match':base.media_type_hint===type?'source_type_match':base.structured_title_evidence?'structured_title_match':null;
 if(!disambiguator)return {...base,identity_error:'Title needs an explicit year or media type to disambiguate it'};
 return {...base,title,year,type,director,cast:cast.length?cast:(base.cast||[]),synopsis:extract.slice(0,700),metadata_source:`https://en.wikipedia.org/wiki/${encodeURIComponent(entry.title.replace(/ /g,'_'))}`,identity_verified:true,identity:{version:'source-catalog-identity-v2',method:'wikipedia_exact_title',source_title:base.source_title,source_year:base.source_year||null,catalog_title:title,catalog_year:year,catalog_type:type,exact_matches:exact.length,evidence:['caption_literal_title','catalog_exact_title',disambiguator]}};
}

export const sourceMetadataVersion='source-caption-film-info-v9';
const metadataReviewHoldReasons=new Set([
 'Exact title, year, and media type must be verified before publishing',
 'Source identity must pass current three-way verification',
]);
export const releasableMetadataHold=(reason)=>typeof reason==='string'&&(reason.startsWith('Verified')||metadataReviewHoldReasons.has(reason));

// Never spend the limited catalog lookup budget on already-settled items or
// on candidates still cooling down. Rotate the review queue before taking
// the batch so six old failures cannot permanently block all other clips.
export function selectSourceMetadataBatch(items,{now=Date.now(),limit=6,alreadyPosted=()=>false}={}){
 const rank={partial:0,ready:1,discovered:2,needs_review:3};
 const time=value=>Date.parse(value)||0;
 return items.filter(item=>{
  if(!Object.hasOwn(rank,item.status)||item.instagram_media_id||item.threads_media_id)return false;
  if(item.status==='needs_review'&&!releasableMetadataHold(item.review_reason))return false;
  const verified=verifiedSourceIdentity(item.source_details,item.source_caption);
  if(verified)return !alreadyPosted(item);
  if(item.source_details?.version===sourceMetadataVersion&&time(item.metadata_retry_at)>now)return false;
  const trusted=normal(item.source_details?.title_hint_verified);
  return Boolean(sourceHints(item.source_caption).title_hint||(trusted&&normal(item.source_caption).includes(trusted)));
 }).sort((a,b)=>{
  const status=rank[a.status]-rank[b.status];
  if(status)return status;
  if(a.status!=='needs_review')return time(a.discovered_at)-time(b.discovered_at);
  const verified=(x)=>Number(Boolean(verifiedSourceIdentity(x.source_details,x.source_caption)));
  const fast=verified(b)-verified(a);
  if(fast)return fast;
  const retry=(x)=>x.source_details?.version===sourceMetadataVersion?time(x.metadata_retry_at):0;
  return retry(a)-retry(b)||time(b.updated_at||b.discovered_at)-time(a.updated_at||a.discovered_at);
 }).slice(0,limit);
}

export async function enrichSourceMetadata(caption,current={}){
 const hints=sourceHints(caption);
 // Always derive identity evidence from the current source caption. Never let
 // an older local-model guess override it after a retry or queue restart.
 // `title_hint_verified` is produced only when the local extractor found a
 // literal title inside this same caption.  Keep that narrower evidence over
 // a broad heading regex: otherwise a retry can replace “About Last Night”
 // with “Demi Moore & Rob Lowe in 80s Romcom Classic About Last Night” and
 // permanently prevent an exact catalog match.
 const trustedTitle=clean(current.title_hint_verified).replace(trailingReleaseYears,'');
 const titleHint=trustedTitle&&normal(caption).includes(normal(trustedTitle))?trustedTitle:hints.title_hint;
 const base={...current,...hints,source_title:titleHint,source_year:hints.year,title_hint:titleHint,structured_title_evidence:structuredTitleMatch(caption,titleHint),version:sourceMetadataVersion,identity_verified:false};
 // A verified source caption can supply credits missing from the metadata API.
 const castMatch=String(caption||'').match(/\bstarring\s*:\s*([^\n]+)/i)||String(caption||'').match(/\bstarring\s+([^!\n]+?)(?:\.\s*(?:$|\n)|$)/i);
 if(!base.cast?.length&&castMatch){base.cast=castMatch[1].split(/,\s*|\s+and\s+/).map(clean).filter(Boolean);}
 if(!base.title_hint)return base;
 if(!process.env.TMDB_READ_TOKEN){try{return await wikiMetadata(base);}catch(error){return {...base,wiki_error:error.message};}}
 try{
  const headers={Authorization:`Bearer ${process.env.TMDB_READ_TOKEN}`};
  const query=new URL('https://api.themoviedb.org/3/search/multi');query.searchParams.set('query',base.title_hint);query.searchParams.set('include_adult','false');
  const search=await fetch(query,{headers,signal:AbortSignal.timeout(15000)});
  // A dead, expired, or throttled TMDB token must not silently disable all
  // verification: fall through to the Wikipedia exact-title path (which keeps
  // its own exact-match gate) instead of returning an unverified record.
  if(!search.ok){base.tmdb_error=`TMDB search HTTP ${search.status}`;try{return await wikiMetadata(base);}catch{return base;}}
  const exact=(await search.json()).results?.filter(x=>['movie','tv'].includes(x.media_type)&&normal(x.title||x.name)===normal(base.title_hint))||[];
  const candidates=(base.source_year?exact.filter(x=>Number((x.release_date||x.first_air_date||'').slice(0,4))===base.source_year):exact).filter(x=>!base.media_type_hint||x.media_type===base.media_type_hint);
  // No year means the exact title must resolve to exactly one movie/series.
  // With a year, that title/year pair must resolve to exactly one result.
  if(candidates.length!==1)return {...base,identity_error:'Ambiguous or missing exact catalog title'};
  const hit=candidates[0];
  const type=hit.media_type,id=hit.id;
  const detail=await fetch(`https://api.themoviedb.org/3/${type}/${id}?append_to_response=credits,watch/providers`,{headers,signal:AbortSignal.timeout(15000)});
  if(!detail.ok){base.tmdb_error=`TMDB detail HTTP ${detail.status}`;try{return await wikiMetadata(base);}catch{return base;}}
  const data=await detail.json(),credits=data.credits||{};
  const providers=data['watch/providers']?.results?.US||{};
  const places=[...(providers.flatrate||[]),...(providers.free||[]),...(providers.ads||[])].map(x=>x.provider_name).filter(Boolean);
  const title=data.title||data.name,year=Number((data.release_date||data.first_air_date||'').slice(0,4));
  if(normal(title)!==normal(base.source_title)||!Number.isInteger(year)||(base.source_year&&year!==base.source_year))return {...base,identity_error:'Catalog identity does not match source caption'};
  const director=joinedCredits((credits.crew||[]).filter(x=>x.job==='Director').map(x=>x.name)) || (type==='tv'?joinedCredits((data.created_by||[]).map(x=>x.name)):undefined);
  const disambiguator=base.source_year?'source_year_match':base.media_type_hint===type?'source_type_match':structuredTitleMatch(caption,base.source_title)?'structured_title_match':null;
  if(!disambiguator)return {...base,identity_error:'Title needs an explicit year or media type to disambiguate it'};
  return {...base,title,year,type,director,cast:(credits.cast||[]).slice(0,3).map(x=>x.name),synopsis:clean(data.overview),availability:places.length?places.join(', '):base.availability,metadata_source:`https://www.themoviedb.org/${type}/${id}`,identity_verified:true,identity:{version:'source-catalog-identity-v2',method:'tmdb_exact_title',source_title:base.source_title,source_year:base.source_year||null,catalog_title:title,catalog_year:year,catalog_type:type,exact_matches:candidates.length,evidence:['caption_literal_title','catalog_exact_title',disambiguator]}};
 }catch{try{return await wikiMetadata(base);}catch{return base;}}
}
