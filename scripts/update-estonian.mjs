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
async function get(url){const r=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status+' '+url);return r;}
export async function fetchYear(year,monthLimit){
 const source='https://muusikaplaneet.ee/muusika-'+year+'/';
 const html=await (await get(source)).text();
 const rootTag=html.match(/<div id="mp-vl"[^>]*>/)?.[0]||'';
 const post=rootTag.match(/data-post="(\d+)"/)?.[1],atts=decode(rootTag.match(/data-atts="([^"]+)"/)?.[1]||'');
 if(!post||String(JSON.parse(atts).aasta)!==String(year))throw Error('Unverified year page: '+source);
 const tracks=[];
 for(let month=1;month<=monthLimit;month++){
  const section=html.match(new RegExp('<section class="mp-vl-kuu" data-kuu="'+month+'"([^>]*)>([\\s\\S]*?)</section>'));
  let body=section?.[2]||'';
  if(!section||section[1].includes('data-laadi')){
   const url=new URL('https://muusikaplaneet.ee/wp-admin/admin-ajax.php');
   url.search=new URLSearchParams({action:'mp_vl_kuu',post,kuu:String(month),atts});
   const j=await (await get(url)).json();
   if(!j.success||typeof j.data?.[month]!=='string')throw Error('Invalid month response: '+month);
   body=j.data[month];
  }
  const parsed=parseMonth(body,source,year,month);
  if(!parsed.length&&month<monthLimit)throw Error('No playable tracks in completed month '+month);
  tracks.push(...parsed);
 }
 if(!tracks.length)throw Error('No playable tracks in year '+year);
 return {source,tracks};
}
async function run(){
 const target=path.join(root,'data/estonian-releases.json');
 const previous=JSON.parse(await fs.readFile(target,'utf8'));
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Tallinn',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const year=Number(today.slice(0,4)),month=Number(today.slice(5,7));
 const {source,tracks}=await fetchYear(year,month);
 const unique=[...new Map([...previous.tracks,...tracks].map(t=>[key(t),t])).values()].sort((a,b)=>b.released.localeCompare(a.released));
 const freshness=assessFreshness(unique,previous.tracks,today);
 const checkedAt=new Date().toISOString();
 await fs.writeFile(target,JSON.stringify({year,checkedAt,sources:[source,...new Set(previous.sources||[])],tracks:unique,freshness},null,2)+'\n');
 console.log(JSON.stringify(freshness));
 try{const r=await fetch('https://muusikaplaneet.ee/feed/',{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(r.status);const xml=await r.text();const items=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0,6).map(m=>{const field=tag=>plain((m[1].match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`))||[])[1]?.replace(/<!\[CDATA\[|\]\]>/g,'')||'');return {title:field('title'),url:field('link'),date:field('pubDate')};}).filter(x=>x.title&&x.url.startsWith('https://muusikaplaneet.ee/'));if(!items.length)throw Error('No news');await fs.writeFile(path.join(root,'data/news.json'),JSON.stringify({checkedAt,items},null,2)+'\n');}catch(e){console.warn('News snapshot retained:',e.message);}
}
if(process.argv[1]===fileURLToPath(import.meta.url))await run();
