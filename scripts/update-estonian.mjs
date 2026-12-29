import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const decode=s=>s.replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n))).replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/&ndash;/g,'–').replace(/&mdash;/g,'—');
const plain=s=>decode(s.replace(/<[^>]*>/g,'')).replace(/\s+/g,' ').trim();
export function parseReleases(html,source,year=2026) {
 const tracks=[];
 for(const m of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
  const row=m[1], links=[...row.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const date=plain(row).match(/\((\d{1,2})\/(\d{1,2})(?:\b|\))/);
  if(!date)continue;
  let media;
  for(const link of links){try {const u=new URL(decode(link[1]));if(['www.youtube.com','youtube.com','youtu.be'].includes(u.hostname)){const id=u.hostname==='youtu.be'?u.pathname.slice(1):u.searchParams.get('v');if(/^[\w-]{11}$/.test(id||'')){media={provider:'youtube',id,url:u.href,link};break;}}if(u.hostname==='open.spotify.com'){const match=u.pathname.match(/^\/(track|album)\/([A-Za-z0-9]{22})$/);if(match){media={provider:'spotify',type:match[1],id:match[2],url:u.href,link};break;}}}catch{}}
  if(!media)continue;
  const title=plain(media.link[2]).replace(/^[“”„"'\s]+|[“”„"'\s]+$/g,'');
  const artist=plain(row.slice(0,media.link.index)).replace(/[–—-]\s*$/,'').trim();
  if(!title||!artist||title.toLowerCase()==='video')continue;
  const month=Number(date[2]),day=Number(date[1]);if(month<1||month>12||day<1||day>31)continue;
  const released=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  tracks.push({title,artist,released,quarter:Math.ceil(month/3),source,playback:{provider:media.provider,type:media.type||'video',id:media.id,url:media.url}});
 }
 return tracks;
}
const key=t=>[t.playback.provider,t.playback.id,t.released].join('|');
export function parseMonth(html,source,year,month){
 const tracks=[];
 for(const dayBlock of html.split(/<div class="mp-vl-paev">/).slice(1)){
  const day=Number(dayBlock.match(/<div class="mp-vl-kp">\s*<b>(\d+)<\/b>/)?.[1]);
  if(!day||day>31)continue;
  const released=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  const date=new Date(released+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==released)continue;
  for(const row of dayBlock.matchAll(/<li\b[^>]*class="mp-vl-it"[^>]*>([\s\S]*?)<\/li>/g)){
   const h=row[1],artist=plain(h.match(/<b class="mp-vl-artist">([\s\S]*?)<\/b>/)?.[1]||''),title=plain(h.match(/<span class="mp-vl-pk">([\s\S]*?)<\/span>/)?.[1]||'').replace(/^[“”„"']+|[“”„"']+$/g,'');
   const button=h.match(/<button\b[^>]*class="mp-vl-kuula"[^>]*>/)?.[0]||'';
   const yt=button.match(/data-yt="([^"]*)"/)?.[1],sp=button.match(/data-sp="(track|album)\/([A-Za-z0-9]{22})"/);
   const playback=/^[\w-]{11}$/.test(yt||'')?{provider:'youtube',type:'video',id:yt,url:'https://www.youtube.com/watch?v='+yt}:sp?{provider:'spotify',type:sp[1],id:sp[2],url:'https://open.spotify.com/'+sp[1]+'/'+sp[2]}:null;
   if(artist&&title&&playback)tracks.push({title,artist,released,quarter:Math.ceil(month/3),source,playback});
  }
 }
 return tracks;
}
export function assessFreshness(tracks,previous,today){
 const active=tracks.filter(t=>t.released.startsWith(today.slice(0,4))&&t.released<=today);
 const latest=active.map(t=>t.released).sort().at(-1)||null;
 const existing=new Set(previous.map(key));
 const added=active.filter(t=>!existing.has(key(t))).length;
 const ageDays=latest?Math.floor((Date.parse(today)-Date.parse(latest))/86400000):null;
 return {latestRelease:latest,newTracks:added,ageDays,stale:ageDays===null||ageDays>14};
}
// A year must be identified by the source's release-list metadata, not
// by the URL or page title (redirects and error pages can show either).
function yearPage(html,year){
 const rootTag=html.match(/<div\b[^>]*\bid="mp-vl"[^>]*>/)?.[0]||'';
 const modern=rootTag.match(/\bdata-vla="([^"]+)"/)?.[1];
 const atts=decode(modern||rootTag.match(/\bdata-atts="([^"]+)"/)?.[1]||'');
 const post=rootTag.match(/\bdata-post="(\d+)"/)?.[1];
 let settings;
 try{settings=JSON.parse(atts);}catch{}
 if(String(settings?.aasta)!==String(year)||(!modern&&!post))throw Error('Unverified year page: '+year);
 return {modern:!!modern,atts,post,html};
}
function monthSection(html,month){
 return html.match(new RegExp('<section class="mp-vl-kuu" data-kuu="'+month+'"([^>]*)>([\\s\\S]*?)</section>'));
}
function monthCount(html,month){
 const tag=html.match(new RegExp('<[^>]*\\bdata-kuu-tulp="'+month+'"[^>]*>'))?.[0]||'';
 const songs=tag.match(/data-laul="(\d+)"/)?.[1],albums=tag.match(/data-album="(\d+)"/)?.[1];
 return songs!==undefined&&albums!==undefined?Number(songs)+Number(albums):null;
}
async function get(url,fetcher){
 const r=await fetcher(url,{signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('HTTP '+r.status+' '+url);
 return r;
}
export async function fetchYear(year,monthLimit,fetcher=fetch){
 const source='https://muusikaplaneet.ee/muusika-'+year+'/';
 const months=Array.from({length:monthLimit},(_,i)=>i+1);
 const tracks=[],coverage=[];
 let page,full,fullError;
 try{page=yearPage(await (await get(source,fetcher)).text(),year);}
 catch(e){return {source,tracks,coverage:months.map(month=>({month,ok:false,error:e.message}))};}
 // New source version loads historical months lazily. Its own public
 // "all months" fallback returns ordinary verified HTML, no API key.
 if(page.modern&&months.some(m=>!monthSection(page.html,m)||/\bdata-vlosa\b/.test(monthSection(page.html,m)?.[1]||''))){
  try{const url=new URL(source);url.searchParams.set('vl_koik','1');full=yearPage(await (await get(url,fetcher)).text(),year);}
  catch(e){fullError=e.message;}
 }
 for(const month of months){
  try{
   let section=monthSection(page.html,month);
   if(page.modern&&(!section||/\bdata-vlosa\b/.test(section[1]))){
    section=full&&monthSection(full.html,month);
    if(!section||/\bdata-vlosa\b/.test(section[1]))throw Error(fullError||'Missing month '+month);
   }
   let body=section?.[2]||'';
   // Old source version uses a separate request per lazy month.
   if(!page.modern&&(!section||section[1].includes('data-laadi'))){
    const url=new URL('https://muusikaplaneet.ee/wp-admin/admin-ajax.php');
    url.search=new URLSearchParams({action:'mp_vl_kuu',post:page.post,kuu:String(month),atts:page.atts});
    const j=await (await get(url,fetcher)).json();
    if(!j.success||typeof j.data?.[month]!=='string')throw Error('Invalid month response: '+month);
    body=j.data[month];
   }
   const parsed=parseMonth(body,source,year,month);
   const count=monthCount(page.html,month);
   // Valid zero releases is distinct from broken markup or unplayable
   // rows. A current month may be empty (notably January rollover).
   if(!parsed.length&&count!==0&&(count!==null||month<monthLimit||/mp-vl-it/.test(body)||!section&&!body))throw Error('No playable tracks in month '+month);
   tracks.push(...parsed);
   coverage.push({month,ok:true,tracks:parsed.length});
  }catch(e){coverage.push({month,ok:false,error:e.message});}
 }
 return {source,tracks,coverage};
}
export function mergeSnapshot(previous,result,today,checkedAt=new Date().toISOString()){
 const year=Number(today.slice(0,4));
 // Preserve all last-good releases (including older years), never delete
 // a month based on an incomplete or empty response.
 const tracks=[...new Map([...previous.tracks,...result.tracks].map(t=>[key(t),t])).values()].sort((a,b)=>b.released.localeCompare(a.released));
 const coverage=result.coverage;
 const succeeded=coverage.filter(m=>m.ok).length;
 const fetchStatus=succeeded===coverage.length&&succeeded>0?'complete':succeeded>0?'partial':'failed';
 const lastSuccessfulAt=fetchStatus==='complete'?checkedAt:(previous.lastSuccessfulAt??(previous.fetchStatus?null:previous.checkedAt));
 return {...previous,year,checkedAt,lastSuccessfulAt,fetchStatus,coverage,sources:[...new Set([result.source,...(previous.sources||[])])],tracks,freshness:assessFreshness(tracks,previous.tracks,today)};
}
async function run(){
 const target=path.join(root,'data/estonian-releases.json');
 const previous=JSON.parse(await fs.readFile(target,'utf8'));
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Tallinn',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const year=Number(today.slice(0,4)),month=Number(today.slice(5,7));
 const result=await fetchYear(year,month);
 const snapshot=mergeSnapshot(previous,result,today);
 await fs.writeFile(target,JSON.stringify(snapshot,null,2)+'\n');
 console.log(JSON.stringify({fetchStatus:snapshot.fetchStatus,freshness:snapshot.freshness,coverage:snapshot.coverage}));
 try{const r=await fetch('https://muusikaplaneet.ee/feed/',{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(r.status);const xml=await r.text();const items=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0,6).map(m=>{const field=tag=>plain((m[1].match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`))||[])[1]?.replace(/<!\[CDATA\[|\]\]>/g,'')||'');return {title:field('title'),url:field('link'),date:field('pubDate')};}).filter(x=>x.title&&x.url.startsWith('https://muusikaplaneet.ee/'));if(!items.length)throw Error('No news');await fs.writeFile(path.join(root,'data/news.json'),JSON.stringify({checkedAt:snapshot.checkedAt,items},null,2)+'\n');}catch(e){console.warn('News snapshot retained:',e.message);}
}
if(process.argv[1]===fileURLToPath(import.meta.url))await run();
