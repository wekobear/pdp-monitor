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
  const offerKeys = {
    MERACH:'bundle|free christmas|tiered savings|spend .*save',
    FED:'copy code|early access|% off|use code',
    Mikolo:'auto.applied|% off|christmas sale',
    Major:'mystery box|reward points|save \\$|% off'
  };
  const expectedLabel = {
    MERACH:/^spec$/i, FED:/^(view included products(\s*[·•:–-]?\s*3 items?)?|3 items?)$/i,
    Mikolo:/^product overview$/i, Major:/^package designer$/i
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
  function control({source}) {
    const rx=new RegExp(source,'i');
    const nodes=[...document.querySelectorAll('button, [role=button], [role=tab], summary')].filter(n=>{
      const text=(n.innerText||'').trim().replace(/\s+/g,' ');
      const r=n.getBoundingClientRect();
      const label=n.getAttribute('aria-label');
      if (/^3 items?$/i.test(text) && !/SH1 Strength Training Package/i.test(n.parentElement?.parentElement?.innerText||'')) return false;
      return rx.test(text) && (!label||rx.test(label)) && !n.matches(':disabled,[aria-disabled=true],[aria-selected=true],[aria-expanded=true]') &&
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
    return {text,visible,center:rect.top+rect.height/2,selector:node.tagName.toLowerCase()+':text-is("'+text+'")'};
  }

  for(const viewport of [[390,844],[1440,900]]) for(const product of products) {
    const [width,height]=viewport;
    const dir='证据/'+product.id+'/'+viewport.join('x')+'/';
    const row={product:product.id,viewport,expected:product,final_url:null,images:{},shots:[],warnings:[],text:{},status:'待核对'};
    manifest.captures.push(row);
    const warn=message=>{if(!row.warnings.includes(message))row.warnings.push(message);};
    const valid=m=>m.client[0]===width && m.client[1]===height;
    const shot=async(name,fullPage=false)=>{
      const before=await measure();
      if(!samePdp(before.url,product.url)) throw Error('最终页面与目标不符');
      const file=dir+String(row.shots.length+1).padStart(2,'0')+'-'+name+'.png';
      const at=now();
      await page.screenshot({path:root+'/'+file,fullPage});
      const after=await measure();
      const bytes=await fs.readFile(root+'/'+file);
      if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a') throw Error('截图格式异常');
      row.shots.push({name,file,at,before,after,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
      row.images[name]=file;
      await save();
      if (!valid(before)||!valid(after)||before.url!==after.url) throw Error('视口或 URL 改变，重新核对');
    };
    const text=async name=>{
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
    const handleOverlay=async name=>{
      const reason=await stopOnBlocker();
      if(!reason || reason==='stop') return reason;
      await shot(name);
      if(reason!=='促销弹窗') return reason;
      // 仅针对已识别的优惠订阅提示尝试一次 Escape，不填写表单或点击同意。
      await page.waitForTimeout(800);
      await page.keyboard.press('Escape');
      await waitReady();
      return stopOnBlocker();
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
      if(gate) {await text('遮挡');continue;}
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
        const found=await wheelTo(()=>page.evaluate(pattern=>{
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
        else warn(name+'区未定位，请补图');
      }
      if (!product.preset || !expectedLabel[product.id]) {warn('自定义商品需在同一空间人工核对控件并补拍');continue;}
      const source=expectedLabel[product.id].source;
      const aligned=await wheelTo(async()=>(await page.evaluate(control,{source}))?.center);
      const target=aligned && await page.evaluate(control,{source});
      if(!target) {warn('未找到唯一安全展示控件，请手动补拍 '+product.action);continue;}
      await waitReady();
      await guard();
      await shot('交互前');
      const gate2=await stopOnBlocker();
      if(gate2==='stop') return;
      if(gate2) continue;
      await page.waitForTimeout(800);
      await guard();
      const checked=await page.evaluate(control,{source});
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
