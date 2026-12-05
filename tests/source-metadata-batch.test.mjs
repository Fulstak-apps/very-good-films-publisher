import test from 'node:test';
import assert from 'node:assert/strict';
import {selectSourceMetadataBatch,sourceMetadataVersion} from '../src/source-metadata.mjs';

const now=Date.parse('2026-12-05T04:00:00Z');
const at=minutes=>new Date(now+minutes*60000).toISOString();
const review=(id,more={})=>({id,status:'needs_review',source_caption:'🎬 Example Title (2025)',discovered_at:at(-20),review_reason:'Exact title, year, and media type must be verified before publishing',...more});
const current={version:sourceMetadataVersion};
test('a blocked or cooling-down backlog cannot monopolize the six-item catalog budget',()=>{
 const items=Array.from({length:6},(_,i)=>review(i,{source_details:current,metadata_retry_at:at(60)}));
 items.push(review('unknown',{source_caption:''}),review('policy',{review_reason:'Instagram publication outcome is uncertain; request was not repeated'}),review('duplicate',{status:'duplicate'}),review('new'));
 assert.deepEqual(selectSourceMetadataBatch(items,{now}).map(x=>x.id),['new']);
});
test('review rotates to untried candidates and still favors an active delivery',()=>{
 const items=[review('last-attempt',{source_details:current,metadata_retry_at:at(-1),updated_at:at(-1)}),review('untried',{updated_at:at(-100)}),review('active',{status:'ready'})];
 assert.deepEqual(selectSourceMetadataBatch(items,{now}).map(x=>x.id),['active','untried','last-attempt']);
});
test('a new parser can retry old metadata once without ignoring uncertainty holds',()=>{
 const items=[review('old',{source_details:{version:'source-caption-film-info-v1'},metadata_retry_at:at(60)}),review('approved-source-failed',{review_reason:'Original approved-source video and VGF-only branding required'})];
 assert.deepEqual(selectSourceMetadataBatch(items,{now}).map(x=>x.id),['old']);
});
