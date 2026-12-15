/**
 * 每位执行者只运行自己的采集项，例如 node tools/capture.mjs "$R/jobs/FED" --only FED。
 * 只收集待核对证据，不写基线或看板。先运行 ego-browser skill 并核对本机指令。
 * 采集后复用清单中的 space、page 补核，最后单独按 Ego 指令结束 TaskSpace。
 * node tools/capture.mjs --check 只读本地配置并检查脚本，不启动浏览器。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, resolve, basename, dirname, sep } from 'node:path';

import { fileURLToPath } from 'node:url';

const base = JSON.parse(readFileSync(new URL('../config/products.json', import.meta.url),'utf8'));
const domains = { MERACH:'merachfit.com', FED:'www.fedfitness.com', Mikolo:'gym-mikolo.com', Major:'www.majorfitness.com' };
// 配重单机必须从干净商品页经原生单选控件选中，不能按默认挂片版采集。
const stackSkus = { MERACH:'50711497048239', FED:'53982942167329' };
const products = base.products.map(({id, url, sku, spec, before, action}) => {
  const link = new URL(url);
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(id) || link.protocol!=='https:' || link.username || link.password || link.port ||
      link.search || link.hash || !link.hostname.includes('.') || !sku || !spec || !action)
    throw Error('商品清单异常，请核对首轮来源');
  return {id, url, sku, spec, before, action, preset:domains[id]===link.hostname};
});
if (new Set(products.map(p => p.id)).size !== products.length || products.length !== 4) throw Error('应有四个不同的商品');
const [arg,flag,selected,...extra] = process.argv.slice(2), check = arg === '--check';
const batch=products.filter(p=>p.id===selected);
if (!arg || (flag && (flag!=='--only' || !selected || !batch.length)) || extra.length || (!check && !flag))
  throw Error('用法：node tools/capture.mjs <全新绝对目录> --only <商品id> 或 --check [--only <商品id>]');
const assigned=flag?batch:products;
// 只检查任务入口的主机名，包含渠道子域、地区站与常见短链。官网正文、路径和变体参数不参与匹配。
const channelHost=/(^|\.)(?:(?:amazon|amzn|walmart|walmrt)\.(?:(?:co|com)\.)?(?:com|asia|[a-z]{2})|a\.co|walm\.art|wmt\.co|wmt\.us)$/i;
for (const p of assigned) {
  const host=new URL(p.url).hostname.replace(/\.+$/,'');
  if(channelHost.test(host))
    throw Error(p.id+' 的目标是 Amazon 或 Walmart 渠道，请由用户手动使用截图工具截图，不启动官网采集');
  if(p.id==='Mikolo' && p.preset && (p.sku!=='50557764829482'||p.before!=='Machine Only'||p.action!=='Machine with Upgraded Weight Stacks'))
    throw Error('Mikolo 只核对黑色单机和升级配重套餐，请检查主表单与控件配置');
  if(Object.hasOwn(stackSkus,p.id) && (!p.preset || p.sku!==stackSkus[p.id]))
    throw Error(p.id+' 配重单机站点或变体与已核对的选项不符，停止采集');
}
if (!check && !isAbsolute(arg)) throw Error('请提供全新运行目录的绝对路径');
const root = resolve(arg);
if (!check && basename(root)!==selected) throw Error('工作目录末级须与分工商品 ID 相同');
if (!check) {
  const parent = realpathSync(dirname(root));
  const repo = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
  if (parent===repo || parent.startsWith(repo+sep)) throw Error('原始证据须放在项目目录外');
}
const job = 'const runWorker = ' + collect.toString() + ';\nawait runWorker(' + JSON.stringify({products:assigned, root}) + ');';
const syntax = spawnSync(process.execPath, ['--input-type=module','--check'], {input:job, encoding:'utf8'});
if (syntax.status !== 0) throw Error(syntax.stderr || '脚本校验失败');
if (check) {
  console.log('本地校验通过，2 个视口，未访问网页。商品',assigned.map(p=>p.id).join(' / '));
} else {
  mkdirSync(root, {recursive:false}); // 避免重复运行覆盖旧证据
  const run = spawnSync('ego-browser', ['nodejs'], {input:job,stdio:['pipe','inherit','inherit']});
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
}

async function collect({products, root}) {
  const task = await taskSpace('PDP '+products[0].id+' '+root.split('/').slice(-3,-2).join('')+' '+Date.now());
  const page = task.page('p1');
  const fs = await import('node:fs/promises');
  const {createHash} = await import('node:crypto');
  const now = () => new Date(Date.now()+8*3600_000).toISOString().replace('Z','+08:00');
  const manifest = {space:task.spaceId,page:page.label,source:'Ego Lite',zone:'Asia/Shanghai',start:now(),status:'采集中',captures:[]};
  const save = async () => {
    await fs.writeFile(root+'/采集清单.tmp',JSON.stringify(manifest,null,2)+'\n');
    await fs.rename(root+'/采集清单.tmp',root+'/采集清单.json');
  };
  console.log('请保留当前空间供补拍', {space:manifest.space,page:manifest.page});
  await save();
  const measure = () => page.evaluate(() => ({
    url:location.href, title:document.title, scrollY,
    inner:[innerWidth,innerHeight],
    client:[document.documentElement.clientWidth,document.documentElement.clientHeight],
    visual:window.visualViewport ? [visualViewport.width,visualViewport.height] : null,
    height:document.documentElement.scrollHeight
  }));
  const settle = () => page.evaluate(async () => {
    let stable=0, previous='';
    for(let i=0; i<16 && stable<3; ++i) {
      await new Promise(r=>setTimeout(r,180));
      const current=[scrollY,document.documentElement.scrollHeight,document.images.length,
        [...document.images].filter(x=>!x.complete && x.getBoundingClientRect().top<innerHeight && x.getBoundingClientRect().bottom>0).length].join('/');
      stable=current===previous ? stable+1 : 0;
      previous=current;
    }
  });
  function samePdp(actual,expected) {
    const a=new URL(actual), b=new URL(expected);
    return a.origin===b.origin && decodeURI(a.pathname)===decodeURI(b.pathname);
  }
  // 只读页面已渲染的单选项、购买表单与主价。禁止直写 URL、表单值或选中状态。
  function readStack({id,sku}) {
    const fed=id==='FED';
    const option=fed?'SH1 Pro - Weight Stacks & Plate Loaded':'ELITE With Dual 145lbs Weight Stacks';
    const labels=fed?'main .variant_selects_info_box_btn label[for$="__main-1-1"]':'label.block-swatch';
    const priceSelector=fed
      ? 'main [id^="ProductInfo-"] [id^="price-"] .price__regular .price-item--regular'
      : 'main .new-price-container .current-price';
    const all=(selector,root=document)=>[...root.querySelectorAll(selector)];
    const visible=el=>{
      const r=el.getBoundingClientRect();
      return r.width>0 && r.height>0 && el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    };
    const atCenter=el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    };
    const center=el=>{const r=el.getBoundingClientRect();return r.top+r.height/2;};
    const text=el=>(el?.innerText||'').replace(/\s+/g,' ').trim();
    const body=document.body?.innerText||'';
    const country=window.Shopify?.country, currency=window.Shopify?.currency?.active;
    const guest=!/\b(log\s?out|sign\s?out)\b/i.test(body) &&
      (/\b(log\s?in|sign\s?in)\b/i.test(body) ||
       all('a[href*="/account/login"],a[href*="/customer_authentication/redirect"]').some(visible));
    const variants=new URL(location.href).searchParams.getAll('variant');
    const state={url:location.href,country,currency,guest,variant:variants.length===1?variants[0]:null};
    if(country!=='US'||currency!=='USD'||!guest) return {...state,problem:'未确认美国站、USD 或访客状态'};
    const labelText=el=>text(fed?el.querySelector('.label_variant_value'):el);
    const matches=all(labels).filter(el=>visible(el)&&labelText(el)===option);
    if(matches.length!==1) return {...state,problem:'目标配重规格标签不可见或不唯一'};
    const label=matches[0], input=label.control;
    if(input?.type!=='radio'||input.matches(':disabled,[aria-disabled=true]')||
        label.closest('a,button,[role=link],[aria-disabled=true],[formaction]')||
        label.querySelector('a,button,[role=link],[formaction]')||!label.htmlFor||
        (fed?(input.value!==option||input.dataset.optionValueId!=='8852486619425'):input.value!=='7616105185455'))
      return {...state,problem:'单选控件类型、选项值或可操作性不符'};
    const selector=labels+'[for="'+CSS.escape(label.htmlFor)+'"]';
    if(all(selector).length!==1) return {...state,problem:'单选控件关联不唯一'};
    // 排除吸顶栏、悬浮购买条以及其他商品的购买表单。
    const primary=el=>{
      for(let p=el;p&&p.tagName!=='MAIN';p=p.parentElement){
        const position=getComputedStyle(p).position;
        if(position==='fixed'||(position==='sticky'&&!p.contains(label))||
           p.matches('sticky-atc,sticky-add-to-cart,product-card,product-recommendations,[class*="sticky" i]:not(:has(label))')) return false;
      }
      return true;
    };
    const forms='form[action*="/cart/add"] [name=id]';
    let inputs=all('main form[action*="/cart/add"] input[name=id]');
    if(!fed) {
      const candidates=all(forms).filter(primary);
      const linked=candidates.filter(e=>e.form && e.form===input.form);
      if(linked.length) inputs=linked;
      else {
        inputs=[];
        for(let p=label.parentElement;p&&!inputs.length;p=p.parentElement)
          inputs=candidates.filter(e=>p.contains(e));
      }
    }
    const formIds=inputs.map(e=>e.value);
    const prices=all(priceSelector).filter(el=>visible(el)&&primary(el));
    const price=prices.length===1?prices[0]:null;
    const amounts=text(price).match(/\$\s*[\d,]+\.\d{2}/g)||[];
    const checked=input.checked && (!fed || input.matches('main input[type=radio]:checked'));
    const current=fed?[]:all('[data-option-selected-value="1"]').filter(el=>visible(el)&&primary(el)).map(text);
    const selected=checked && current.every(x=>x===option) && state.variant===sku &&
      formIds.length>=(fed?2:1) && formIds.every(v=>v===sku);
    return {...state,option:labelText(label),optionId:fed?input.dataset.optionValueId:input.value,
      checked,selected,formIds,current,selector,center:center(label),uncovered:atCenter(label),
      price:amounts.length===1?amounts[0]:null,priceCenter:price?center(price):null,
      priceVisible:!!price&&atCenter(price)};
  }
  function readMikolo() {
    const visible=n=>n && n.getClientRects().length && getComputedStyle(n).visibility!=='hidden';
    const clean=n=>(n?.innerText||'').trim().replace(/\s+/g,' ');
    const pickers=[...document.querySelectorAll('main .product-info variant-picker[update-url]')].filter(p=>visible(p)&&p.querySelector('input[type=radio][value="Machine Only"]'));
    if(pickers.length!==1)return null;
    const picker=pickers[0], info=picker.closest('.product-info');
    const options=[...picker.querySelectorAll('input[type=radio]')];
    const radio=options.find(e=>e.value==='Machine Only');
    const form=radio.form;
    if(!form||form.getAttribute('id')!==picker.getAttribute('form')||!info.contains(form)||!form.querySelector('button[name=add],button[type=submit]'))return null;
    const group=options.filter(e=>e.name===radio.name && e.form===form);
    const active=group.find(e=>e.checked);
    const color=options.find(e=>e.name!==radio.name && e.checked && e.form===form);
    const money=[...info.querySelectorAll('price-list sale-price')].filter(visible);
    if(money.length!==1 || !active || !color)return null;
    const price=money[0], priceBox=price.getBoundingClientRect();
    const pack=radio.closest('fieldset').getBoundingClientRect();
    const option=(value)=>{
      const r=group.filter(e=>e.value===value);
      if(r.length!==1||r[0].disabled||r[0].labels.length!==1)return null;
      const l=r[0].labels[0],b=l.getBoundingClientRect();
      if(!visible(l)||!l.htmlFor||!/^[-_a-z0-9]+$/i.test(l.htmlFor)||l.closest('a,button,[role=link],[onclick]'))return null;
      return {selector:'main .product-info variant-picker[update-url] label[for="'+l.htmlFor+'"]',
        clear:l.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))};
    };
    const query=new URL(location.href).searchParams.get('variant');
    const sku=form.querySelector('input[name=id]')?.value;
    return {sku,query,color:color.value,pack:active.value,
      title:clean(document.querySelector('main h1')),price:clean(price).match(/\$[\d,]+\.\d{2}/)?.[0],
      text:clean(active.closest('fieldset')).slice(0,90),quantity:info.querySelector('input[name=quantity]')?.value,
      top:Math.round(priceBox.top),bottom:Math.round(pack.bottom),center:(priceBox.top+pack.bottom)/2,
      base:option('Machine Only'),upgrade:option('Machine with Upgraded Weight Stacks'),
      country:window.Shopify?.country,currency:window.Shopify?.currency?.active};
  }
  const offerKeys = {
    MERACH:'bundle|free christmas|tiered savings|spend .*save',
    FED:'copy code|early access|% off|use code',
    Mikolo:'auto.applied|% off|christmas sale',
    Major:'mystery box|reward points|save \\$|% off'
  };
  const expectedLabel = {
    MERACH:/^spec$/i, FED:/^view included products\s*[·•:–-]?\s*3 items?$/i,
    Major:/^package designer$/i
  };
  // 仅使用页面当前公开文字提供定位线索，禁止脚本推算选中变体或成交价。
  const copy = () => page.evaluate(() => {
    const body=document.body?.innerText || '';
    const variants=[...document.querySelectorAll('form[action*="/cart/add"] [name=id]')]
      .map(e=>e.value).filter(x=>/^\d+$/.test(x)).slice(0,20);
    return {
      country:window.Shopify?.country || null, currency:window.Shopify?.currency?.active || null,
      variantQuery:new URL(location.href).searchParams.get('variant'), variants,
      loginHints:body.split('\n').filter(x=>/\b(log ?in|sign ?in|log ?out|sign ?out)\b/i.test(x)).slice(0,5).map(x=>x.slice(0,100)),
      body:body.slice(0,75000)
    };
  });
  const blocker = () => page.evaluate(() => {
    const visible=e=>e.getClientRects().length && getComputedStyle(e).visibility!=='hidden';
    const dialog=[...document.querySelectorAll('dialog[open],[aria-modal=true],[role=dialog]')].find(e=>{
      const r=e.getBoundingClientRect();
      return visible(e) && e.getAttribute('aria-hidden')!=='true' && getComputedStyle(e).opacity!=='0' &&
        r.right>0 && r.left<innerWidth && r.bottom>0 && r.top<innerHeight;
    });
    const responseStatus=performance.getEntriesByType('navigation')[0]?.responseStatus;
    if ([401,403,429].includes(responseStatus)) return '访问受限';
    const msg=(document.title+'\n'+(dialog?.innerText||document.body?.innerText||'').slice(0,600));
    if (/too many requests|rate limit exceeded|access denied|temporarily blocked|request blocked|访问受限|操作频繁/i.test(msg)) return '访问受限';
    if (/verify (you are|you.re|that you are) (a )?human|captcha|human verification|security verification|just a moment\.\.\./i.test(msg)) return '人工验证';
    if (dialog && /discount|subscribe|exclusive offer|enter your email|spin to win|join .*texts|\d+% off/i.test(dialog.innerText)) return '促销弹窗';
    if (dialog) return '可见弹窗，需检查遮挡';
    return '';
  });
  // 只点击匹配唯一、未处于选中状态、无跳转或提交行为的公开展示控件。
  function control({source,id}) {
    const rx=new RegExp(source,'i');
    const query=id==='MERACH'?'button.pd-tabs__tab[role=tab][data-pd-tab="2"]':
      id==='FED'?'main button[type=button]':'button, [role=button], [role=tab], summary';
    const nodes=[...document.querySelectorAll(query)].filter(n=>{
      const text=(n.innerText||'').trim().replace(/\s+/g,' ');
      const r=n.getBoundingClientRect();
      const label=n.getAttribute('aria-label');
      const labelMatches=!label||rx.test(label)||(id==='FED'&&/^view included products$/i.test(label));
      return rx.test(text) && labelMatches && !n.matches(':disabled,[aria-disabled=true],[aria-selected=true],[aria-expanded=true]') &&
        !n.closest('a,form,[form],[formaction],[role=link],[contenteditable=true]') && !n.hasAttribute('href') &&
        r.width>0 && r.height>0 && getComputedStyle(n).visibility==='visible' &&
        !/add.to.cart|checkout|buy.now|payment|subscribe|sign.in|login|submit|confirm/i.test([n.id,n.className,n.getAttribute('onclick')].join(' '));
    });
    if(nodes.length!==1) return null;
    const node=nodes[0];
    const rect=node.getBoundingClientRect();
    const visible=node.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
    // 直接使用已复核的文字，避免按坐标误点弹出层。
    const text=node.innerText.trim().replace(/\s+/g,' ');
    const selector=id==='MERACH'?'loc=role:tab[name="SPEC"]':
      (id==='FED'?query:node.tagName.toLowerCase())+':text-is("'+text+'")';
    return {text,visible,center:rect.top+rect.height/2,selector};
  }

  for(const viewport of [[390,844],[1440,900]]) for(const product of products) {
    const [width,height]=viewport;
    const dir='证据/'+product.id+'/'+viewport.join('x')+'/';
    const row={product:product.id,viewport,expected:product,final_url:null,images:{},shots:[],warnings:[],text:{},status:'待核对'};
    manifest.captures.push(row);
    const warn=message=>{if(!row.warnings.includes(message))row.warnings.push(message);};
    const valid=m=>m.client[0]===width && m.client[1]===height;
    const stacked=product.id==='MERACH'||product.id==='FED';
    let verified=false;
    const inspect=async()=>{
      const s=await page.evaluate(readStack,product);
      if(!samePdp(s.url,product.url)) throw Error('配重规格核对时商品页改变');
      return s;
    };
    const confirm=async(name='')=>{
      const s=await inspect();
      if(!s.selected||!s.price||s.price!==row.selection?.price||(name==='价格'&&!s.priceVisible)){
        row.lastCheck=s;
        throw Error(s.problem||'配重单机规格、主价或价格区可见性未通过复核，停止该项');
      }
      return s;
    };
    const shot=async(name,fullPage=false)=>{
      const before=await measure();
      if(!samePdp(before.url,product.url)) throw Error('最终页面与目标不符');
      if(stacked) before.selection=await confirm(name);
      const file=dir+String(row.shots.length+1).padStart(2,'0')+'-'+name+'.png';
      const at=now();
      await page.screenshot({path:root+'/'+file,fullPage});
      const after=await measure();
      if(stacked) after.selection=await confirm(name);
      // FED 在自然滚动时会更新锚点。查询参数（尤其 variant）仍须一致。
      const documentUrl=url=>stacked?url.split('#')[0]:url;
      if(!valid(before)||!valid(after)||documentUrl(before.url)!==documentUrl(after.url))
        throw Error('视口或 URL 改变，重新核对');
      const bytes=await fs.readFile(root+'/'+file);
      if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a') throw Error('截图格式异常');
      row.shots.push({name,file,at,before,after,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
      row.images[name]=file;
      await save();
    };
    const text=async name=>{
      if(stacked&&verified) await confirm();
      const {body,...signals}=await copy();
      const file=dir+name+'.txt';
      await fs.writeFile(root+'/'+file,body,{flag:'wx'});
      row.text[name]=file;
      row[name+'信号']=signals;
      return signals;
    };
    const stopOnBlocker=async()=>{
      const reason=await blocker();
      if(reason==='人工验证' || reason==='访问受限') {
        row.warnings.push(reason);
        manifest.status='本站停止 · '+reason;
        manifest.end=now();
        await save();
        return 'stop';
      }
      if(reason) warn(reason);
      return reason;
    };
    // 每个操作先确认上一步完成。最短间隔控制工作负载，页面未稳定时继续等待。
    const waitReady=async()=>{
      await page.waitForTimeout(800);
      await settle();
    };
    const guard=async()=>{
      const state=await stopOnBlocker();
      if(state==='stop') throw Error('SITE_STOP');
      if(state) throw Error('有遮挡，未继续操作');
      if(stacked&&verified) await confirm();
    };
    const wheelTo=async find=>{
      for(let step=0; step<42; step++){
        await guard();
        const center=await find();
        if(!Number.isFinite(center)) return false;
        const delta=center-height/2;
        if(Math.abs(delta)<height*.23) return true;
        const before=(await measure()).scrollY;
        await page.mouse.wheel(0,Math.sign(delta)*Math.round(Math.min(Math.abs(delta),height*.8)),{label:'滚动 查看 商品信息'});
        await waitReady();
        if((await measure()).scrollY===before)return center>0 && center<height;
      }
      return false;
    };
    // Only the Package radios bound to this product's main form may be toggled.
    const mikolo=product.id==='Mikolo' && product.preset;
    const packageState=async(upgraded,requireQuery=false)=>{
      await guard();
      const s=await page.evaluate(readMikolo);
      const wanted=upgraded?'50872900223274':product.sku;
      if(!s || !samePdp(await page.url(),product.url) || !/ANUBIS.*2\.0 Ultimate/i.test(s.title) ||
         s.country!=='US' || s.currency!=='USD' || s.color!=='Black' || s.quantity!=='1' ||
         s.pack!==(upgraded?product.action:product.before) || s.sku!==wanted ||
         ((requireQuery||s.query!==null)&&s.query!==wanted) || !s.price) {
        row.lastCheck=s;
        throw Error('Mikolo 主购买区、套餐、数量、SKU 或标价未核实，不能用推荐配件替代');
      }
      return s;
    };
    const capturePackage=async()=>{
      const show=async(upgraded,requireQuery)=>{
        for(let step=0;step<5;step++){
          const s=await packageState(upgraded,requireQuery);
          const shift=s.top-(width===390?132:196);
          if(Math.abs(shift)<=8)break;
          await page.mouse.move(Math.round(width*.5),Math.round(height*.55),{label:'定位 购买 选项'});
          await page.mouse.wheel(0,Math.round(Math.sign(shift)*Math.min(Math.abs(shift),height*.8)),{label:'查看 价格 和套餐'});
          await waitReady();
        }
        const s=await packageState(upgraded,requireQuery);
        if(s.top<80 || s.bottom>height-36 || !s.base?.clear || !s.upgrade?.clear)
          throw Error('主价和套餐未同屏或控件被遮挡，请补拍购买区');
        return s;
      };
      const capture=async(name,upgraded,requireQuery)=>{
        const state=await show(upgraded,requireQuery);
        await shot(name);
        const check=await packageState(upgraded,requireQuery);
        if(state.price!==check.price || !check.base?.clear || !check.upgrade?.clear){
          delete row.images[name];
          throw Error('截图时套餐或价格不稳定，请复核');
        }
        return state;
      };
      const change=async(upgrade)=>{
        const s=await show(!upgrade,!upgrade);
        const target=upgrade?s.upgrade:s.base;
        await page.click(target.selector,{label:upgrade?'选中 升级配重 套餐':'恢复 黑色 单机',timeout:3500});
        await waitReady();
        await guard();
        return packageState(upgrade,true);
      };
      const proof=row.purchase={};
      proof.before=await capture('交互前',false,false);
      if(proof.before.price!==row.selection.price)throw Error('单机标价与首屏不一致，需复核');
      await change(true);
      proof.after=await capture('交互后',true,true);
      await text('交互后');
      await change(false);
      proof.restored=await capture('还原单机',false,true);
      if(proof.restored.price!==proof.before.price)throw Error('恢复单机后价格不一致，请复核');
      proof.verified=true;
      warn('请逐图核对购买区主价、套餐与还原结果。升级套餐不得进入单机比价');
    };
    const handleOverlay=async name=>{
      const reason=await stopOnBlocker();
      if(!reason || reason==='stop') return reason;
      if(!stacked||verified) await shot(name);
      else warn('选中配重单机前的弹窗未作为该规格证据');
      if(reason!=='促销弹窗') return reason;
      // 仅针对已识别的优惠订阅提示尝试一次 Escape，不填写表单或点击同意。
      await page.waitForTimeout(800);
      await page.keyboard.press('Escape');
      await waitReady();
      return stopOnBlocker();
    };
    const selectStack=async()=>{
      await guard();
      row.optionClicked=false;
      let initial=await inspect();
      if(initial.problem) throw Error(initial.problem);
      if(!initial.checked){
        await page.mouse.move(Math.round(width*.5),Math.round(height*.56),{label:'定位 规格 选项区'});
        const aligned=await wheelTo(async()=>(await inspect()).center);
        await waitReady();
        await guard();
        initial=await inspect();
        if(!aligned||initial.problem||!initial.uncovered)
          throw Error(initial.problem||'配重单选标签被遮挡或不在视口内');
        if(!initial.checked){
          await page.click(initial.selector,{label:'选择 配重 单机版',timeout:2500});
          row.optionClicked=true;
        }
      }
      // 选项、主表单、URL 和主价可能异步更新。连续两次读数一致才采集。
      let previous=null;
      for(let attempt=0;attempt<7;attempt++){
        await waitReady();
        await guard();
        const s=await inspect();
        const ready=s.selected&&s.price&&(!row.optionClicked||!initial.price||s.price!==initial.price);
        if(ready&&previous===s.price){
          delete row.lastCheck;
          row.selection=s;
          row.final_url=s.url;
          verified=true;
          await page.keyboard.press('Home');
          await waitReady();
          await guard();
          const first=await measure();
          if(!valid(first)||first.scrollY!==0) throw Error('未回到页顶或视口不符，首屏缺失');
          return;
        }
        previous=ready?s.price:null;
        row.lastCheck=s;
      }
      throw Error(row.lastCheck.problem||'配重选项、主表单、URL 或主价未同步，禁止回落到旧规格');
    };
    try {
      await fs.mkdir(root+'/'+dir,{recursive:true});
      await page.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width===390});
      // 保持桌面布局宽度与截图宽度一致，仍使用滚轮浏览。
      await page.cdp('Emulation.setScrollbarsHidden',{hidden:true});
      if (manifest.captures.length>1) await page.waitForTimeout(2500);
      await page.goto(product.url,{waitUntil:'domcontentloaded',timeout:35000});
      row.final_url=await page.url();
      if(!samePdp(row.final_url,product.url)) { warn('页面跳转，未核对');continue; }
      await page.waitForFunction(()=>(
        document.querySelector('h1') && /\$\s*\d/.test(document.body.innerText)
      ) || /captcha|just a moment|human verification/i.test(document.title),undefined,{timeout:8000})
        .catch(e=>{if(!/timeout|timed out/i.test(String(e))) throw e;warn('首屏标题或价格未及时加载');});
      await waitReady();
      const gate=await handleOverlay('首次弹窗');
      if(gate==='stop') return;
      if(gate) {if(stacked) throw Error('遮挡未消除，未选择配重规格');await text('遮挡');continue;}
      if(stacked){
        if(row.warnings.includes('首屏标题或价格未及时加载')) throw Error('商品页未就绪，未选择配重规格');
        await selectStack();
      }
      if(mikolo)row.selection=await packageState(false);
      const signals=await text('默认');
      await shot('首屏');
      if((signals.country && signals.country!=='US') || (signals.currency && signals.currency!=='USD') ||
         signals.loginHints.some(line=>/\b(log ?out|sign ?out)\b/i.test(line)) ||
         (signals.variantQuery && signals.variantQuery!==product.sku)) {
        warn('市场、币种、账户或规格可能不符，停止该项'); continue;
      }
      // 浏览器滚轮触发懒加载；在页面停住、遮挡或抵达页尾时结束。
      await page.mouse.move(Math.round(width*.5),Math.round(height*.56),{label:'定位 商品 内容区'});
      for(let step=0;step<40;step++){
        const blocked=await stopOnBlocker();
        if(blocked==='stop')return;
        if(blocked)break;
        if(stacked) await confirm();
        const pos=await measure();
        if(pos.scrollY+height>=pos.height-2)break;
        await page.mouse.wheel(0,Math.round(height*.84),{label:'依次 查看 页面模块'});
        await waitReady();
        if((await measure()).scrollY===pos.scrollY)break;
      }
      const overlay=await handleOverlay('滚动弹窗');
      if(overlay==='stop') return;
      if(overlay) continue;
      await guard();
      await page.keyboard.press('Home');
      await waitReady();
      await guard();
      await shot('全页',true);
      await text('滚动后');
      for (const [name,pattern] of [['价格','\\$\\s*\\d[0-9,]{3,}\\.\\d{2}'],['促销',offerKeys[product.id]||'% off|copy code|auto.applied']]) {
        const found=stacked&&name==='价格'
          ? await wheelTo(async()=>(await confirm()).priceCenter)
          : await wheelTo(()=>page.evaluate(pattern=>{
          const rx=new RegExp(pattern,'i');
          const targets=[...document.querySelectorAll('main *,[role=main] *')].filter(n=>{
            if(n.children.length>5 || !n.textContent || n.textContent.length>180 || !rx.test(n.textContent.trim()))return false;
            const r=n.getBoundingClientRect();
            return r.width>0 && r.height>0 && r.height<innerHeight*.65 && getComputedStyle(n).visibility==='visible' && !n.closest('nav,footer,header,aside');
          });
          if(!targets.length) return null;
          const box=targets[0].getBoundingClientRect();return box.top+box.height/2;
        },pattern));
        if(found) {await waitReady(); await guard(); await shot(name);}
        else if(stacked&&name==='价格') throw Error('未能定位配重单机主价，不使用悬浮栏或套餐价格');
        else warn(name+'区未定位，请补图');
      }
      if(mikolo){await capturePackage();continue;}
      if (!product.preset || !expectedLabel[product.id]) {warn('自定义商品需在同一空间人工核对控件并补拍');continue;}
      const options={source:expectedLabel[product.id].source,id:product.id};
      const aligned=await wheelTo(async()=>(await page.evaluate(control,options))?.center);
      const target=aligned && await page.evaluate(control,options);
      if(!target) {warn('未找到唯一安全展示控件，请手动补拍 '+product.action);continue;}
      await waitReady();
      await guard();
      await shot('交互前');
      const gate2=await stopOnBlocker();
      if(gate2==='stop') return;
      if(gate2) continue;
      await page.waitForTimeout(800);
      await guard();
      const checked=await page.evaluate(control,options);
      if(!checked?.visible || checked.selector!==target.selector || !samePdp(await page.url(),product.url)) {
        warn('入口被遮挡或发生变化，请人工补核');continue;
      }
      await page.click(checked.selector,{label:'查看 商品配置 详情',timeout:2500});
      await waitReady();
      if((await stopOnBlocker())==='stop')return;
      await shot('交互后');
      await text('交互后');
      warn('请对照前后图确认控件响应及状态');
    } catch(e) {
      const msg=String(e.message||e).slice(0,500);
      if(stacked || mikolo) row.status='缺项，待复核';
      if(msg==='SITE_STOP') return;
      warn(msg);
      if(/\b(401|403|429)\b|captcha|too many requests|access denied/i.test(msg)) {
        manifest.status='本站停止 · 访问受限';manifest.end=now();return;
      }
      // 浏览器接管、权限或不可继续的空间错误必须停止。其他站点可独立处理。
      if(/ownership|inactive|unassigned|user.*control|taken.*over|permission|space.*closed|EGO_(SPACE|USER|TASK|CONTROL)|hand.?off/i.test(msg)) {
        manifest.status='暂停，需核对控制权'; throw e;
      }
    } finally {
      await save();
      console.log(row.product,viewport.join('x'),Object.keys(row.images),row.warnings);
    }
  }
  manifest.end=now();
  manifest.status='待核对';
  await save();
  console.log('核对文件',root+'/采集清单.json','请在当前空间补核，勿将待核对数据直接发布。');
}
