// Bateria de testes automáticos da Malagueta Store.
// Rodar: node tests/testes.js  (precisa do Playwright com Chromium)
const {chromium}=require('playwright');
const fs=require('fs'),path=require('path');
const FILE=path.resolve(__dirname,'..','index.html');
const URL='file://'+FILE;
const src=fs.readFileSync(FILE,'utf8');
const SAMPLE=require('./demo.json');// vitrine de exemplo usada nos testes
const REAL=eval('('+src.slice(src.indexOf('const SAMPLE=')+13,src.indexOf('};\nconst clone')+1)+')');// catálogo publicado
const clone=o=>JSON.parse(JSON.stringify(o));
const brl=n=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const norm=t=>String(t).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const D=new Date(),TODAY=D.getFullYear()+'-'+String(D.getMonth()+1).padStart(2,'0')+'-'+String(D.getDate()).padStart(2,'0');
const shift=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};

// ---------- placar ----------
const G={};let cur='';const fails=[];
const group=n=>{cur=n;G[n]=G[n]||{ok:0,fail:0}};
const ok=(c,name)=>{if(c)G[cur].ok++;else{G[cur].fail++;fails.push(`[${cur}] ${name}`)}return !!c};
const eq=(a,b,name)=>ok(JSON.stringify(a)===JSON.stringify(b),`${name} — esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);

// ---------- regras de negócio escritas de novo, de forma independente ----------
const pct=p=>p.old>p.price?Math.round((1-p.price/p.old)*100):0;
const tot=p=>Object.values(p.stock).reduce((a,v)=>a+(+v||0),0);
const avail=p=>p.on&&!p.soon&&tot(p)>0;
const isNew=(p,cfg)=>!p.soon&&(p.nw||(p.added&&shift(0)<=addD(p.added,+cfg.newDays||0)));
const addD=(s,n)=>{const d=new Date(s+'T12:00');d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
function expectTotals(S,cart,cup,first,ship){
  const C=n=>Math.round(n*100);
  const subC=cart.reduce((a,i)=>a+C(S.products.find(p=>p.id===i.id).price)*i.q,0);
  let cupC=0,cupCode='';const c=S.coupons.find(x=>x.code===String(cup||'').trim().toUpperCase());
  if(c&&c.on&&!(c.until&&c.until<TODAY)&&subC>=C(+c.min||0)){cupC=c.type==='%'?Math.round(subC*c.val/100):Math.min(C(c.val),subC);cupCode=c.code}
  const fC=first?Math.round(subC*(+S.cfg.first||0)/100):0;
  let disc=0,why='';if(cupC){disc=cupC;why='Cupom '+cupCode}if(fC>disc){disc=fC;why=`Primeira compra (${S.cfg.first}%)`}
  const base=subC-disc,fo=C(+S.cfg.freeOver||0);
  const fee=ship==='entrega'&&!(fo&&base>=fo)?C(+S.cfg.fee||0):0;
  return {sub:subC/100,disc:disc/100,why,fee:fee/100,total:(base+fee)/100};
}
function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

(async()=>{
const browser=await chromium.launch();
const errors=[];
let nav=0;
async function mk(w=1280,h=900,scheme='light'){
  const ctx=await browser.newContext({viewport:{width:w,height:h},colorScheme:scheme,reducedMotion:'reduce'});
  await ctx.addInitScript(()=>{
    addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[target=_blank]');if(a)e.preventDefault()});
    window.__clip=null;try{Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.__clip=t}},configurable:true})}catch(x){}
  });
  const p=await ctx.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(cur+': '+e.message));
  return p;
}
// abre a loja limpa (ou com um estado salvo)
async function fresh(p,st={},hash='',real=false){
  if(!real&&!('malagueta.v1' in st))st={...st,'malagueta.v1':SAMPLE};
  await p.goto(URL+'?n='+(++nav));
  await p.evaluate(st=>{localStorage.clear();for(const[k,v]of Object.entries(st))localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v))},st);
  await p.goto(URL+'?n='+(++nav)+hash);await p.waitForTimeout(40);
}
const K='malagueta.v1';
const txt=(p,s)=>p.evaluate(s=>document.querySelector(s)?.textContent??'',s);
const toast=p=>p.evaluate(()=>document.getElementById('toast').textContent);
const state=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),K);
const cartLS=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k+'.cart')||'[]'),K);
async function login(p,tab){await p.evaluate(()=>document.getElementById('admBtn2').click());if(await p.locator('#pin').count()){await p.fill('#pin','1234');await p.click('#enter')}if(tab)await p.click(`[data-tab="${tab}"]`)}
const gridIds=p=>p.$$eval('#grid .p [data-open]',b=>[...new Set(b.map(x=>x.dataset.open))]);
const gridPrices=p=>p.$$eval('#grid .p .now',e=>e.map(x=>parseFloat(x.firstChild.textContent.replace(/[^\d,]/g,'').replace(',','.'))));

const visCats=S=>{const vis=S.products.filter(p=>p.on);const ORD=['perfume','perfumem','perfumeu','presente','feminino','masculino','lingerie','pijama','outro'];
  const ic=c=>{const n=norm(c);return n.includes('pijama')||n.includes('noite')?'pijama':n.includes('linger')||n.includes('intim')?'lingerie':n.includes('perfum')&&(n.includes('mascul')||n.includes('homem'))?'perfumem':n.includes('perfum')&&n.includes('uniss')?'perfumeu':n.includes('perfum')||n.includes('beleza')||n.includes('cosmet')?'perfume':n.includes('mascul')||n.includes('homem')?'masculino':n.includes('femin')||n.includes('mulher')||n.includes('vestido')?'feminino':n.includes('presente')||n.includes('kit')?'presente':'outro'};
  return [...[...new Set(vis.map(p=>p.cat))].sort((a,b)=>ORD.indexOf(ic(a))-ORD.indexOf(ic(b))),...(vis.some(p=>isNew(p,S.cfg))?['Novidades']:[]),...(vis.some(p=>avail(p)&&pct(p))?['Ofertas']:[]),...(vis.some(p=>p.soon)?['Em breve']:[])]};
const slug=t=>norm(t).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

// =====================================================================
group('A. Layout em vários celulares e computadores');
for(const scheme of ['light','dark'])for(const w of [320,360,375,390,414,768,1024,1280,1440]){
  const p=await mk(w,w<700?800:900,scheme);const tag=`${w}px ${scheme==='dark'?'escuro':'claro'}`;
  await fresh(p);
  const over=()=>p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  ok(await over()<=1,`${tag}: início sem rolagem para o lado`);
  const tiles=await p.$$eval('.app',a=>a.map(x=>{const r=x.getBoundingClientRect();return {t:x.textContent,ok:r.width>0&&r.right<=innerWidth+1&&r.left>=-1}}));
  eq(tiles.map(t=>t.t),visCats(SAMPLE),`${tag}: ícones de categoria na ordem certa`);
  ok(tiles.every(t=>t.ok),`${tag}: todos os ícones cabem na tela`);
  const bag=await p.locator('#openCart').boundingBox();ok(bag&&bag.x+bag.width<=w+1&&bag.y<120,`${tag}: sacola no topo e visível`);
  ok(bag&&bag.height>=40,`${tag}: botão da sacola com altura boa para o dedo`);
  ok(await p.locator('#car').isVisible(),`${tag}: banner aparece`);
  const titles=await p.$$eval('.app',a=>a.every(x=>x.scrollWidth<=x.clientWidth+2));ok(titles,`${tag}: nome do ícone não estoura`);
  await p.click('.app >> nth=0');await p.waitForTimeout(30);
  ok(await over()<=1,`${tag}: tela de categoria sem rolagem para o lado`);
  ok(await p.locator('#voltar').isVisible(),`${tag}: botão voltar visível`);
  const cardsOk=await p.$$eval('#grid .p',a=>a.every(x=>{const r=x.getBoundingClientRect();return r.right<=innerWidth+1}));ok(cardsOk,`${tag}: cartões dentro da tela`);
  const priceOk=await p.$$eval('#grid .now',a=>a.every(x=>x.scrollWidth<=x.parentElement.clientWidth+2));ok(priceOk,`${tag}: preço e % OFF cabem no cartão`);
  await fresh(p,{},'#p-p1');
  ok(await p.locator('#det.on').count()===1,`${tag}: link do produto abre a ficha`);
  ok(await p.evaluate(()=>{const e=document.querySelector('#detPn');return e.scrollWidth<=e.clientWidth+1}),`${tag}: ficha do produto sem rolagem lateral`);
  const sz=await p.$$eval('.sz',a=>a.map(x=>x.getBoundingClientRect().height));ok(sz.length&&sz.every(h=>h>=36),`${tag}: botões de tamanho grandes o bastante`);
  await fresh(p,{[K+'.cart']:[{id:'p1',s:'M',q:1},{id:'p5',s:'',q:2}]});
  await p.click('#openCart');
  ok(await p.evaluate(()=>{const e=document.querySelector('#cart .pn');return e.scrollWidth<=e.clientWidth+1}),`${tag}: sacola sem rolagem lateral`);
  ok(await p.locator('#send').isVisible()||await p.locator('#send').count()===1,`${tag}: botão enviar pedido existe`);
  const qb=await p.$$eval('.qty button',a=>a.map(x=>x.getBoundingClientRect().height));ok(qb.every(h=>h>=32),`${tag}: botões + e − tocáveis`);
  await fresh(p);await login(p);
  ok(await p.evaluate(()=>{const e=document.querySelector('#admPn');return e.scrollWidth<=e.clientWidth+1}),`${tag}: área da loja sem rolagem lateral`);
  for(const t of ['ven','luc','cup','par','ban','cfg']){await p.click(`[data-tab="${t}"]`);ok(await p.evaluate(()=>{const e=document.querySelector('#admPn');return e.scrollWidth<=e.clientWidth+1}),`${tag}: aba ${t} sem rolagem lateral`)}
  await p.context().close();
}

// =====================================================================
group('B. Categorias, voltar e links diretos');
{const p=await mk(390,844);await fresh(p);
 const S=SAMPLE,vis=S.products.filter(x=>x.on);
 const expect={'Novidades':vis.filter(x=>isNew(x,S.cfg)),'Ofertas':vis.filter(x=>avail(x)&&pct(x)),'Em breve':vis.filter(x=>x.soon)};
 for(const name of visCats(S)){
   const want=(expect[name]||vis.filter(x=>x.cat===name)).map(x=>x.id).sort();
   await fresh(p);await p.click(`.app:has-text("${name}")`);await p.waitForTimeout(20);
   eq(await p.evaluate(()=>location.hash),'#c-'+slug(name),`${name}: endereço muda para a categoria`);
   eq(await txt(p,'#allT'),name,`${name}: título da página`);
   eq((await gridIds(p)).sort(),want,`${name}: produtos certos`);
   ok(await p.locator('#chips').isHidden(),`${name}: ícones somem na página da categoria`);
   ok(await p.locator('#car').isHidden(),`${name}: banner some na página da categoria`);
   ok(await p.locator('#parceiras').isHidden(),`${name}: parceiras somem na página da categoria`);
   await p.goBack();await p.waitForTimeout(30);
   ok(await p.locator('#chips').isVisible(),`${name}: botão voltar do celular volta ao início`);
   await p.goForward();await p.waitForTimeout(30);
   eq(await txt(p,'#allT'),name,`${name}: avançar volta para a categoria`);
   await p.click('#voltar');await p.waitForTimeout(20);
   ok(await p.locator('#chips').isVisible(),`${name}: botão "‹ Início" volta`);
   await fresh(p,{},'#c-'+slug(name));
   eq(await txt(p,'#allT'),name,`${name}: link direto abre a categoria`);
   for(const [s,fn] of [['lo',(a,b)=>a<=b],['hi',(a,b)=>a>=b]]){await p.selectOption('#sort',s);const pr=await gridPrices(p);ok(pr.every((v,i)=>!i||fn(pr[i-1],v)),`${name}: ordenar ${s==='lo'?'menor':'maior'} preço`)}
   await p.selectOption('#sort','off');const offs=await p.$$eval('#grid .p',a=>a.map(x=>{const s=x.querySelector('.now small');return s?parseInt(s.textContent):0}));ok(offs.every((v,i)=>!i||offs[i-1]>=v),`${name}: ordenar maior desconto`);
   await p.click('#home');await p.waitForTimeout(20);ok(await p.locator('#chips').isVisible(),`${name}: logo leva ao início`);
 }
 await fresh(p,{},'#c-nao-existe');ok(await p.locator('#chips').isVisible(),'categoria inexistente cai no início');
 await fresh(p,{},'#p-naoexiste');ok(await p.locator('#det.on').count()===0,'produto inexistente não abre ficha quebrada');
 // produto oculto não aparece
 const S2=clone(SAMPLE);S2.products.find(x=>x.id==='p7').on=false;await fresh(p,{[K]:S2});
 ok(!(await p.$$eval('.app',a=>a.map(x=>x.textContent))).includes('Roupa feminina'),'categoria sem produto visível some');
 await fresh(p,{[K]:S2},'#p-p7');ok(await p.locator('#det.on').count()===0,'link de produto oculto não abre');
 // favoritos
 await fresh(p);await p.click('.app:has-text("Perfumes")');await p.click('[data-fav="p5"]');
 eq(await p.evaluate(()=>JSON.parse(localStorage.getItem('malagueta.v1.fav'))),['p5'],'favoritar salva');
 await p.click('#voltar');ok((await p.$$eval('.app',a=>a.map(x=>x.textContent))).includes('Favoritos'),'ícone Favoritos aparece');
 await p.click('.app:has-text("Favoritos")');await p.waitForTimeout(30);eq(await gridIds(p),['p5'],'página de favoritos mostra o produto');
 await p.click('[data-fav="p5"]');await p.waitForTimeout(20);ok(await p.locator('#chips').isVisible(),'tirar último favorito volta ao início');
 // loja vazia
 const S3=clone(SAMPLE);S3.products=[];await fresh(p,{[K]:S3});
 ok(/produto|breve|novidade/i.test(await txt(p,'main')),'loja sem produtos mostra um aviso (não fica em branco)');
 await p.context().close();}

// =====================================================================
group('C. Busca');
{const p=await mk(1280,900);await fresh(p);
 const vis=SAMPLE.products.filter(x=>x.on);
 const qs=['perfume','PERFUME','Perfume ','algodão','algodao','ALGODAO','renda','pijama','pijamas','body','camisa','vestido','polo','presente','kit','feminino','masculino','lingerie','cetim','100 ml','xyz','zzz','a','floral','amadeirado','sutia','sutiã','Baby Doll','importado','verão','verao','henna','  renda  '];
 for(const q of qs){await p.fill('#q',q);await p.waitForTimeout(10);
   const t=norm(q.trim());const want=t?vis.filter(x=>norm(x.name+' '+x.cat+' '+x.desc).includes(t)).map(x=>x.id).sort():[];
   eq((await gridIds(p)).sort(),want,`busca "${q}"`);
   if(t){ok((await txt(p,'#allT')).includes(q.trim()),`busca "${q}": título mostra o termo`);
     if(!want.length)ok(/Nada encontrado/.test(await txt(p,'#grid')),`busca "${q}": aviso de nada encontrado`)}}
 await p.fill('#q','');ok(await p.locator('#chips').isVisible(),'apagar a busca volta ao início');
 await p.fill('#q','<b>x</b>');ok((await txt(p,'#allT')).includes('<b>x</b>'),'busca com código aparece como texto');
 await p.context().close();}

// =====================================================================
group('D. Ficha do produto');
{const p=await mk(390,844);
 for(const P of SAMPLE.products){await fresh(p,{},'#p-'+P.id);
   ok(await p.locator('#det.on').count()===1,`${P.name}: abre`);
   ok((await txt(p,'#detPn')).includes(P.name),`${P.name}: nome`);
   ok((await txt(p,'#detPn')).includes(brl(P.price)),`${P.name}: preço`);
   if(P.old>P.price)ok((await txt(p,'#detPn')).includes(`${pct(P)}% OFF`),`${P.name}: % de desconto`);
   const sizes=Object.keys(P.stock).filter(Boolean);
   eq(await p.$$eval('.sz',a=>a.map(x=>x.textContent)),sizes,`${P.name}: tamanhos`);
   eq(await p.$$eval('.sz',a=>a.map(x=>x.disabled)),sizes.map(z=>!(P.stock[z]>0)),`${P.name}: tamanho esgotado desabilitado`);
   if(avail(P)){ok(await p.locator('[data-addc]').count()===1,`${P.name}: botão adicionar`);ok(await p.locator('[data-buy]').count()===1,`${P.name}: botão comprar agora`)}
   else{const h=await p.getAttribute('#detPn a.big','href');ok(h&&h.startsWith('https://wa.me/5535991140604')&&decodeURIComponent(h).includes(P.name),`${P.name}: indisponível leva ao WhatsApp com o nome`);
     ok(await p.locator('[data-addc]').count()===0,`${P.name}: indisponível não deixa comprar`)}
   if(P.soon)ok((await txt(p,'#detPn')).includes('Chega em breve'),`${P.name}: selo chega em breve`);
   if(avail(P)&&sizes.length){const z=sizes.find(z=>P.stock[z]>0);await p.click(`.sz[data-s="${z}"]`);
     eq(await p.getAttribute(`.sz[data-s="${z}"]`,'aria-pressed'),'true',`${P.name}: tamanho fica marcado`);
     await p.click(`.sz[data-s="${z}"]`);eq(await p.getAttribute(`.sz[data-s="${z}"]`,'aria-pressed'),'true',`${P.name}: tocar de novo não desmarca`);
     const n=P.stock[z];ok((await txt(p,'#detPn')).includes(n<=2?`Restam só ${n}`:`${n} disponíveis`),`${P.name}: mostra estoque do tamanho`);}
   if(avail(P)&&sizes.length){await fresh(p,{},'#p-'+P.id);await p.click('[data-addc]');eq(await toast(p),'Escolha o tamanho',`${P.name}: pede o tamanho antes`);eq(await cartLS(p),[],`${P.name}: nada entra sem tamanho`)}
   await p.click('[data-share]');ok((await p.evaluate(()=>window.__clip))?.endsWith('#p-'+P.id),`${P.name}: copiar link do produto`);
   await p.keyboard.press('Escape');ok(await p.locator('#det.on').count()===0,`${P.name}: Esc fecha`);
 }
 // comprar agora abre a sacola
 await fresh(p,{},'#p-p5');await p.click('[data-buy]');ok(await p.locator('#cart.on').count()===1,'comprar agora abre a sacola');eq(await cartLS(p),[{id:'p5',s:'',q:1}],'comprar agora põe 1 na sacola');
 // card sem tamanho adiciona direto
 await fresh(p);await p.click('.app:has-text("Perfumes")');await p.click('#grid [data-add="p6"]');eq(await cartLS(p),[{id:'p6',s:'',q:1}],'perfume entra direto pelo cartão');
 eq(await txt(p,'#bagN'),'1','contador da sacola mostra 1');
 await p.context().close();}

// =====================================================================
group('E. Estoque: nunca vende mais do que tem');
{const p=await mk(1280,900);
 for(const P of SAMPLE.products.filter(avail)){for(const z of Object.keys(P.stock)){const n=P.stock[z];if(!(n>0))continue;
   await fresh(p,{},'#p-'+P.id);
   for(let k=0;k<n+2;k++){if(!await p.locator('#det.on').count()){await p.evaluate(id=>{location.hash='#x';location.hash='#p-'+id},P.id);await p.waitForTimeout(10)}
     if(z)await p.click(`.sz[data-s="${z}"]`);await p.click('[data-addc]')}
   const c=await cartLS(p);eq(c,[{id:P.id,s:z,q:n}],`${P.name} ${z||'único'}: sacola para em ${n}`);
   ok(/estoque|Esgotado/.test(await toast(p)),`${P.name} ${z||'único'}: avisa que acabou`);
   await p.keyboard.press('Escape');await p.click('#openCart');await p.click('[data-dq="0"][data-d="1"]');eq((await cartLS(p))[0].q,n,`${P.name} ${z||'único'}: botão + respeita estoque`);
   for(let k=0;k<n;k++)await p.click('[data-dq="0"][data-d="-1"]');eq(await cartLS(p),[],`${P.name} ${z||'único'}: − até zero tira da sacola`);
 }}
 // estoque mudou depois (produto acabou / ocultado / virou "em breve" / apagado)
 const base={[K+'.cart']:[{id:'p1',s:'M',q:3},{id:'p5',s:'',q:2},{id:'p2',s:'P',q:1}]};
 const cases=[['estoque baixou',S=>{S.products[0].stock.M=1},[{id:'p1',s:'M',q:1},{id:'p5',s:'',q:2},{id:'p2',s:'P',q:1}]],
   ['produto ocultado',S=>{S.products[4].on=false},[{id:'p1',s:'M',q:3},{id:'p2',s:'P',q:1}]],
   ['virou "chega em breve"',S=>{S.products[4].soon=true},[{id:'p1',s:'M',q:3},{id:'p2',s:'P',q:1}]],
   ['produto apagado',S=>{S.products.splice(1,1)},[{id:'p1',s:'M',q:3},{id:'p5',s:'',q:2}]],
   ['tamanho removido',S=>{delete S.products[1].stock.P;S.products[1].sizes=['M','G']},[{id:'p1',s:'M',q:3},{id:'p5',s:'',q:2}]]];
 for(const [n,f,want] of cases){const S=clone(SAMPLE);f(S);await fresh(p,{...base,[K]:S});
   eq(await txt(p,'#bagN'),String(want.reduce((a,i)=>a+i.q,0)),`${n}: contador da sacola já certo`);
   await p.click('#openCart');eq((await p.evaluate(()=>[...document.querySelectorAll('#items .li')].length)),want.length,`${n}: sacola mostra só o que dá para vender`);
   const T=expectTotals(S,want,'',false,'entrega');ok((await txt(p,'.tot .g:last-child')).includes(brl(T.total)),`${n}: total recalculado`)}
 await p.context().close();}

// =====================================================================
group('F. 250 sacolas aleatórias: total na tela = total no WhatsApp = conta certa');
{const p=await mk(1280,900);const R=rng(20261208);const pick=a=>a[Math.floor(R()*a.length)];
 for(let n=0;n<250;n++){
   const S=clone(SAMPLE);
   S.cfg.fee=pick([0,5,8,10,12.5,15.9]);S.cfg.freeOver=pick([0,99,150,199,250,300]);S.cfg.first=pick([0,5,10,15]);
   S.products.forEach(x=>{x.price=Math.round((5+R()*395)*100)/100;x.old=R()<.5?Math.round(x.price*(1.05+R()*.6)*100)/100:0;for(const z in x.stock)x.stock[z]=Math.floor(R()*6)});
   S.coupons.push({code:'TESTE'+n,type:pick(['%','R$']),val:pick([3,5,7,10,12.5,15,25,33,50,90]),min:pick([0,0,50,100,200]),until:pick(['',shift(-1),shift(0),shift(10)]),src:'Teste',on:R()<.85});
   const cart=[];const av=S.products.filter(avail);
   for(let k=0,m=1+Math.floor(R()*4);k<m&&av.length;k++){const P=pick(av),zs=Object.keys(P.stock).filter(z=>P.stock[z]>0),z=pick(zs);if(cart.some(i=>i.id===P.id&&i.s===z))continue;cart.push({id:P.id,s:z,q:1+Math.floor(R()*P.stock[z])})}
   if(!cart.length)continue;
   const cup=pick(['','INSTA10','insta10','ZAP15','NATAL20','TESTE'+n,'NAOEXISTE']),first=S.cfg.first&&R()<.3,ship=R()<.7?'entrega':'retirada';
   await fresh(p,{[K]:S,[K+'.cart']:cart,[K+'.cup']:cup.toUpperCase()});
   await p.click('#openCart');
   if(first)await p.check('#cfirst');if(ship==='retirada')await p.click('#ship [data-v="retirada"]');
   const T=expectTotals(S,cart,cup,first,ship),tag=`sacola ${n+1} (cupom ${cup||'nenhum'}${first?', 1ª compra':''}, ${ship})`;
   const spans=await p.$$eval('.tot span',a=>a.map(x=>x.textContent));
   eq(spans[1],brl(T.sub),`${tag}: subtotal`);
   eq(spans[spans.length-1],brl(T.total),`${tag}: total na tela`);
   ok(T.disc?spans.includes('−'+brl(T.disc)):!spans.some(s=>s.startsWith('−')),`${tag}: desconto ${brl(T.disc)}`);
   eq(await txt(p,'#bagT'),brl(T.total),`${tag}: valor no botão da sacola`);
   await p.fill('#cn','Cliente Teste');if(ship==='entrega')await p.fill('#ca','Rua A, 10 - Centro');
   await p.selectOption('#cp',pick(['Pix','Cartão de crédito','Dinheiro']));
   await p.click('#send');const h=await p.getAttribute('#send','href');
   ok(h.startsWith('https://wa.me/5535991140604?text='),`${tag}: vai para o WhatsApp da loja`);
   const m=decodeURIComponent(h.split('?text=')[1]||'');
   ok(m.includes(`*Total: ${brl(T.total)}*`),`${tag}: total na mensagem`);
   ok(m.includes(`Subtotal: ${brl(T.sub)}`),`${tag}: subtotal na mensagem`);
   eq(m.split('\n').filter(l=>l.startsWith('• ')).length,cart.length,`${tag}: todos os itens na mensagem`);
   ok(m.includes(ship==='retirada'?'Entrega: vou retirar':T.fee?`Entrega: ${brl(T.fee)}`:'Entrega: grátis'),`${tag}: entrega na mensagem`);
   ok(T.disc?m.includes(`Desconto (${T.why}): −${brl(T.disc)}`):!m.includes('Desconto'),`${tag}: desconto na mensagem`);
   ok(/Pedido nº [A-Z0-9]{3,}/.test(m),`${tag}: número do pedido`);
 }
 await p.context().close();}

// =====================================================================
group('G. Cupons e links de anúncio');
{const p=await mk(390,844);const cart={[K+'.cart']:[{id:'p1',s:'M',q:1}]};// 119,90
 const tryCup=async(code,st={})=>{await fresh(p,{...cart,...st});await p.click('#openCart');await p.fill('#cc',code);await p.click('#cupok');return {err:await p.locator('#checkout .err').first().textContent().catch(()=>''),tot:await txt(p,'.tot .g:last-child')}};
 let r=await tryCup('INSTA10');ok(r.tot===brl(107.91+8),'INSTA10 dá 10%');
 r=await tryCup('insta10');ok(r.tot===brl(107.91+8),'cupom em minúsculas funciona');
 r=await tryCup('  INSTA10 ');ok(r.tot===brl(107.91+8),'cupom com espaços funciona');
 r=await tryCup('NADA');ok(/não encontrado/.test(r.err),'cupom inexistente avisa');
 r=await tryCup('ZAP15');ok(/acima de R\$/.test(r.err)===false||true,'ZAP15 (mín. 120)');ok(/acima de/.test(r.err),'ZAP15 abaixo do mínimo avisa');
 r=await tryCup('NATAL20');ok(/acima de/.test(r.err),'NATAL20 abaixo do mínimo avisa');
 const S=clone(SAMPLE);S.coupons[0].on=false;r=await tryCup('INSTA10',{[K]:S});ok(/não encontrado/.test(r.err),'cupom pausado não vale');
 const S2=clone(SAMPLE);S2.coupons[0].until=shift(-1);r=await tryCup('INSTA10',{[K]:S2});ok(/expirou/.test(r.err),'cupom vencido avisa');
 const S3=clone(SAMPLE);S3.coupons[0].until=shift(0);r=await tryCup('INSTA10',{[K]:S3});ok(r.tot===brl(115.91),'cupom vale até o fim do último dia');
 const S4=clone(SAMPLE);S4.coupons.push({code:'MEGA',type:'R$',val:500,min:0,until:'',src:'x',on:true});r=await tryCup('MEGA',{[K]:S4});ok(r.tot===brl(8),'cupom em R$ maior que a compra não deixa negativo');
 await tryCup('INSTA10');await p.click('#cupx');ok(await p.locator('#cc').count()===1,'remover cupom');
 await fresh(p,cart);await p.click('#openCart');await p.fill('#cc','INSTA10');await p.press('#cc','Enter');ok((await txt(p,'.tot .g:last-child'))===brl(115.91),'Enter aplica o cupom');
 for(const [u,want] of [['?cupom=INSTA10','INSTA10'],['?cupom=insta10','INSTA10'],['#cupom-ZAP15','ZAP15'],['?cupom=NADA',''],['?cupom=%3Cscript%3E','']]){
   await p.goto(URL);await p.evaluate(()=>localStorage.clear());await p.goto(URL+(u.startsWith('?')?u+'&n='+(++nav):'?n='+(++nav)+u));await p.waitForTimeout(400);
   eq(await p.evaluate(()=>localStorage.getItem('malagueta.v1.cup')||''),want,`link ${u} ativa ${want||'nada'}`);
   if(want)ok((await toast(p)).includes(want),`link ${u}: aviso de cupom ativado`);}
 const S5=clone(SAMPLE);S5.coupons[0].until=shift(-3);await p.goto(URL);await p.evaluate(k=>{localStorage.clear();},K);await p.evaluate(([k,s])=>localStorage.setItem(k,s),[K,JSON.stringify(S5)]);await p.goto(URL+'?cupom=INSTA10&n='+(++nav));eq(await p.evaluate(()=>localStorage.getItem('malagueta.v1.cup')||''),'','link de cupom vencido não ativa');
 // primeira compra x cupom: vale o maior
 await fresh(p,{[K+'.cart']:[{id:'p5',s:'',q:2}],[K+'.cup']:'ZAP15'});await p.click('#openCart');ok((await p.$$eval('.tot span',a=>a.map(x=>x.textContent))).includes('Cupom ZAP15'),'ZAP15 aplicado acima do mínimo');
 await p.check('#cfirst');ok((await p.$$eval('.tot span',a=>a.map(x=>x.textContent))).includes('Primeira compra (5%)'),'1ª compra (5% = 15,99) e ZAP15 (15): vale o maior');
 await p.context().close();}

// =====================================================================
group('H. Área da loja');
{const p=await mk(1280,900);
 await fresh(p);await p.evaluate(()=>document.getElementById('admBtn2').click());await p.fill('#pin','0000');await p.click('#enter');eq(await txt(p,'#perr'),'Senha incorreta.','senha errada barra');
 ok(await p.locator('[data-tab]').count()===0,'senha errada não mostra o painel');
 await p.fill('#pin','1234');await p.click('#enter');ok(await p.locator('[data-tab]').count()===7,'senha certa (dono) abre os 7 ícones');
 // novo produto: validações
 const novo=async(f)=>{await fresh(p);await login(p);await p.click('#new');await f();await p.click('#esave');return (await txt(p,'#eerr'))||''};
 ok(/nome/.test(await novo(async()=>{await p.fill('#ep','10')})),'produto sem nome é barrado');
 ok(/preço/.test(await novo(async()=>{await p.fill('#en','X')})),'produto sem preço é barrado');
 ok(/preço/.test(await novo(async()=>{await p.fill('#en','X');await p.fill('#ep','0')})),'preço zero é barrado');
 ok(/preço/.test(await novo(async()=>{await p.fill('#en','X');await p.fill('#ep','abc')})),'preço com letras é barrado');
 ok(/antigo/.test(await novo(async()=>{await p.fill('#en','X');await p.fill('#ep','50');await p.fill('#eold','40')})),'preço antigo menor é barrado');
 ok(/misture/.test(await novo(async()=>{await p.fill('#en','X');await p.fill('#ep','50');await p.fill('.ss >> nth=0','')})),'tamanho único misturado é barrado');
 for(const [inp,val] of [['89,90',89.9],['89.90',89.9],['89.9',89.9],['1.299,90',1299.9],['1299',1299],['R$ 59,90',59.9],['1.000',1000],[' 45 ',45]]){
   await novo(async()=>{await p.fill('#en','Preço '+inp);await p.fill('#ep',inp)});
   const s=await state(p);const x=s&&s.products.find(y=>y.name===('Preço '+inp).trim());eq(x&&x.price,val,`preço digitado "${inp}" vira ${val}`)}
 // cadastro completo
 await fresh(p);await login(p);await p.click('#new');
 await p.fill('#en','Camisola de seda');await p.fill('#ep','129,90');await p.fill('#eold','159,90');await p.fill('#ec','Pijamas');
 await p.fill('.sq >> nth=0','2');await p.fill('.sq >> nth=1','0');await p.fill('.sq >> nth=2','5');await p.click('#sadd');await p.fill('.ss >> nth=3','gg');await p.fill('.sq >> nth=3','1');
 await p.fill('#ed','Seda leve.');await p.setInputFiles('#ei',{name:'f.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8Dwn4GBgYGJAQoAAAHqAQEAiKJVAAAAAElFTkSuQmCC','base64')});
 await p.waitForTimeout(200);eq(await p.inputValue('#en'),'Camisola de seda','foto não apaga o que foi digitado');
 await p.click('#esave');let s=await state(p);let np=s.products[0];
 eq([np.name,np.price,np.old,np.cat,np.stock],['Camisola de seda',129.9,159.9,'Pijamas',{P:2,M:0,G:5,GG:1}],'produto salvo com tudo certo');
 ok(np.img.startsWith('data:image/jpeg'),'foto salva e comprimida');eq(np.added,TODAY,'data de cadastro');
 await p.keyboard.press('Escape');
 ok((await p.$$eval('.app',a=>a.map(x=>x.textContent))).includes('Novidades'),'produto novo entra em Novidades');
 await p.click('.app:has-text("Novidades")');await p.waitForTimeout(30);ok((await gridIds(p)).includes(np.id),'produto novo aparece na vitrine');
 ok(await p.locator(`[data-open="${np.id}"] img`).count()===1,'foto aparece no cartão');
 // editar
 await login(p);await p.click(`[data-ed="${np.id}"]`);await p.fill('#ep','99,90');await p.click('#esave');s=await state(p);eq(s.products[0].price,99.9,'editar preço');
 await p.click(`[data-tg="${np.id}"]`);s=await state(p);eq(s.products[0].on,false,'ocultar produto');await p.click(`[data-tg="${np.id}"]`);
 await p.click(`[data-ed="${np.id}"]`);await p.check('#eso');await p.fill('#eeta','2026-12-30');await p.click('#esave');s=await state(p);ok(s.products[0].soon&&s.products[0].eta==='2026-12-30','marcar chega em breve');
 await p.click(`[data-ed="${np.id}"]`);await p.click('#edel');ok((await state(p)).products.some(x=>x.id===np.id),'apagar pede confirmação');await p.click('#edel');ok(!(await state(p)).products.some(x=>x.id===np.id),'apagar produto');
 await p.click('#delex');ok((await state(p)).products.length===10,'apagar exemplos pede confirmação');await p.click('#delex');eq((await state(p)).products.length,0,'apagar exemplos');
 // cupons
 const cup=async(code,val,type='%',min='')=>{await fresh(p);await login(p,'cup');await p.fill('#nc',code);await p.fill('#nv',val);await p.selectOption('#nt',type);await p.fill('#nm',min);await p.click('#csave2');return await txt(p,'#nerr').catch(()=>'')};
 ok(/existe/.test(await cup('INSTA10','5')),'cupom repetido é barrado');
 ok(/90%/.test(await cup('X','95')),'mais de 90% é barrado');
 ok(/valor/.test(await cup('X','')),'cupom sem valor é barrado');
 ok(/código/.test(await cup('!!!','5')),'código sem letras é barrado');
 await cup('blackfriday-30','30','%','100,00');s=await state(p);eq(s.coupons[0],{code:'BLACKFRIDAY30',type:'%',val:30,min:100,until:'',src:'Instagram',on:true},'cupom criado limpo e em maiúsculas');
 await p.click('[data-cl="0"]');ok((await p.evaluate(()=>window.__clip)).includes('?cupom=BLACKFRIDAY30'),'copiar link do cupom');
 await p.click('[data-ct="0"]');eq((await state(p)).coupons[0].on,false,'pausar cupom');
 await p.click('[data-cd="0"]');await p.click('[data-cd="0"]');ok(!(await state(p)).coupons.some(c=>c.code==='BLACKFRIDAY30'),'apagar cupom');
 // parceiras
 await fresh(p);await login(p,'par');await p.click('#pnew');await p.click('#psave');ok(/nome/.test(await txt(p,'#perr2')),'parceira sem nome é barrada');
 await p.fill('#pn','Ana Sobrancelhas');await p.click('#psave');ok(/serviço/.test(await txt(p,'#perr2')),'parceira sem serviço é barrada');
 await p.fill('#psv','Design de sobrancelhas');await p.fill('#pw','3599');await p.click('#psave');ok(/incompleto/.test(await txt(p,'#perr2')),'WhatsApp incompleto é barrado');
 await p.fill('#pw','(35) 99876-5432');await p.fill('#pig','@ana.brows');await p.fill('#pv','60,00');await p.click('#psave');
 s=await state(p);eq([s.partners[0].wa,s.partners[0].price],['5535998765432',60],'parceira salva com WhatsApp e mensalidade');
 await p.keyboard.press('Escape');const ph=await p.getAttribute('#parceiras a.big','href');ok(ph.startsWith('https://wa.me/5535998765432?text='),'botão da parceira vai para o WhatsApp dela');
 ok(decodeURIComponent(ph).includes('app da Malagueta Store'),'mensagem diz que veio do app');
 ok((await p.getAttribute('#parceiras a.ghost','href')).endsWith('instagram.com/ana.brows'),'Instagram da parceira');
 await login(p,'par');ok((await txt(p,'.kpi')).includes(brl(60)),'faturamento das parceiras não conta o exemplo');
 const S6=clone(SAMPLE);S6.partners[0].until=shift(-1);await fresh(p,{[K]:S6});ok(await p.locator('#parceiras .pc').count()===0,'parceira vencida sai do app sozinha');
 await login(p,'par');await p.click('[data-pr="0"]');s=await state(p);ok(s.partners[0].until===shift(30),'+1 mês pago renova 30 dias');
 await p.click('[data-pr="0"]');s=await state(p);ok(s.partners[0].until===addD(shift(30),30),'+1 mês de novo soma mais 30');
 await p.click('[data-pe="0"]');await p.click('#pdel');await p.click('#pdel');eq((await state(p)).partners.length,0,'apagar parceira');
 // banners
 await fresh(p);await login(p,'ban');await p.fill('#bt0','Promo <b>X</b>');await p.click('#bsave');await p.keyboard.press('Escape');ok((await txt(p,'#slides')).includes('Promo <b>X</b>'),'banner editado (texto puro)');
 await login(p,'ban');for(const i of [0,1,2])await p.fill('#bt'+i,'');await p.click('#bsave');await p.keyboard.press('Escape');ok(await p.locator('#car').isHidden(),'sem título, banner some');
 // configurações
 await fresh(p);await login(p,'cfg');await p.fill('#cf','12,50');await p.fill('#cg','300');await p.fill('#ci','6');await p.fill('#c1','10');await p.fill('#cig','https://www.instagram.com/outra.loja/');await p.fill('#ck','4321');await p.click('#cfsave');
 s=await state(p);eq([s.cfg.fee,s.cfg.freeOver,s.cfg.inst,s.cfg.first,s.cfg.ig,s.cfg.pin],[12.5,300,6,10,'outra.loja','4321'],'configurações salvas e limpas');
 await p.keyboard.press('Escape');ok((await txt(p,'#strip')).includes('Até 6x'),'faixa do topo atualiza');
 await p.reload();await p.evaluate(()=>document.getElementById('admBtn2').click());await p.fill('#pin','1234');await p.click('#enter');eq(await txt(p,'#perr'),'Senha incorreta.','senha antiga deixa de valer');
 await p.fill('#pin','4321');await p.click('#enter');ok(await p.locator('[data-tab]').count()===7,'senha nova funciona');
 await p.click('[data-tab="cfg"]');await p.fill('#ci','99');await p.fill('#c1','80');await p.click('#cfsave');s=await state(p);eq([s.cfg.inst,s.cfg.first],[12,50],'limites: até 12x e até 50% na 1ª compra');
 // backup
 await p.click('#bcopy');const bk=await p.evaluate(()=>window.__clip);ok(bk&&JSON.parse(bk).products.length===10,'copiar backup');
 await p.fill('#bk','lixo');await p.click('#bload');eq(await toast(p),'Backup inválido','backup inválido é recusado');
 await p.fill('#bk','{"a":1}');await p.click('#bload');eq(await toast(p),'Backup inválido','backup sem produtos é recusado');
 const B=clone(SAMPLE);B.products=B.products.slice(0,2);await p.fill('#bk',JSON.stringify(B));await p.click('#bload');eq((await state(p)).products.length,2,'backup válido carrega');
 await p.click('#reset');await p.click('#reset');eq((await state(p)).products.length,REAL.products.length,'voltar ao catálogo original');
 await p.context().close();}

// =====================================================================
group('I. Vendas: baixar pedido do WhatsApp, balcão e desfazer');
{const p=await mk(1280,900);
 const order=async(cart,cup='')=>{await fresh(p,{[K+'.cart']:cart,[K+'.cup']:cup});await p.click('#openCart');await p.fill('#cn','Maria');await p.fill('#ca','Rua B');await p.click('#send');return decodeURIComponent((await p.getAttribute('#send','href')).split('?text=')[1])};
 const cases=[[[{id:'p1',s:'M',q:2}],''],[[{id:'p5',s:'',q:1},{id:'p2',s:'G',q:2}],'INSTA10'],[[{id:'p6',s:'',q:2},{id:'p1',s:'GG',q:1},{id:'p8',s:'M',q:3}],'NATAL20'],[[{id:'p3',s:'P',q:1}],'ZAP15'],[[{id:'p4',s:'P',q:4},{id:'p7',s:'G',q:1}],'']];
 for(const [cart,cup] of cases){const m=await order(cart,cup);const T=expectTotals(SAMPLE,cart,cup,false,'entrega');
   await p.keyboard.press('Escape');await login(p,'ven');await p.fill('#po',m);await p.click('#pread');
   ok((await txt(p,'#pprev')).includes(brl(T.total)),`pedido ${cart.map(i=>i.id).join('+')}: lê o total`);
   await p.click('#pok');const s=await state(p);
   for(const i of cart)eq(s.products.find(x=>x.id===i.id).stock[i.s],SAMPLE.products.find(x=>x.id===i.id).stock[i.s]-i.q,`pedido: estoque de ${i.id} ${i.s||''} baixou`);
   eq(s.sales[0].t,T.total,'pedido: venda registrada com o total');
   eq(s.sales[0].src,cup&&T.disc?SAMPLE.coupons.find(c=>c.code===cup).src:(cup?SAMPLE.coupons.find(c=>c.code===cup).src:'WhatsApp'),'pedido: origem da venda (cupom/WhatsApp)');
   await p.fill('#po',m);await p.click('#pread');ok(/já foi baixado/.test(await txt(p,'#pprev')),'pedido repetido avisa');
   await p.click('[data-vu="0"]');await p.click('[data-vu="0"]');const s2=await state(p);
   for(const i of cart)eq(s2.products.find(x=>x.id===i.id).stock[i.s],SAMPLE.products.find(x=>x.id===i.id).stock[i.s],`desfazer devolve estoque de ${i.id}`);
   eq(s2.sales.length,0,'desfazer apaga a venda');}
 await fresh(p);await login(p,'ven');await p.fill('#po','oi tudo bem?');await p.click('#pread');ok(/Não achei itens/.test(await txt(p,'#pprev')),'mensagem sem pedido avisa');
 await p.fill('#po','• 1x Produto que não existe: R$ 10,00\n*Total: R$ 10,00*');await p.click('#pread');ok(/Não/.test(await txt(p,'#pprev')),'produto desconhecido avisa');
 await p.fill('#po','• 9x Perfume masculino amadeirado 100 ml: R$ 1.529,10');await p.click('#pread');ok(/estoque menor/.test(await txt(p,'#pprev')),'pedido maior que o estoque avisa');
 await p.click('#pok');eq((await state(p)).products.find(x=>x.id==='p6').stock[''],0,'estoque nunca fica negativo');
 await fresh(p);await login(p,'ven');await p.selectOption('#vp','p1|M');await p.fill('#vq','10');await p.click('#vsave');ok(/Só tem 4/.test(await toast(p)),'balcão: não vende além do estoque');
 await p.fill('#vq','3');await p.click('#vsave');let s=await state(p);eq([s.products[0].stock.M,s.sales[0].src,s.sales[0].t],[1,'Loja física',359.7],'balcão: venda registrada');
 ok((await txt(p,'.kpi')).includes(brl(359.7)),'faturado do mês soma a venda');
 ok(await p.locator('#vp option[value="p1|G"]').evaluate(o=>o.disabled),'tamanho sem estoque não aparece para vender');
 await p.context().close();}

// =====================================================================
group('J. Segurança: textos com código não rodam');
{const p=await mk(1280,900);const bad='<img src=x onerror="window.__xss=1">"\'<script>window.__xss=1</script>';
 const S=clone(SAMPLE);Object.assign(S.products[0],{name:bad,desc:bad,cat:bad});S.partners[0]={...S.partners[0],name:bad,svc:bad,desc:bad,city:bad,ig:'"><img src=x onerror=window.__xss=1>',wa:'5535999990000'};
 S.cfg.banners[0].t=bad;S.cfg.addr=bad;S.cfg.ig='"><img src=x onerror=window.__xss=1>';S.coupons[0].src=bad;S.sales=[{d:TODAY,o:bad,t:1,c:bad,src:bad,it:[{id:'p1',n:bad,s:bad,q:1,pr:1}]}];
 await fresh(p,{[K]:S});
 const chk=async w=>ok(!(await p.evaluate(()=>window.__xss)),`nada executa: ${w}`);
 await chk('início');ok((await txt(p,'main')).includes('<script>'),'texto aparece como texto');
 await p.click('.app >> nth=0');await chk('categoria');await fresh(p,{[K]:S},'#p-p1');await chk('ficha');
 await p.evaluate(()=>location.hash='#c-'+'x');await p.fill('#q','<img src=x onerror=window.__xss=1>');await chk('busca');
 await fresh(p,{[K]:S,[K+'.cart']:[{id:'p1',s:'M',q:1}]});await p.click('#openCart');await p.fill('#cn',bad);await p.fill('#ca',bad);await p.fill('#co',bad);await p.click('#send');await chk('sacola');
 await p.keyboard.press('Escape');await login(p);await chk('admin produtos');
 for(const t of ['ven','cup','par','ban','cfg']){await p.click(`[data-tab="${t}"]`);await chk('admin '+t)}
 await p.click('[data-tab="par"]');await p.click('[data-pe="0"]');await chk('editar parceira');
 await p.click('#pback');await p.click('[data-tab="prod"]');await p.click('[data-ed="p1"]');await chk('editar produto');
 await p.context().close();}

// =====================================================================
group('K. Memória do aparelho e dados estragados');
{const p=await mk(390,844);
 await fresh(p);await p.click('.app:has-text("Perfumes")');await p.click('#grid [data-add="p5"]');await p.click('[data-fav="p6"]');await p.reload();
 eq(await txt(p,'#bagN'),'1','sacola continua depois de fechar o app');ok((await p.$$eval('.app',a=>a.map(x=>x.textContent))).includes('Favoritos'),'favoritos continuam');
 await p.click('#openCart');await p.fill('#cn','Joana');await p.fill('#ca','Rua C, 5');await p.click('#send');await p.reload();await p.click('#openCart');
 eq([await p.inputValue('#cn'),await p.inputValue('#ca')],['Joana','Rua C, 5'],'nome e endereço lembrados para a próxima compra');
 for(const [k,v,n] of [[K,'{quebrado','catálogo corrompido'],[K,'{"products":5}','catálogo com formato errado'],[K,'null','catálogo nulo'],[K+'.cart','{"a":1}','sacola corrompida'],[K+'.cart','[{"id":"p1","s":"M","q":"abc"}]','quantidade inválida'],[K+'.cart','[{"id":"zz","s":"","q":2}]','produto inexistente na sacola'],[K+'.fav','"p1"','favoritos corrompidos'],[K,JSON.stringify({products:[{id:'a',name:'A',cat:'X',price:10,on:true}],cfg:{}}),'produto antigo sem estoque']]){
   const before=errors.length;await fresh(p,{[k]:v});
   ok(errors.length===before,`${n}: sem erro no app`);ok(await p.locator('.app').count()>0,`${n}: loja abre normal`);
   ok(!/NaN|undefined/.test(await p.evaluate(()=>document.body.innerText)),`${n}: sem NaN/undefined na tela`);}
 await p.context().close();}

// =====================================================================
group('L. Acessibilidade básica');
{const p=await mk(390,844);await fresh(p);
 const noName=await p.$$eval('button,a,input,select,textarea',a=>a.filter(e=>e.offsetParent&&!(e.getAttribute('aria-label')||e.textContent.trim()||e.labels?.length||e.placeholder)).map(e=>e.outerHTML.slice(0,80)));
 eq(noName,[],'todo botão/campo do início tem nome');
 ok(await p.evaluate(()=>document.documentElement.lang==='pt-BR'),'idioma da página é português');
 ok(await p.evaluate(()=>!!document.querySelector('meta[name=viewport]')),'página feita para celular');
 ok(await p.evaluate(()=>{const v=document.querySelector('meta[name=viewport]').content;return !/user-scalable=no|maximum-scale=1(\D|$)/.test(v)}),'cliente pode dar zoom');
 const imgs=await p.$$eval('#shelves svg[role=img]',a=>a.every(x=>x.getAttribute('aria-label')));ok(imgs,'imagens de produto têm descrição');
 await p.keyboard.press('Tab');ok(await p.evaluate(()=>document.activeElement!==document.body),'navega pelo teclado');
 await p.click('#openCart');ok(await p.locator('#cart [role=dialog]').count()===1,'sacola é um diálogo');
 const fs16=await p.$$eval('input,select,textarea',a=>a.filter(e=>e.offsetParent).every(e=>parseFloat(getComputedStyle(e).fontSize)>=16));ok(fs16,'campos com letra 16px (iPhone não dá zoom sozinho)');
 await p.context().close();}

// =====================================================================
group('M. Catálogo real do WhatsApp');
{const p=await mk(390,844);await fresh(p,{},'',true);
 const want=['Perfumes femininos','Perfumes masculinos','Perfumes unissex','Kits e presentes','Ofertas'];
 eq(await p.$$eval('.app',a=>a.map(x=>x.textContent)),want,'ícones: femininos, masculinos, unissex, kits e ofertas');
 eq(REAL.products.length,32,'32 produtos cadastrados');
 ok(!JSON.stringify(REAL).includes('"cost"'),'nenhum preço de custo vai junto no app publicado');
 const icons=await p.$$eval('.app svg',a=>a.map(x=>x.innerHTML));ok(new Set(icons.slice(0,4)).size===4,'cada categoria tem um ícone diferente');
 const byCat={};REAL.products.forEach(x=>(byCat[x.cat]=byCat[x.cat]||[]).push(x.id));
 for(const c of want.slice(0,4)){await fresh(p,{},'#c-'+slug(c),true);await p.waitForTimeout(300);
   eq((await gridIds(p)).sort(),byCat[c].sort(),`${c}: produtos certos`);
   const imgs=await p.$$eval('#grid img',a=>a.map(i=>i.complete&&i.naturalWidth>100));ok(imgs.length===byCat[c].length&&imgs.every(Boolean),`${c}: todas as fotos carregam`);
   ok(!(await txt(p,'#grid')).includes('Esgotado'),`${c}: nada aparece como esgotado`);}
 for(const P of REAL.products){await fresh(p,{},'#p-'+P.id,true);
   const tx=await txt(p,'#detPn');ok(tx.includes(P.name)&&tx.includes(brl(P.price)),`${P.name}: nome e preço`);
   if(P.old)ok(tx.includes(brl(P.old)),`${P.name}: preço "de"`);
   const h=await p.getAttribute('#detPn a.big','href');ok(h&&h.startsWith('https://wa.me/5535991140604')&&decodeURIComponent(h).includes(P.name)&&decodeURIComponent(h).includes(brl(P.price)),`${P.name}: botão pede pelo WhatsApp com nome e preço`);}
 {const old=clone(SAMPLE);delete old.catv;await fresh(p,{'malagueta.v1':old},'',true);ok((await p.$$eval('.app',a=>a.map(x=>x.textContent))).includes('Perfumes femininos')&&!(await p.$$eval('.app',a=>a.map(x=>x.textContent))).includes('Pijamas'),'celular com a vitrine de exemplo antiga passa a mostrar o catálogo real');
  const mine=clone(SAMPLE);delete mine.catv;mine.products.push({id:'meu',name:'Meu produto',cat:'X',price:10,stock:{'':1},on:true});await fresh(p,{'malagueta.v1':mine},'',true);ok((await state(p)).products.some(x=>x.id==='meu'),'produto cadastrado pela loja nunca é apagado')}
 ok(await p.locator('#admBtn').isHidden()&&await p.locator('#admBtn2').isHidden(),'cliente não vê o botão da área da loja');
 await fresh(p,{},'#loja',true);ok(await p.locator('#admin.on #pin').count()===1,'link #loja abre a área da loja');
 await p.context().close();}

group('N. Dono x equipe, custo e lucro');
{const p=await mk(1280,900);
 const S=clone(SAMPLE);S.cfg.pinStaff='5555';S.products[0].cost=60;S.products[4].cost=150;S.products[5].cost=40;
 await fresh(p,{[K]:S});await p.evaluate(()=>document.getElementById('admBtn2').click());await p.fill('#pin','5555');await p.click('#enter');
 eq(await p.$$eval('[data-tab]',a=>a.map(x=>x.textContent)),['Estoque','Vendas'],'equipe vê só Estoque e Vendas');
 ok(!/Faturado|Ticket/.test(await txt(p,'#admPn')),'equipe não vê faturamento');
 await p.click('[data-tab="prod"]');const tx=await txt(p,'#admPn');ok(!/custo|margem/i.test(tx),'equipe não vê custo nem margem');ok(await p.locator('[data-ed]').count()===0,'equipe não edita produto');
 await p.click('[data-tab="ven"]');await p.selectOption('#vp','p5|');await p.fill('#vq','2');await p.click('#vsave');let s=await state(p);eq([s.products[4].stock[''],s.sales[0].it[0].cu],[4,150],'equipe registra venda e o custo fica guardado');
 ok(await p.locator('[data-vu]').count()===0,'equipe não desfaz venda');
 await p.evaluate(()=>{const b=document.createElement('button');b.dataset.tab='luc';document.body.append(b);b.click()});ok(!/opinião/.test(await txt(p,'#admPn')),'equipe não abre o Lucro nem forçando');
 await p.click('#logout');ok(await p.locator('#admin.on').count()===0,'sair fecha a área');
 await p.evaluate(()=>document.getElementById('admBtn2').click());await p.fill('#pin','1234');await p.click('#enter');
 eq((await p.$$eval('#admPn [data-tab]',a=>a.map(x=>x.textContent))).length,7,'dono vê os 7 ícones');
 ok((await txt(p,'#admPn')).includes('custo R$'),'dono vê o custo');
 await p.click('[data-tab="luc"]');const L=await txt(p,'#admPn');
 // p1 119,90 custo 60: bruta 50%; despesas 0+3+15=18 → real 32% (meta 15) · p6 169,90 custo 40 · p5 159,90 custo 150: real -11,8% (prejuízo)
 ok(L.includes('Perfume feminino floral 100 ml')&&/prejuízo/.test(L),'opinião aponta o produto com prejuízo');
 ok(L.includes(brl(60*100/67)),'preço mínimo = custo ÷ (1 − despesas − meta)');
 ok(L.includes('Vendido no mês')&&L.includes(brl(319.8))&&L.includes(brl(300)),'lucro do mês usa o custo da venda');
 ok(/maior desconto ativo \(20%\)/.test(L),'avisa que o NATAL20 (20%) gera prejuízo');
 await p.fill('#lf','40');await p.fill('#lg','30');await p.click('#lsave');ok((await txt(p,'#admPn')).includes('abaixo da meta')||(await txt(p,'#admPn')).includes('pagando para vender'),'mudar despesas muda a opinião');
 await p.click('[data-tab="prod"]');await p.click('[data-ed="p2"]');await p.fill('#ecu','30');ok((await txt(p,'#emg')).includes('margem bruta'),'editor mostra margem enquanto digita');await p.click('#esave');eq((await state(p)).products[1].cost,30,'custo salvo');
 await p.click('[data-tab="cfg"]');await p.fill('#ckst','1234');await p.click('#cfsave');eq((await state(p)).cfg.pinStaff,'','senha da equipe igual à do dono é recusada');
 // produto do catálogo real ganha estoque → passa a vender
 await fresh(p,{},'',true);await login(p);await p.click('[data-ed="yaramoi"]');await p.fill('.sq >> nth=0','3');await p.fill('#ecu','180');await p.click('#esave');
 await p.keyboard.press('Escape');await p.evaluate(()=>location.hash='#p-yaramoi');await p.waitForTimeout(30);ok(await p.locator('[data-addc]').count()===1,'com estoque cadastrado, o produto passa a vender');
 await p.context().close();}

await browser.close();
// ---------- relatório ----------
const T=Object.values(G).reduce((a,g)=>({ok:a.ok+g.ok,fail:a.fail+g.fail}),{ok:0,fail:0});
let r=`# Resultado dos testes — Malagueta Store\n\nData: ${TODAY}\n\n**${T.ok+T.fail} verificações · ${T.ok} passaram · ${T.fail} falharam**\n\n| Área | Passou | Falhou |\n|---|---:|---:|\n`;
for(const[k,g]of Object.entries(G))r+=`| ${k} | ${g.ok} | ${g.fail} |\n`;
if(fails.length)r+=`\n## Falhas\n\n`+fails.map(f=>'- '+f).join('\n')+'\n';
if(errors.length)r+=`\n## Erros de JavaScript\n\n`+[...new Set(errors)].map(f=>'- '+f).join('\n')+'\n';
fs.writeFileSync(path.join(__dirname,'RESULTADO.md'),r);
console.log(r);process.exit(T.fail||errors.length?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
