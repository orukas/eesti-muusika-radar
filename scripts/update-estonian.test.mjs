import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReleases} from './update-estonian.mjs';
test('extracts source media, decodes text and derives calendar quarter',()=>{
 const rows=parseReleases('<li>Artist &amp; Friend <a href="https://www.youtube.com/watch?v=abcdefghijk">&#8220;A &amp; B&#8221;</a> (15/04)</li>','https://muusikaplaneet.ee/muusika2026/');
 assert.equal(rows.length,1);assert.equal(rows[0].artist,'Artist & Friend');assert.equal(rows[0].title,'A & B');assert.equal(rows[0].quarter,2);assert.equal(rows[0].released,'2026-04-15');assert.equal(rows[0].playback.id,'abcdefghijk');
});
test('uses original Spotify link instead of secondary video release date',()=>{
 const rows=parseReleases('<li>Artist <a href="https://open.spotify.com/album/1234567890123456789012">Song</a> (30/06, <a href="https://www.youtube.com/watch?v=abcdefghijk">video</a> 01/07)</li>','source');
 assert.equal(rows.length,1);assert.equal(rows[0].quarter,2);assert.equal(rows[0].playback.provider,'spotify');assert.equal(rows[0].playback.type,'album');
});
test('ignores unrelated, unsafe and malformed links',()=>{
 const html='<li>Menu <a href="https://example.com/">News</a></li><li>A <a href="javascript:alert(1)">Bad</a> (01/01)</li><li>A <a href="https://www.youtube.com/watch?v=bad">Bad</a> (01/01)</li><li>A <a href="https://www.youtube.com.evil.example/watch?v=abcdefghijk">Bad</a> (01/01)</li>';
 assert.deepEqual(parseReleases(html,'source'),[]);
});

import {parseMonth,assessFreshness} from './update-estonian.mjs';
test('parses new calendar format and 2027 dates',()=>{
 const html='<div class="mp-vl-paev"><div class="mp-vl-kp"><b>09</b></div><li class="mp-vl-it"><b class="mp-vl-artist">A &amp; B</b><span class="mp-vl-pk">“Song”</span><button class="mp-vl-kuula" data-yt="abcdefghijk" data-sp=""></button></li>';
 const tracks=parseMonth(html,'https://muusikaplaneet.ee/muusika-2027/',2027,1);
 assert.equal(tracks[0].released,'2027-01-09');assert.equal(tracks[0].title,'Song');
 assert.equal(assessFreshness(tracks,[],'2027-01-10').newTracks,1);
 assert.equal(assessFreshness(tracks,tracks,'2027-02-01').stale,true);
});
test('does not count old-year releases as current freshness',()=>{
 assert.equal(assessFreshness([{released:'2026-12-31',playback:{id:'a',provider:'youtube'}}],[],'2027-01-01').stale,true);
});

import {fetchYear,mergeSnapshot} from './update-estonian.mjs';
const source='https://muusikaplaneet.ee/muusika-2026/';
const row=(day,id='abcdefghijk')=>'<div class="mp-vl-paev"><div class="mp-vl-kp"><b>'+day+'</b></div><li class="mp-vl-it"><b class="mp-vl-artist">Test Artist</b><span class="mp-vl-pk">Test Track</span><button class="mp-vl-kuula" data-yt="'+id+'" data-sp=""></button></li>';
const section=(month,body='',attrs='')=>'<section class="mp-vl-kuu" data-kuu="'+month+'"'+attrs+'>'+body+'</section>';
const modern=(year,body)=>'<div id="mp-vl" data-vla="{&quot;aasta&quot;:&quot;'+year+'&quot;}">'+body+'</div>';
const legacy=(year,body)=>'<div id="mp-vl" data-post="226820" data-atts="{&quot;aasta&quot;:&quot;'+year+'&quot;}">'+body+'</div>';
const zeroCount=month=>'<div data-kuu-tulp="'+month+'" data-laul="0" data-album="0"></div>';
const priorTrack=parseMonth(row(4,'abcdefghijX'),source,2026,12)[0];
const priorFeb=parseMonth(row(2,'abcdefghijY'),source,2026,2)[0];
const prev={year:2026,checkedAt:'2026-12-10T07:44:56Z',tracks:[priorTrack,priorFeb],sources:[source]};
test('modern source loads verified whole-year HTML and imports lazy month plus inline current month',async()=>{
 const initial=modern(2026,section(1,'',' data-vlosa hidden')+section(2,row(23)));
 const full=modern(2026,section(1,row(9,'abcdefghijQ'))+section(2,row(23)));
 const calls=[];
 const res=await fetchYear(2026,2,async url=>{calls.push(String(url));return new Response(String(url).includes('vl_koik=1')?full:initial);});
 assert.equal(calls.length,2);
 assert.deepEqual(res.coverage.map(m=>m.ok),[true,true]);
 assert.deepEqual(res.tracks.map(t=>t.released),['2026-01-09','2026-02-23']);
});
test('failed old February request cannot block later December or erase last-good February',async()=>{
 const initial=legacy(2026,section(1,row(1))+section(2,'',' data-laadi')+Array.from({length:9},(_,i)=>section(i+3,row(1))).join('')+section(12,row(23,'abcdefghijZ')));
 const result=await fetchYear(2026,12,async url=>String(url).includes('admin-ajax')?new Response('',{status:400}):new Response(initial));
 const after=mergeSnapshot(prev,result,'2026-12-29');
 assert.equal(result.coverage[1].ok,false);
 assert.match(result.coverage[1].error,/HTTP 400/);
 assert.equal(result.coverage[11].ok,true);
 assert.equal(after.fetchStatus,'partial');
 assert.equal(after.lastSuccessfulAt,prev.checkedAt);
 assert.equal(after.freshness.latestRelease,'2026-12-23');
 assert.equal(after.freshness.ageDays,6);
 assert.ok(after.tracks.some(t=>t.playback.id===priorFeb.playback.id));
});
test('failed modern full-page fallback still imports inline December',async()=>{
 const initial=modern(2026,Array.from({length:11},(_,i)=>section(i+1,'',' data-vlosa hidden')).join('')+section(12,row(23,'abcdefghijZ')));
 const result=await fetchYear(2026,12,async url=>String(url).includes('vl_koik')?new Response('',{status:503}):new Response(initial));
 const after=mergeSnapshot(prev,result,'2026-12-29');
 assert.equal(after.fetchStatus,'partial');
 assert.equal(after.freshness.latestRelease,'2026-12-23');
 assert.equal(result.coverage.filter(x=>x.ok).length,1);
});
test('all failed: retain every old track and recalculate age on the current check',async()=>{
 const result=await fetchYear(2026,12,async()=>new Response('error',{status:503}));
 const after=mergeSnapshot(prev,result,'2026-12-29');
 assert.equal(after.fetchStatus,'failed');
 assert.deepEqual(after.tracks,prev.tracks);
 assert.deepEqual(after.freshness,{latestRelease:'2026-12-04',newTracks:0,ageDays:25,stale:true});
 assert.equal(after.lastSuccessfulAt,prev.checkedAt);
});
test('unverified or redirected year page on rollover cannot relabel 2026 releases 2027',async()=>{
 const res=await fetchYear(2027,1,async()=>new Response(modern(2026,section(1,row(1)))));
 const after=mergeSnapshot(prev,res,'2027-01-01');
 assert.equal(after.fetchStatus,'failed');
 assert.deepEqual(after.tracks,prev.tracks);
 assert.equal(after.freshness.latestRelease,null);
 assert.equal(after.freshness.stale,true);
});
test('verified empty January retains history and does not invent a current release',async()=>{
 const res=await fetchYear(2027,1,async()=>new Response(modern(2027,zeroCount(1)+section(1))));
 const after=mergeSnapshot(prev,res,'2027-01-01');
 assert.equal(after.fetchStatus,'complete');
 assert.deepEqual(after.tracks,prev.tracks);
 assert.equal(after.freshness.newTracks,0);
 assert.equal(after.freshness.latestRelease,null);
});
test('verified populated 2027 joins the 2026 archive and deduplicates replayed releases',async()=>{
 const res=await fetchYear(2027,1,async()=>new Response(modern(2027,section(1,row(2)))));
 const after=mergeSnapshot(prev,res,'2027-01-03');
 const repeat=mergeSnapshot(after,res,'2027-01-03');
 assert.equal(after.fetchStatus,'complete');
 assert.equal(after.tracks.length,3);
 assert.equal(after.freshness.latestRelease,'2027-01-02');
 assert.equal(repeat.tracks.length,3);
 assert.equal(repeat.freshness.newTracks,0);
 assert.equal(repeat.freshness.ageDays,1);
});
test('wrong-year fallback rejected while verified inline month remains usable',async()=>{
 const res=await fetchYear(2027,2,async url=>new Response(String(url).includes('vl_koik')?modern(2026,section(1,row(1))):modern(2027,section(1,'',' data-vlosa')+section(2,row(2)))));
 assert.deepEqual(res.coverage.map(m=>m.ok),[false,true]);
 assert.deepEqual(res.tracks.map(t=>t.released),['2027-02-02']);
});
