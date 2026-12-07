import test from 'node:test';import assert from 'node:assert/strict';
import {caption,validate,sceneKey,duplicate,eligible,styles} from '../src/editorial.mjs';
const evidence=text=>({text,source_url:'https://example.org/film'});
export function fixture(){return {film:{id:'imdb:tt1234567',title:'Example Movie',year:1990,type:'movie',director:['A Director'],cast:['An Actor'],genres:['Drama'],synopsis:evidence('A story about an unexpected friendship.'),metadata_sources:['https://example.org/film']},scene:{id:'meeting',start:10,end:40,context:evidence('Two friends meet.'),trivia:evidence('This scene uses one take.'),performance:evidence('A quiet performance.'),direction:evidence('Watch the wide framing.'),why_watch:evidence('A lovely small story.'),quote:evidence('Hello there.')},source_url:'https://example.org/movie.mp4',rights:{status:'licensed',evidence_url:'https://example.org/license'},qa:{identity_verified:true,scene_verified:true}};}
test('all legacy caption modes now restore the old long-form format',()=>{const x=fixture();for(const style of styles){const c=caption(x,style,true);assert.equal(c.style,'film_info');assert.ok([...c.text].length<=500);assert.match(c.text,/^EXAMPLE MOVIE \(1990\) 🎬/);assert.match(c.text,/A story about an unexpected friendship\./);assert.match(c.text,/Directed by A Director/);assert.match(c.text,/Follow @verygood\.films$/);}});
test('long caption includes a second paragraph only when direction notes are sourced',()=>{const x=fixture();assert.match(caption(x).text,/friendship\.\n\nWatch the wide framing\./);delete x.scene.direction.source_url;assert.doesNotMatch(caption(x).text,/wide framing/);});
test('rejects wrong year, absent source and unverified identity',()=>{const x=fixture();assert.deepEqual(validate(x),[]);x.film.year=0;x.qa.identity_verified=false;delete x.rights;assert.equal(validate(x).length,3);assert.ok(validate(fixture(),true).length);});
test('IMDb rating cannot be substituted from another provider',()=>{const x=fixture();x.film.imdb_rating=8;assert.ok(validate(x).some(s=>s.includes('IMDb')));});
test('same movie is always a duplicate even when the scene does not overlap',()=>{const a={...fixture(),status:'published'};a.key=sceneKey(a);const b={...fixture(),status:'ready'};b.scene.id='second';b.scene.start=50;b.scene.end=80;b.key=sceneKey(b);assert.equal(duplicate(b,[a]),true);});
test('source reposts with different Instagram IDs still deduplicate by title and year',()=>{const details={title:'Avengers: Endgame',year:2019,type:'movie'};const a={...fixture(),key:'first',status:'published',film:{...fixture().film,id:'instagram:first'},source_details:details};const b={...fixture(),key:'second',status:'ready',film:{...fixture().film,id:'instagram:second'},source_details:details};assert.equal(duplicate(b,[a]),true);});
test('approved source clips require a complete exact identity before publishing',()=>{
 const x={kind:'source_repost',film:{id:'instagram:abc',title:'@film.fission clip'},scene:{id:'abc',start:0,end:30},source_post_url:'https://www.instagram.com/film.fission/reel/abc/',source_caption:'A tense scene that people keep quoting.',source_details:{version:'source-caption-film-info-v3'},caption_style:'guess_the_movie',video_url:'https://example.com/clip.mp4',asset_sha256:'a'.repeat(64),qa:{source_verified:true,media_verified:true,branding:'very-good-films-only-v1',frame_preserved:true}};
 assert.ok(validate(x,true).some(error=>error.includes('Exact title')));
 x.source_caption='Example Film (2020)';
 x.source_details={title:'Example Film',year:2020,type:'movie',director:'Example Director',cast:['Example Actor'],synopsis:'An example synopsis.',metadata_source:'https://www.themoviedb.org/movie/1',identity_verified:true,identity:{version:'source-catalog-identity-v2',evidence:['caption_literal_title','catalog_exact_title','source_year_match'],source_title:'Example Film',catalog_title:'Example Film',source_year:2020,catalog_year:2020,catalog_type:'movie'}};
 assert.deepEqual(validate(x,true),[]);
 assert.match(caption(x,'film_info').text,/EXAMPLE FILM/);
});
test('resumes partial platform work and enforces movie cooldown',()=>{const now=Date.now();const brand={daily_cap:20,minimum_gap_minutes:60,movie_cooldown_days:3};const a={...fixture(),status:'published',instagram_published_at:new Date(now-7200000).toISOString()},b={...fixture(),status:'ready'};assert.equal(eligible([a,b],brand,now),null);b.status='publishing';assert.equal(eligible([a,b],brand,now),b);});

test('film heading and filmmaker credit precede clickable follow on every platform',()=>{
 const item=fixture();delete item.scene.direction;
 assert.equal(caption(item).text,['EXAMPLE MOVIE (1990) 🎬','About the film\nA story about an unexpected friendship.','Directed by A Director','Follow @verygood.films'].join('\n\n'));
 assert.ok(caption(item,'film_info',true).text.endsWith('Follow @verygood.films'));
 assert.ok(caption(item,'film_info',false,'facebook').text.endsWith('Follow @verygood.films: https://www.instagram.com/verygood.films/'));
 item.film.type='tv';
 assert.match(caption(item).text,/About the series[\s\S]*Series credit: A Director/);
});
