// A scene review is local, human-verified, and bound to the published asset.
// Never accept hook prose, cover choices, or category labels from an RSS feed
// or a source Instagram caption.
const lanes=['awkward','nostalgia','emotion'];
const clean=(v)=>typeof v==='string'&&v.trim().length===v.length&&[...v].length<=125&&v.length>=12&&!/[\r\n@#<>]|https?:\/\/|\bwww\./i.test(v)?v:'';
export function sceneFirstReview(item,settings={}){
 const hash=item.asset_sha256;
 if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||!Object.hasOwn(settings.reviews??{},hash))return null;
 const r=settings.reviews[hash];
 const hook=clean(r?.hook);
 if(r?.verified!==true||!hook||!lanes.includes(r.lane))return null;
 const seconds=Number(item.scene?.end)-Number(item.scene?.start);
 const offset=r.cover_offset_ms;
 return {hook,lane:r.lane,offset:Number.isInteger(offset)&&offset>=0&&offset<seconds*1000?offset:null};
}
export function sceneFirstMetadata(item,settings){
 if(!settings?.enabled)return null;
 const r=sceneFirstReview(item,settings);
 return {hook:r?.hook??null,lane:r?.lane??null,cover_offset_ms:r?.offset??null};
}
function runtimeBand(item){
 const seconds=Number(item.scene?.end)-Number(item.scene?.start);
 if(seconds>=25&&seconds<=40)return 'short';
 return seconds>40&&seconds<=90?'long':null;
}
export function sceneFirstCompare(items,settings){
 if(!settings?.enabled)return null;
 const target=Array.isArray(settings.target)?settings.target.filter(l=>lanes.includes(l)):[];
 const started=Date.parse(settings.started_at||'');
 if(!target.length||!Number.isFinite(started))return null;
 const done=items.filter(x=>x.instagram_media_id&&Date.parse(x.instagram_published_at)>=started);
 // Only first 14 confirmed feed posts belong to this test. An unreviewed or
 // off-lane clip still consumes a real post; record it, don't mis-label it.
 if(done.length>=target.length)return null;
 const wanted=Object.fromEntries(lanes.map(l=>[l,target.filter(x=>x===l).length]));
 const actual=Object.fromEntries(lanes.map(l=>[l,done.filter(x=>x.scene_first_trial?.lane===l).length]));
 const bands=(b)=>done.filter(x=>runtimeBand(x)===b).length;
 const preferredBand=bands('short')<=bands('long')?'short':'long';
 const rank=(x)=>{
  const r=sceneFirstReview(x,settings);
  const lanePriority=r&&actual[r.lane]<wanted[r.lane]?3:0;
  return [r?1:0,lanePriority+(r?.lane===target[done.length]?1:0),runtimeBand(x)===preferredBand?1:0];
 };
 return (a,b)=>{
  const aa=rank(a),bb=rank(b);
  for(let i=0;i<aa.length;i++)if(aa[i]!==bb[i])return bb[i]-aa[i];
  return 0;
 };
}
