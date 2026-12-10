(() => {
  'use strict';
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
  const format=date=>new Intl.DateTimeFormat('et-EE',{timeZone:'Europe/Tallinn'}).format(new Date(date));
  const safeLink=(text,url,cls)=>{const a=el('a',cls,text);const u=new URL(url);if(u.protocol!=='https:')throw Error('Invalid URL');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a;};
  async function fetchJSON(url){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);try{const r=await fetch(url,{cache:'no-cache',signal:controller.signal});if(!r.ok)throw Error(r.status);return await r.json();}finally{clearTimeout(timer);}}
  let active=null;
  function closePlayer(){if(!active)return;active.host.replaceChildren();active.host.hidden=true;active.button.setAttribute('aria-expanded','false');active.button.innerHTML='<span aria-hidden="true">▶</span><span class="play-label"> Kuula</span>';active=null;}
  function togglePlayer(button,host,media,title){
    if(active?.button===button){closePlayer();return;}
    closePlayer();host.hidden=false;button.setAttribute('aria-expanded','true');button.innerHTML='<span aria-hidden="true">×</span><span class="play-label"> Sulge</span>';
    const frame=document.createElement('iframe');frame.title=title+' — '+(media.provider==='youtube'?'YouTube':'Spotify')+' mängija';frame.allow='autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';
    if(media.provider==='spotify'&&/^[A-Za-z0-9]{22}$/.test(media.id)&&['track','album'].includes(media.type)){frame.src=`https://open.spotify.com/embed/${media.type}/${media.id}?theme=0`;frame.height='152';}
    else if(media.provider==='youtube'&&/^[\w-]{11}$/.test(media.id)){frame.src=`https://www.youtube-nocookie.com/embed/${media.id}?playsinline=1&rel=0`;frame.className='video-player';}
    else{host.append(el('p','','Selle loo mängija pole saadaval.'));return;}
    host.append(frame);const hint=el('p','','Vajuta mängijas ▶. Kui kuulamine on piiratud, ');hint.append(safeLink('ava lugu allikas ↗',media.url));host.append(hint);active={button,host};
  }
  function playButton(media,title,host){const b=el('button','play-button');b.type='button';b.innerHTML='<span aria-hidden="true">▶</span><span class="play-label"> Kuula</span>';b.setAttribute('aria-label','Kuula: '+title);b.setAttribute('aria-expanded','false');b.addEventListener('click',()=>togglePlayer(b,host,media,title));return b;}
  const normalizeSearch=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('et').trim();
  const matchesSearch=(track,query)=>normalizeSearch(query).split(/\s+/).every(word=>normalizeSearch(track.title+' '+track.artist).includes(word));
  const storageKey='krisor-radar-favorites-v1';
  const favoriteKey=t=>JSON.stringify([normalizeSearch(t.artist),normalizeSearch(t.title)]);
  let favorites=[],storageError=false;
  try{const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');if(Array.isArray(saved))favorites=saved.filter(t=>t&&typeof t.title==='string'&&typeof t.artist==='string');}catch{storageError=true;}
  const isFavorite=t=>favorites.some(f=>favoriteKey(f)===favoriteKey(t));
  function syncFavoriteButtons(){document.querySelectorAll('[data-favorite]').forEach(b=>{const on=favorites.some(f=>favoriteKey(f)===b.dataset.favorite);b.setAttribute('aria-pressed',String(on));b.textContent=on?'★':'☆';b.setAttribute('aria-label',(on?'Eemalda lemmik: ':'Lisa lemmik: ')+b.dataset.title);});}
  function favoriteButton(track,source){
    const b=el('button','favorite-button');b.type='button';b.dataset.favorite=favoriteKey(track);b.dataset.title=track.title;const on=isFavorite(track);b.textContent=on?'★':'☆';b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',(on?'Eemalda lemmik: ':'Lisa lemmik: ')+track.title);
    b.addEventListener('click',()=>{if(isFavorite(track))favorites=favorites.filter(f=>favoriteKey(f)!==favoriteKey(track));else favorites.push({title:track.title,artist:track.artist,released:track.released||null,source,url:track.url||track.playback?.url||track.spotify?.url||null,playback:track.playback|| (track.spotify?{provider:'spotify',type:'track',id:track.spotify.id,url:track.spotify.url}:null)});try{localStorage.setItem(storageKey,JSON.stringify(favorites));storageError=false;}catch{storageError=true;}renderFavorites();syncFavoriteButtons();});return b;
  }
  function renderFavorites(){
    const list=document.getElementById('favorite-list');if(active&&list.contains(active.host))closePlayer();list.replaceChildren();document.getElementById('favorite-count').textContent=String(favorites.length);document.getElementById('export-favorites').disabled=!favorites.length;document.getElementById('favorite-status').textContent=favorites.length+' salvestatud lugu'+(storageError?' · Brauseris salvestamine ei õnnestunud. Ekspordi nimekiri enne lahkumist.':'');
    if(!favorites.length)list.append(el('li','state','Lemmikuid veel pole. Lisa mõni lugu tärniga.'));
    for(const t of favorites){const row=el('li','release-row'),main=el('div','release-main'),info=el('div'),actions=el('div','track-actions'),host=el('div','track-player');host.hidden=true;info.append(el('strong','',t.title),el('p','',t.artist),el('p','',t.source||''));if(t.playback)actions.append(playButton(t.playback,t.title,host));else actions.append(safeLink('Otsi Spotifyst ↗','https://open.spotify.com/search/'+encodeURIComponent(t.artist+' '+t.title),'text-link'));if(typeof t.url==='string'&&t.url.startsWith('https://'))actions.append(safeLink('Allikas ↗',t.url,'text-link'));actions.append(favoriteButton(t,t.source));main.append(info,actions);row.append(main,host);list.append(row);}
  }
  const csvCell=value=>{let s=String(value??'');if(/^[\s]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  document.getElementById('export-favorites').addEventListener('click',()=>{const csv=[['Esitaja','Lugu','Ilmunud','Allikas','URL'],...favorites.map(t=>[t.artist,t.title,t.released,t.source,t.url])].map(r=>r.map(csvCell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=el('a');a.href=url;a.download='krisor-lemmikud.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  renderFavorites();
  window.Radar={favoriteButton,matchesSearch,el,format,safeLink,playButton,closePlayer,fetchJSON};
  document.getElementById('today').textContent=new Intl.DateTimeFormat('et-EE',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Tallinn'}).format(new Date());
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Tallinn',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  async function loadReleases(){
    const list=document.getElementById('estonian-list'),quarter=document.getElementById('quarter'),year=document.getElementById('release-year'),search=document.getElementById('release-search');
    try{const data=await fetchJSON('data/estonian-releases.json');const years=[...new Set([Number(today.slice(0,4)),...data.tracks.map(t=>Number(t.released.slice(0,4)))])].sort((a,b)=>b-a);year.replaceChildren(...years.map(y=>{const o=el('option','',String(y));o.value=String(y);return o;}));year.value=String(years[0]);quarter.value=String(Math.ceil(Number(today.slice(5,7))/3));let limit=12;
      function render(){closePlayer();const tracks=data.tracks.filter(t=>t.released.startsWith(year.value+'-')&&t.quarter===Number(quarter.value)&&t.released<=today&&matchesSearch(t,search.value));list.replaceChildren();const age=Date.now()-Date.parse(data.checkedAt);const latest=data.tracks.filter(t=>t.released.startsWith(year.value+'-')&&t.released<=today).map(t=>t.released).sort().at(-1);const stale=year.value===today.slice(0,4)&&(!latest||Date.parse(today)-Date.parse(latest)>14*86400000);document.getElementById('release-source-link').href='https://muusikaplaneet.ee/muusika-'+year.value+'/';document.getElementById('estonian-status').textContent=`${tracks.length} kuulatavat lugu · kontrollitud ${format(data.checkedAt)}`+(latest?' · uusim '+format(latest+'T12:00:00Z'):'')+(stale?' · värsked andmed puuduvad':age>8*86400000?' · uuendus ootel':'');for(const track of tracks.slice(0,limit)){const row=el('li','release-row'),main=el('div','release-main'),info=el('div');info.append(el('strong','',track.title),el('p','',track.artist),el('time','',format(track.released+'T12:00:00Z')));const host=el('div','track-player');host.hidden=true;const actions=el('div','track-actions');actions.append(playButton(track.playback,track.title,host),favoriteButton(track,'MuusikaPlaneet'));main.append(info,actions);row.append(main,host);list.append(row);}if(!tracks.length)list.append(el('li','state',search.value.trim()?'Otsingule ei leitud vastet selles kvartalis.':'Selles kvartalis pole veel kuulatavaid lugusid.'));document.getElementById('more-releases').hidden=tracks.length<=limit;}
      search.addEventListener('input',()=>{limit=12;render();});year.addEventListener('change',()=>{limit=12;render();});quarter.addEventListener('change',()=>{limit=12;render();document.querySelector('.release-scroll').scrollTop=0;});document.getElementById('more-releases').addEventListener('click',()=>{limit+=12;render();});render();
    }catch{list.replaceChildren(el('li','state','Lugude nimekirja laadimine ei õnnestunud. Ava MuusikaPlaneedi algallikas alloleva lingiga.'));quarter.disabled=true;year.disabled=true;search.disabled=true;document.getElementById('more-releases').hidden=true;}
  }
  loadReleases();
})();
