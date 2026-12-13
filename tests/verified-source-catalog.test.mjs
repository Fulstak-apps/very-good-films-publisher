import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseVerifiedSource} from '../src/verified-source-catalog.mjs';
const entry={key:'reviewed',asset_sha256:'b'.repeat(64),source_post_url:'https://www.instagram.com/fuckinggoodmovies/reel/test/',title:'Ed Wood',year:1994,type:'movie',director:'Tim Burton',cast:['Johnny Depp'],synopsis:'A filmmaker tries to make movies.',metadata_source:'https://d23.com/a-to-z/ed-wood-film/'};
const fixture=()=>({key:entry.key,kind:'source_repost',status:'needs_review',review_reason:'Exact title, year, and media type must be verified before publishing',source_post_url:entry.source_post_url,source_caption:'Ed Wood (1994)',asset_sha256:entry.asset_sha256,video_url:'https://example.org/video.mp4',film:{id:'movie'},scene:{id:'scene',start:0,end:35},qa:{source_verified:true,frame_preserved:true,media_verified:true,branding:'very-good-films-only-v1'}});
test('releases only the exact already-prepared clip with independently verified metadata',()=>{
 const item=fixture();
 assert.equal(releaseVerifiedSource({...item,asset_sha256:'a'.repeat(64)},entry),false);
 assert.equal(releaseVerifiedSource({...item,source_caption:'Ed Wood (1959)'},entry),false);
 assert.equal(releaseVerifiedSource({...item,review_reason:'rights review'},entry),false);
 assert.equal(releaseVerifiedSource({...item,instagram_media_id:'Ig'},entry),false);
 assert.equal(releaseVerifiedSource(item,entry),true);
 assert.equal(item.status,'ready');
 assert.equal(item.source_details.year,1994);
});
