import test from 'node:test';
import assert from 'node:assert/strict';
import {refillHealth,shouldDispatch} from '../src/refill-health.mjs';
test('empty queue calls for refill, never a redundant publisher dispatch',()=>{
 assert.equal(shouldDispatch({active:false,ready:0,pending:false,due:true,withinCap:true}),false);
 assert.equal(shouldDispatch({active:false,ready:1,pending:false,due:true,withinCap:true}),true);
 assert.equal(shouldDispatch({active:true,ready:1,pending:false,due:true,withinCap:true}),false);
 assert.equal(shouldDispatch({active:false,ready:0,pending:true,due:false,withinCap:false}),true);
});
test('reserve counts unfinished platform deliveries independently and detects zero refill yield',()=>{
 const r=refillHealth([{status:'partial',instagram_media_id:'confirmed'},{status:'ready'}],{platforms:{instagram:true,threads:true},minimum_gap_minutes:30},{runs:[{queued:[]},{queued:[]},{queued:[]}]});
 assert.equal(r.reserve.instagram.hours,.5);assert.equal(r.reserve.threads.hours,1);assert.equal(r.refill.starved,true);
});

test('empty queue is marked for refill while delivery health stays a separate signal',()=>{
 const r=refillHealth([],{platforms:{instagram:true,threads:true},minimum_gap_minutes:30},{runs:[]});
 assert.equal(r.refillNeeded,true);
 assert.equal(r.readyReserveHours,0);
});

test('three inventory scans without captures are reported distinctly from failed captures',()=>{
 const hold={status:'candidates_on_hold',attempts:0,discovered:29,queued:[]};
 const retry={status:'no_eligible_clip',attempts:1,discovered:0,queued:[]};
 const brand={platforms:{instagram:true},minimum_gap_minutes:30};
 const scans=refillHealth([],brand,{runs:[hold,hold,hold]});
 assert.equal(scans.refill.exhausted,true);
 assert.equal(scans.refill.examined,87);
 assert.equal(scans.refill.attempted,0);
 assert.equal(refillHealth([],brand,{runs:[hold,hold,retry]}).refill.exhausted,false);
});
