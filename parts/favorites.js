// お気に入りページ（/favorites/）の動き。build.mjs がページに埋め込む
(function(){
var box=document.getElementById('fv'),items=[],data={},sort='new',timers={},open='',tab=location.hash==='#chart'?'chart':'list',period=30,meta={today:0,start:0},cur=null,basis='add';
function yen(n){return '¥'+Math.round(n).toLocaleString('ja-JP')}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function hash(k){var h=5381;for(var i=0;i<k.length;i++)h=((h*33)^k.charCodeAt(i))>>>0;return h%64}
function login(){box.innerHTML='<div class="fv-list"><div class="fv-empty">お気に入りは、ログインすると使えます。<br><a class="fv-btn" href="/login/?next=%2Ffavorites%2F">ログイン / 新規登録</a></div></div>'}
if(!/(^|; )ls_in=1/.test(document.cookie)){login();return}
function spark(sp,now){if(!sp&&typeof now==='number')sp=[now,now];if(!sp)return{svg:'',d:null};var v=sp.filter(function(x){return typeof x==='number'});if(v.length===1&&typeof now==='number')v=[v[0],now];if(v.length<2)return{svg:'',d:null};
 var mn=Math.min.apply(null,v),mx=Math.max.apply(null,v);if(mn===mx){mn-=1;mx+=1}var W=108,H=42,pts=[];if(sp.filter(function(x){return typeof x==='number'}).length<2)sp=v;
 sp.forEach(function(x,i){if(typeof x==='number')pts.push([(i/(sp.length-1))*(W-4)+2,(1-(x-mn)/(mx-mn))*(H-8)+4])});
 var first=v[0],last=v[v.length-1],d=last-first,col=d>0?'#2e9e75':d<0?'#d9534f':'#b4b9c6';
 return{svg:'<svg viewBox="0 0 '+W+' '+H+'"><polyline points="'+pts.map(function(p){return p[0].toFixed(1)+','+p[1].toFixed(1)}).join(' ')+'" fill="none" stroke="'+col+'" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/></svg>',d:d,first:first}}
var PERIODS=[[7,'7日'],[30,'30日'],[90,'90日'],[365,'1年'],[0,'全期間']];
function dn(s){var a=String(s).split('-');return Math.round(Date.UTC(+a[0],a[1]-1,+a[2])/864e5)}
function dstr(n,full){var d=new Date(n*864e5),md=(d.getUTCMonth()+1)+'/'+d.getUTCDate();return full?d.getUTCFullYear()+'/'+md+'('+'日月火水木金土'.charAt(d.getUTCDay())+')':md}
function num(n){return Math.round(n).toLocaleString('ja-JP')}
function sign(d){return d>0?'+ ':d<0?'- ':'± '}
function cls(d){return d>0?'up':d<0?'dn':'eq'}
function isUa(k){return k.indexOf('/ua/')>=0}
// その日ごとの合計額（今の所持数で計算。記録より前の日は、最初に記録された価格を使う）
// basis='add'：お気に入りに追加した日から数える（追加前は0円）／'all'：今の所持数をずっと持っていたものとして数える
function addDay(it){var t=Date.parse(it.t);return isNaN(t)?0:Math.min(meta.today,Math.floor((t+9*36e5)/864e5))}
function priceOn(c,d){if(d>=meta.today)return c[4];var h=c[8]||[],p=h.length?h[0][1]:c[4];for(var x=0;x<h.length&&h[x][0]<=d;x++)p=h[x][1];return p}
// その日の所持数。'add' のときは枚数の記録（it.h＝[[日の番号, 枚数]...]）をたどる。記録がなければ追加した日から今の枚数
function qlog(it){if(!it.H){it.H=(it.h||[]).map(function(x){return[typeof x[0]==='number'?x[0]:dn(x[0]),x[1]]}).filter(function(x){return x[0]>0});if(!it.H.length)it.H=[[addDay(it),it.q]]}return it.H}
function qtyOn(it,d){if(basis!=='add'||d>=meta.today)return it.q;var H=qlog(it),q=0;for(var x=0;x<H.length&&H[x][0]<=d;x++)q=H[x][1];return q}
function ever(it){if(it.q>0)return true;if(basis!=='add')return false;return qlog(it).some(function(x){return x[1]>0})}
function series(from,to,pred){var out=[],i;for(i=from;i<=to;i++)out.push(0);
 items.forEach(function(it){var c=data[it.k];if(!c||typeof c[4]!=='number'||!ever(it))return;if(pred&&!pred(it.k))return;
  var h=c[8]||[],x=0,p=h.length?h[0][1]:c[4],add=basis==='add',H=add?qlog(it):null,y=0,q=add?0:it.q;
  for(var d=from;d<=to;d++){while(x<h.length&&h[x][0]<=d){p=h[x][1];x++}if(add){while(y<H.length&&H[y][0]<=d){q=H[y][1];y++}if(d>=meta.today)q=it.q}out[d-from]+=(d>=meta.today?c[4]:p)*q}});
 return out}
// 期間の損益：カードごとに「期間の始め（それより後に追加したカードは追加した日）の価格」と今の価格を比べる。追加しただけでは増えない
// 枚数が途中で変わっても合うように、1日ごとに「前の日に持っていた枚数 ×（その日の価格 − 前の日の価格）」を足していく
function pnl(from,to,pred){var d=0;items.forEach(function(it){var c=data[it.k];if(!c||typeof c[4]!=='number'||!ever(it))return;if(pred&&!pred(it.k))return;
 var prev=priceOn(c,from);for(var x=from+1;x<=to;x++){var p=priceOn(c,x);if(p!==prev){d+=qtyOn(it,x-1)*(p-prev);prev=p}}});return{d:d}}
function nice(x){if(!(x>0))return 1;var p=Math.pow(10,Math.floor(Math.log(x)/Math.LN10)),f=x/p;return(f<=1?1:f<=2?2:f<=5?5:10)*p}
var CW=360,CH=210,CL=62,CR=10,CT=12,CB=24;
function chartSvg(s,from,col){var n=s.length,mn=Math.min.apply(null,s),mx=Math.max.apply(null,s);if(mn===mx){mn=mn*0.95;mx=mx*1.05||1}
 var st=nice((mx-mn)/3),lo=Math.floor(mn/st)*st,hi=Math.ceil(mx/st)*st;if(hi===lo)hi=lo+st;
 var X=function(i){return CL+(n>1?i/(n-1):0)*(CW-CL-CR)},Y=function(v){return CT+(1-(v-lo)/(hi-lo))*(CH-CT-CB)};
 var g='',v,k=0;for(v=lo;v<=hi+st/2&&k<8;v+=st,k++)g+='<line x1="'+CL+'" x2="'+(CW-CR)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" stroke="#ece9f4"/><text x="'+(CL-6)+'" y="'+(Y(v)+3.5).toFixed(1)+'" text-anchor="end" font-size="10" fill="#8a849e">'+num(v)+'</text>';
 var pts=s.map(function(y,i){return X(i).toFixed(1)+','+Y(y).toFixed(1)}).join(' ');
 var xs=n>=5?[0,Math.round((n-1)/2),n-1]:[0,n-1],xl=xs.map(function(i,j){return'<text x="'+X(i).toFixed(1)+'" y="'+(CH-6)+'" text-anchor="'+(j===0?'start':j===xs.length-1?'end':'middle')+'" font-size="10" fill="#8a849e">'+dstr(from+i)+'</text>'}).join('');
 cur={s:s,from:from,X:X,Y:Y,n:n};
 return'<svg id="fcS" viewBox="0 0 '+CW+' '+CH+'" role="img" aria-label="資産の推移グラフ"><defs><linearGradient id="fcG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+col+'" stop-opacity=".22"/><stop offset="1" stop-color="'+col+'" stop-opacity="0"/></linearGradient></defs>'+g+xl
 +'<polygon points="'+X(0).toFixed(1)+','+(CH-CB)+' '+pts+' '+X(n-1).toFixed(1)+','+(CH-CB)+'" fill="url(#fcG)"/>'
 +'<polyline points="'+pts+'" fill="none" stroke="'+col+'" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>'
 +'<circle cx="'+X(n-1).toFixed(1)+'" cy="'+Y(s[n-1]).toFixed(1)+'" r="3.6" fill="'+col+'"/>'
 +'<line id="fcX" x1="0" x2="0" y1="'+CT+'" y2="'+(CH-CB)+'" stroke="#6d4aa6" stroke-dasharray="3 3" style="display:none"/><circle id="fcD" r="4.5" fill="#fff" stroke="#6d4aa6" stroke-width="2.4" style="display:none"/></svg>'}
function tabsHtml(){return'<div class="fv-tabs" role="tablist"><button role="tab" data-tab="list" class="'+(tab==='list'?'on':'')+'">カード一覧</button><button role="tab" data-tab="chart" class="'+(tab==='chart'?'on':'')+'">資産推移</button></div>'}
function chartView(){
 var held=items.filter(function(it){var c=data[it.k];return c&&typeof c[4]==='number'&&ever(it)});
 if(!held.length){box.innerHTML=tabsHtml()+'<div class="fv-list"><div class="fv-empty">買取表に載っているカードをお気に入りにして所持数を入れると、資産の推移が見られます。</div></div>';return}
 var to=meta.today,st=Math.min(meta.start||to,to-1),from=period?Math.max(st,to-period):st,short=period&&to-period<st;
 var s=series(from,to),last=s[s.length-1],pl=pnl(from,to),diff=pl.d,pct=last-diff>0?(Math.abs(diff)/(last-diff)*100).toFixed(1):null;
 var col=diff>0?'#2e9e75':diff<0?'#d9534f':'#6d4aa6',lab=PERIODS.filter(function(p){return p[0]===period})[0][1];
 var range=dstr(from,true)+' 〜 '+dstr(to,true);
 var groups=[['ユニオンアリーナ',isUa],['ポケモンカード',function(k){return!isUa(k)}]].map(function(g){var n=0;held.forEach(function(it){if(g[1](it.k))n+=it.q});if(!n)return'';var gs=series(from,to,g[1]),d=pnl(from,to,g[1]).d;
  return'<div class="fc-g"><span>'+g[0]+'<small>'+n+'枚</small></span><span><b>'+num(gs[gs.length-1])+'円</b><i class="'+cls(d)+'">'+sign(d)+num(Math.abs(d))+'円</i></span></div>'}).join('');
 box.innerHTML=tabsHtml()+'<div class="fc"><div class="fc-h"><small>'+(period?lab+'間':lab)+'の損益</small><b class="'+cls(diff)+'">'+sign(diff)+num(Math.abs(diff))+'<span>円</span>'+(pct!=null?'<i>'+(diff<0?'-':diff>0?'+':'')+pct+'%</i>':'')+'</b>'
 +'<p id="fcT" data-r="'+esc(range)+'">'+range+'</p></div>'
 +'<div class="fc-w" id="fcW">'+chartSvg(s,from,col)+'</div>'
 +'<div class="fc-p">'+PERIODS.map(function(p){return'<button data-per="'+p[0]+'" class="'+(p[0]===period?'on':'')+'">'+p[1]+'</button>'}).join('')+'</div>'
 +'<div class="fc-b"><span>計算のしかた</span><button data-basis="add" class="'+(basis==='add'?'on':'')+'">追加した日から</button><button data-basis="all" class="'+(basis==='all'?'on':'')+'">ずっと持っていた場合</button></div>'
 +(short||!period?'<p class="fc-note">価格の記録は '+dstr(st,true)+' からです。記録がたまると、より長い期間で見られます。</p>':'')+'</div>'
 +'<div class="fc"><div class="fc-g fc-t"><span>総資産</span><span><b>'+num(last)+'円</b></span></div>'+groups+'</div>'
 +'<p class="fc-note" style="margin:10px 4px">※ '+(basis==='add'?'お気に入りに追加した日と、所持数を変えた日をもとに計算しています。追加しただけ・枚数を変えただけでは損益は増えず、持っているあいだの値動きだけを数えます。':'今の所持数を過去もずっと持っていたものとして計算しています。')+'買取表の価格がもとです（状態により減額あり）。</p>';
 var w=document.getElementById('fcW'),sv=document.getElementById('fcS'),ln=document.getElementById('fcX'),dt=document.getElementById('fcD'),tp=document.getElementById('fcT');
 function move(e){var r=sv.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*CW,i=Math.round((x-CL)/(CW-CL-CR)*(cur.n-1));i=Math.max(0,Math.min(cur.n-1,i));
  var px=cur.X(i).toFixed(1);ln.setAttribute('x1',px);ln.setAttribute('x2',px);dt.setAttribute('cx',px);dt.setAttribute('cy',cur.Y(cur.s[i]).toFixed(1));ln.style.display=dt.style.display='';
  tp.innerHTML='<strong>'+dstr(cur.from+i,true)+'　'+num(cur.s[i])+'円</strong>'}
 function leave(){ln.style.display=dt.style.display='none';tp.textContent=tp.getAttribute('data-r')}
 w.addEventListener('pointermove',move);w.addEventListener('pointerdown',move);w.addEventListener('pointerleave',leave);w.addEventListener('pointercancel',leave);
}
function render(){
 if(tab==='chart'&&items.length){chartView();return}
 if(!items.length){box.innerHTML='<div class="fv-list"><div class="fv-empty">まだお気に入りのカードがありません。<br>カードのページの「♡ お気に入りに追加」から登録できます。<br><a class="fv-btn" href="/akiba2/ua/">ユニアリ買取表を見る</a></div></div>';return}
 var rows=items.map(function(it){var c=data[it.k]||null,sp=c?spark(c[5],c[4]):{svg:'',d:null};return{it:it,c:c,sp:sp}});
 var total=0,diff=0,n=0;rows.forEach(function(r){if(r.c&&typeof r.c[4]==='number'){total+=r.c[4]*r.it.q;n+=r.it.q;if(r.sp.d!=null)diff+=r.sp.d*r.it.q}});
 var key={new:function(a,b){return String(b.it.t).localeCompare(String(a.it.t))},high:function(a,b){return((b.c&&b.c[4])||0)-((a.c&&a.c[4])||0)},up:function(a,b){return(b.sp.d||0)-(a.sp.d||0)},down:function(a,b){return(a.sp.d||0)-(b.sp.d||0)}}[sort];
 rows.sort(key);
 var base=total-diff,pct=base>0?(Math.abs(diff)/base*100).toFixed(1):null;
 box.innerHTML=tabsHtml()+'<div class="fv-sum"><span class="cnt">'+items.length+'種類・'+n+'枚</span><small>総資産</small><b class="t">'+Math.round(total).toLocaleString('ja-JP')+'<span>円</span></b><small>7日間の損益</small><b class="d">'+(diff>0?'+ ':diff<0?'- ':'± ')+Math.abs(Math.round(diff)).toLocaleString('ja-JP')+'<span>円</span>'+(pct!=null?'<i>'+(diff<0?'-':diff>0?'+':'')+pct+'%</i>':'')+'</b><button class="fv-more" data-tab="chart">資産の推移を見る ›</button></div>'
 +'<div class="fv-bar"><span>※ 価格は買取表の価格です（状態により減額あり）</span><select id="fvS"><option value="new">登録が新しい順</option><option value="high">買取価格が高い順</option><option value="up">値上がり順</option><option value="down">値下がり順</option></select></div>'
 +'<div class="fv-list">'+rows.map(function(r){var c=r.c,it=r.it,u='/'+it.k+'/';
  if(!c)return'<div class="fv-r"><div></div><div class="fv-m"><p class="fv-p off">このカードは見つかりません</p><div class="fv-q"><button class="fv-del" data-del="'+esc(it.k)+'">お気に入り解除</button></div></div><div></div><div></div></div>';
  var pr=typeof c[4]==='number'?'<p class="fv-p">'+Math.round(c[4]).toLocaleString('ja-JP')+'<small>円</small></p>':'<p class="fv-p off">現在は買取表に掲載なし</p>';
  var d=r.sp.d,ch=d==null?'':'<div class="fv-c '+(d>0?'up':d<0?'dn':'eq')+'">'+(d>0?'+ ':d<0?'- ':'± ')+Math.abs(d).toLocaleString('ja-JP')+'円'+(r.sp.first?'('+(d<0?'-':'')+(Math.abs(d)/r.sp.first*100).toFixed(1)+'%)':'')+'</div>';
  var row='<div class="fv-r"><a href="'+u+'">'+(c[3]?'<img src="'+esc(c[3])+'" alt="" loading="lazy">':'')+'</a><div class="fv-m">'+pr
  +'<button class="fv-qb" data-e="'+esc(it.k)+'">所持数：'+it.q+'<i>変更</i></button>'
  +'<a class="fv-n" href="'+u+'">'+esc(c[0])+(c[1]?' '+esc(c[1]):'')+' ['+esc(c[2])+']</a></div>'
  +'<div class="fv-s">'+r.sp.svg+ch+'</div><a class="fv-go" href="'+u+'" aria-label="カードのページへ">›</a></div>';
  if(open===it.k)row+='<div class="fv-ed">所持数 <button data-m="'+esc(it.k)+'" aria-label="減らす">−</button><input inputmode="numeric" value="'+it.q+'" data-i="'+esc(it.k)+'" aria-label="所持数"><button data-p="'+esc(it.k)+'" aria-label="増やす">＋</button><button class="fv-ok" data-e="'+esc(it.k)+'">閉じる</button><button class="fv-del" data-del="'+esc(it.k)+'">お気に入り解除</button></div>';
  return row;
}).join('')+'</div>';
 var sel=document.getElementById('fvS');sel.value=sort;sel.onchange=function(){sort=sel.value;render()};
}
function find(k){for(var i=0;i<items.length;i++)if(items[i].k===k)return items[i]}
function saveQty(k,q){var it0=find(k);if(it0&&meta.today){var H=qlog(it0);if(H.length&&H[H.length-1][0]>=meta.today)H[H.length-1][1]=q;else H.push([meta.today,q])}clearTimeout(timers[k]);timers[k]=setTimeout(function(){fetch('/api/fav/qty',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({k:k,q:q})})},600)}
box.addEventListener('click',function(e){var t=e.target.closest('button')||e.target,k;
 if(k=t.getAttribute('data-tab')){tab=k;try{history.replaceState(null,'',tab==='chart'?'#chart':location.pathname)}catch(x){}render();window.scrollTo(0,0);return}
 if(k=t.getAttribute('data-basis')){basis=k;render();return}
 if(t.hasAttribute('data-per')){period=+t.getAttribute('data-per');render();return}
 if(k=t.getAttribute('data-e')){open=open===k?'':k;render();return}
 if((k=t.getAttribute('data-p'))||(k=t.getAttribute('data-m'))){var it=find(k);if(!it)return;it.q=Math.max(0,Math.min(9999,it.q+(t.hasAttribute('data-p')?1:-1)));saveQty(k,it.q);render()}
 else if(k=t.getAttribute('data-del')){t.disabled=true;fetch('/api/fav/set',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({k:k,on:false})}).then(function(){items=items.filter(function(x){return x.k!==k});try{sessionStorage.removeItem('favk')}catch(e){}render()})}});
window.addEventListener('hashchange',function(){var t=location.hash==='#chart'?'chart':'list';if(t!==tab){tab=t;if(items.length)render()}});
box.addEventListener('change',function(e){var k=e.target.getAttribute('data-i');if(!k)return;var it=find(k);if(!it)return;it.q=Math.max(0,Math.min(9999,parseInt(e.target.value.replace(/\D/g,''),10)||0));saveQty(k,it.q);render()});
fetch('/api/fav',{credentials:'same-origin'}).then(function(r){if(r.status===401){login();throw 0}return r.json()}).then(function(j){items=j.items||[];
 var need={};items.forEach(function(it){need[hash(it.k)]=1});
 return Promise.all(Object.keys(need).map(function(n){return fetch('/data/fav/'+n+'.json').then(function(r){return r.json()}).then(function(o){for(var k in o.cards)data[k]=o.cards[k];if(o.updated)meta.today=Math.max(meta.today,dn(o.updated));if(o.start)meta.start=meta.start?Math.min(meta.start,o.start):o.start}).catch(function(){})}))
}).then(function(){if(!meta.today)meta.today=Math.floor((Date.now()+9*36e5)/864e5);render()}).catch(function(e){if(e!==0)box.innerHTML='<div class="fv-list"><div class="fv-empty">読み込めませんでした。時間をおいてもう一度お試しください。</div></div>'});
})();
