import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Button,
  PageHeader,
  Tag,
  Link,
  Tabs,
  Alert,
  ProductCard,
  Card,
  Price,
  Progress,
  Drawer,
  Dialog,
  Message,
  Select,
  Table,
  Empty,
} from '@/components/merach-ui';
import {
  Globe,
  Download,
  CalendarDays,
  Clock3,
  CheckCircle2,
  Monitor,
  Smartphone,
  ArrowRight,
  ChevronRight,
  LayoutGrid,
  History,
  Images,
  ChartLine,
  ZoomIn,
} from 'lucide-react';
import './src/index.css';
import './dashboard.css';

const views = ['390x844', '1440x900'],
  types = ['首屏', '价格', '促销', '交互前', '交互后'],
  names = ['监控概览', '变动记录', '截图对照', '采集日历'],
  routes = ['home', 'history', 'camera', 'calendar'],
  navIcons = [LayoutGrid, History, Images, CalendarDays];
const month = (d) => +d.slice(5, 7),
  day = (d) => +d.slice(8, 10),
  md = (d) => month(d) + '月' + day(d) + '日',
  full = (d) => d.slice(0, 4) + '年' + md(d),
  wk = (d) => '周' + '日一二三四五六'[new Date(d + 'T12:00:00Z').getUTCDay()],
  num = (v) => Number(String(v).replace(/,/g, '')),
  money = (n, d = 2) =>
    '$' + num(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
// All links stay relative to the site root. A fork can use its own GitHub address.
function repoUrl(value) {
  const id = String(value || '')
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '');
  const ok = /^[a-z\d-]+\/[a-z\d_][a-z\d._-]*$/i.test(id);
  return 'https://github.com/' + (ok ? id : 'wekobear/pdp-monitor');
}
const titleFor = (p) => [p.brand, p.model].filter(Boolean).join(' ');
const completeCount = (r) => r.items.length * views.length * 2;
const shortName = (p) => {
  const model = p.model || p.brand;
  return p.id === 'Mikolo' ? model.replace(/ Ultimate$/, '') : model;
};
const mikoloMachine = (p) => p.id === 'Mikolo' && String(p.sku) === '50557764829482';
const beforeCaption = (p) => mikoloMachine(p) ? '购买区 · 黑色单机（Machine Only）' : p.action;
function productUrl(p) {
  if (!['MERACH', 'FED', 'Mikolo'].includes(p.id) || !/^\d+$/.test(p.sku)) return p.url;
  const url = new URL(p.url);
  url.search = '';
  url.hash = '';
  url.searchParams.set('variant', p.sku);
  return url.href;
}
function comparison(r, rows) {
  const [base, other] = r.items;
  if (!rows[0] || !rows[1] || ![base, other].every((p) => /\bweight\s+stacks?\b/i.test(p.spec)))
    return '仅比较单机标价，优惠和套餐价另列。';
  const gap = rows[0] === rows[1] ? '两款标价相同' : '后者标价' + delta(r, 1);
  return shortName(base) + ' 和 ' + shortName(other) + ' 均为配重块版单机，' + gap +
    '。比较时还需核对实际配置和促销条件。';
}
const matchSample = (d) =>
  d.imageLayout === 'p16' &&
  d.runs[0].items.map((p) => p.id).join(',') === 'MERACH,FED,Mikolo,Major';
const isPrice = (p) => p.price != null && p.price !== '' && Number.isFinite(num(p.price));
const runKey = r => r.runId || r.date;
const runStamp = r => r.date + ' ' + r.time;
const manualRun = r => r.mode === '手动采集';
const currentPrice = (p,r) => (p.priceRunId || p.priceAsOf) === runKey(r);
const priceStamp = p => p.priceRunId?.length===17
  ? p.priceRunId.replace(/-(\d{2})(\d{2})(\d{2})$/, ' $1:$2:$3') : p.priceAsOf;
const runLabel = (r,db) => db.runs.some(x => x!==r && x.date===r.date)
  ? r.date.slice(5).replace('-','/')+' '+r.time : r.date;
const runNote = r => r.date.slice(0,4)+' · '+r.reasons.join('、');
const elapsed = r => Date.parse(r.date+'T'+r.time+'+08:00');
const scheduledIndices = runs => new Map(runs.flatMap((r,i)=>manualRun(r)?[]:[[r.date,i]]));
function delta(r, i) {
  const p = r.items[i],
    own = r.items[0];
  if (!p.priceAsOf || !isPrice(p)) return '待核对';
  if (!currentPrice(p,r)) return p.priceAsOf===r.date ? (priceStamp(p).split(' ')[1] || '上轮')+' 记录' : md(p.priceAsOf)+' 记录';
  if (!i) return '单机全款';
  if (!isPrice(own) || !currentPrice(own,r)) return '暂不可比';
  const diff = +(num(p.price) - num(own.price)).toFixed(2);
  return diff === 0
    ? '与基准同价'
    : (diff > 0 ? '高 ' : '低 ') + money(Math.abs(diff), Number.isInteger(diff) ? 0 : 2);
}
function Switcher({ title, items, value, set, variant = 'pill', className }) {
  return (
    <Tabs
      className={className}
      ariaLabel={title}
      variant={variant}
      items={items.map((label, i) => ({ key: String(i), label }))}
      value={String(value)}
      onChange={(k) => set(+k)}
    />
  );
}
function Jump({ onClick, children }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={onClick}
      iconRight={<ChevronRight size={15} />}
      className="jump"
    >
      {children}
    </Button>
  );
}
function Picture({ i, db, p, status }) {
  // Only the reference layout has known image placement. Other galleries retain their aspect ratio.
  const origin = db.runs[0].items[i];
  const crops = [
    [0, 212, 26, 114, 155, 196, 1.025],
    [1, 590, 92, 68, 220, 273, 1.1],
    [0, 212, 26, 95, 147, 188, 1.03],
    [1, 590, 50, 63, 268, 285, 1.055],
  ];
  const [v, w, x, y, c, h, k] = crops[i] || [0];
  const crop = matchSample(db) && origin?.images?.[views[v]]?.首屏;
  const fallback =
    p.images?.[views[1]]?.首屏 ||
    p.images?.[views[0]]?.首屏 ||
    origin?.images?.[views[1]]?.首屏 ||
    origin?.images?.[views[0]]?.首屏;
  return (
    <div className={'studio studio-' + i}>
      {crop ? (
        <div className="cut" style={{ aspectRatio: c + '/' + h }}>
          <img
            draggable="false"
            src={crop}
            alt={p.model}
            style={{
              width: (100 * w) / c + '%',
              left: (-100 * x) / c + '%',
              top: (-100 * y) / h + '%',
              filter: 'brightness(' + k + ')',
            }}
          />
        </div>
      ) : fallback ? (
        <img className="fallback" src={fallback} alt={p.model + ' 首屏'} />
      ) : (
        <span className="muted">暂无首屏截图</span>
      )}
      {!i || status ? null : (
        <div className="role">
          <Tag size="sm">竞品</Tag>
        </div>
      )}
      <Link variant="quiet" external className="out" href={productUrl(p)} aria-label={p.model + ' 官网'}>
        <span className="sr-only">商品官网</span>
      </Link>
    </div>
  );
}
function PriceChart({ runs, r, example }) {
  const [g, set] = useState(0);
  const rows = r.items.map((p) => (currentPrice(p,r) && isPrice(p) ? num(p.price) : 0)),
    max = Math.max(...rows, 1);
  const labels1 = r.items.map((p) => example ? p.id + ' ' + shortName(p) : shortName(p));
  return (
    <Card
      className="panel"
      title="单机价格分析"
      extra={<Switcher title="价格分析" value={g} set={set} items={['标价对比', '历史走势']} />}
    >
      {g === 0 ? (
        <>
          <div className="bars">
            {rows.map((n, i) => (
              <div className="bar" key={i}>
                <span>{labels1[i]}</span>
                <Progress
                  percent={(100 * n) / max}
                  strokeHeight={12}
                  ariaLabel={labels1[i]}
                  color={i ? 'var(--merach-gray-5)' : 'var(--merach-primary)'}
                />
                <b>{n ? money(n) : '缺项'}</b>
              </div>
            ))}
          </div>
          <p className="muted chartFoot">{comparison(r, rows)}</p>
        </>
      ) : (
        <Trend runs={runs} />
      )}
    </Card>
  );
}
function Trend({ runs }) {
  const labels = runs[0].items.map(shortName);
  const vals = runs.flatMap((r) =>
    r.items.filter((p) => currentPrice(p,r) && isPrice(p)).map((p) => num(p.price)),
  );
  if (runs.length < 2 || !vals.length)
    return (
      <Empty
        image={<ChartLine size={24} />}
        title="已建立首轮价格基线"
        description="第二轮完成后显示同规格价格走势。"
      />
    );
  const colors = ['#0077A8', '#101820', '#B93812', '#066A50'],
    lo = Math.floor(Math.min(...vals) / 500) * 500 - 100,
    hi = Math.ceil(Math.max(...vals) / 500) * 500 + 100;
  const start = runStamp(runs[0]),
    end = runStamp(runs.at(-1)),
    x = (t) => 74 + 530 * (elapsed(t)-elapsed(runs[0])) / Math.max(1,elapsed(runs.at(-1))-elapsed(runs[0])),
    y = (v) => 167 - (144 * (v - lo)) / (hi - lo);
  return (
    <>
      <div className="inlineRow legends">
        {labels.map((l, i) => (
          <span key={i} style={{ color: colors[i % colors.length] }}>
            ● {l}
          </span>
        ))}
      </div>
      <svg className="trend" viewBox="0 0 630 203" role="img" aria-label="历史标价">
        {[0, 1, 2, 3, 4].map((j) => (
          <g key={j}>
            <path stroke="var(--separator)" d={'M74 ' + (23 + j * 36) + 'h530'} />
            <text fill="var(--muted)" x="60" y={28 + j * 36} textAnchor="end" fontSize={13}>
              {money(hi - ((hi - lo) * j) / 4, 0)}
            </text>
          </g>
        ))}
        {labels.map((l, i) => {
          let line = '',
            prev = false;
          let dots = runs.map((r) => {
            let p = r.items[i];
            if (!isPrice(p) || !currentPrice(p,r)) {
              prev = false;
              return null;
            }
            let nx = x(r),
              ny = y(num(p.price));
            line += (prev ? 'L' : 'M') + nx + ' ' + ny;
            prev = true;
            return (
              <circle key={runKey(r)} cx={nx} cy={ny} r={4} fill={colors[i % colors.length]}>
                <title>{runStamp(r) + ' · ' + l + ' ' + money(p.price)}</title>
              </circle>
            );
          });
          return (
            <g key={l}>
              <path stroke={colors[i % colors.length]} strokeWidth={2.4} fill="none" d={line} />
              {dots}
            </g>
          );
        })}
        <g fill="var(--muted)" fontSize={13}>
          <text x="74" y="195">
            {start}
          </text>
          <text x="604" y="195" textAnchor="end">
            {end}
          </text>
        </g>
      </svg>
    </>
  );
}
function Upcoming({ up, go }) {
  return (
    <Card
      className="panel"
      title="公开采集计划"
      extra={<Jump onClick={() => go(3)}>查看日历</Jump>}
    >
      {!up.length && <p className="muted">尚无后续公开计划。</p>}
      {up.slice(0, 3).map((e, j) => {
        const promo = e.reasons.filter((t) => t !== '常规采集');
        return (
          <div key={e.date} className="event">
            <div className="dateSq">
              <span>{month(e.date)} 月</span>
              {('0' + day(e.date)).slice(-2)}
            </div>
            <div>
              <b>{promo.join('、') || '常规采集'}</b>
              <div className="muted">
                {e.date.slice(0, 4)} 年 · {wk(e.date)} 09:00
                {promo.length > 0 && e.reasons.includes('常规采集') ? ' · 含常规采集' : ''}
              </div>
            </div>
            {j === 0 && (
              <Tag size="sm" intent="brand" className="next">
                下一次
              </Tag>
            )}
          </div>
        );
      })}
    </Card>
  );
}
// Limit comparisons to previously verified quotes for the same SKU and offer.
function currentQuote(run, platform) {
  const p = run.items[0];
  if (platform === '官网') {
    if (!currentPrice(p,run) || !(num(p.price) > 0)) return null;
    return { price: num(p.price), date: runStamp(run), key: [run.market,run.currency,p.id,p.sku] };
  }
  const c = run.review?.channels.find(x => x.platform === platform);
  if (c?.status !== '已核实' || c.source !== '用户手动截图' || c.captured !== run.date) return null;
  return { price: num(c.price), date: runStamp(run),
    key: [run.market,run.currency,p.id,p.sku,c.platform,c.listing,c.seller,c.terms] };
}
function channelChange(r, prior, name) {
  const now = currentQuote(r,name);
  if (!now) return '无可比报价，无法判断涨跌';
  const old = prior.map(run => currentQuote(run,name)).reverse().find(q =>
    q && q.date < now.date && q.key.length === now.key.length &&
    q.key.every((part,i) => part === now.key[i]));
  if (!old) return '首个可比报价，尚不能判断降价';
  const diff = Math.round(now.price*100) - Math.round(old.price*100);
  return '较 ' + old.date + ' 的 ' + money(old.price) +
    (diff ? (diff < 0 ? ' 降低 ' : ' 上涨 ') + money(Math.abs(diff)/100) : ' 持平');
}
function reviewImage(p, view, key) {
  return p.images[view]?.[key] || p.support.find(s => s.label === key)?.path;
}
function ReviewPanel({ r, prior }) {
  const [active, setActive] = useState(-1);
  const review = r.review;
  if (!review) return null;
  const own = r.items[0], quote = currentQuote(r,'官网');
  const rows = r.items.filter(p => currentPrice(p,r) && num(p.price)>0);
  const lowest = rows.length>1 && quote && rows.every(p => num(p.price)>=quote.price);
  const tied = lowest && rows.slice(1).some(p => num(p.price)===quote.price);
  const focus = review.experience.find(e => e.id === own.id);
  const tabs = ['价格竞争力','购买体验','渠道价格'];
  return (
    <Card padded={false} className="reviewCard">
      <section aria-label="本轮结论" className="roundReview">
        <div className="inlineRow">
          <h2 className="inlineRow"><ChartLine size={20}/>本轮结论</h2>
          {lowest && <Tag intent="brand" size="sm">{rows.length} 款中单机标价{tied?'并列':''}最低</Tag>}
        </div>
        <div className="reviewLead">
          <div><p>{review.summary}</p><p>{review.pricing}</p></div>
          {focus && <div className="reviewFocus">
            <b>{focus.topic}</b>
            <p>{focus.observed}</p>
            <Link href={reviewImage(own,focus.view,focus.image)} variant="brand" external>{focus.image==='切换规格后的价格差异'?'切换后':'查看截图'}</Link>
            {focus.image==='切换规格后的价格差异' && own.images[focus.view]?.['价格'] &&
              <Link href={own.images[focus.view]['价格']} variant="brand" external>直达对照</Link>}
          </div>}
        </div>
        <div className="reviewActions" role="group" aria-label="展开本轮分析">
          {tabs.map((title,i) => <Button key={title} size="sm"
            variant={active===i ? 'soft':'outline'} aria-expanded={active===i}
            aria-controls="reviewBody" onClick={() => setActive(active===i ? -1:i)}
            iconRight={<ChevronRight size={15}/>}>{title}</Button>)}
        </div>
        <div id="reviewBody" hidden={active===-1}>
          {active===0 && <>
            <p><b>复核重点　</b>{review.nextCheck}</p>
            <div className="reviewGrid">{r.items.map(p => <article key={p.id}>
              <h3>{shortName(p)} · {rows.includes(p) ? money(p.price):'本轮未核实'}</h3>
              {rows.includes(p) && <><p>{p.offer}</p><p>{p.conditions}</p>
                {views.map(v => p.images[v]?.['促销'] && <Link key={v} variant="brand" external
                  href={p.images[v]['促销']}>{v===views[0]?'手机':'桌面'}优惠</Link>)}</>}
            </article>)}</div>
          </>}
          {active===1 && <div className="reviewGrid">
            {!review.experience.length && <p>本轮缺少可核对的购买区截图。</p>}
            {review.experience.map((entry,i) => {
              const p = r.items.find(item => item.id === entry.id);
              const purchase = mikoloMachine(p) && entry.image==='交互前';
              const primary = reviewImage(p,entry.view,entry.image);
              const price = p.images[entry.view]?.['价格'], after = p.images[entry.view]?.['交互后'];
              return <article key={i}>
                <h3>{p.brand} · {entry.topic}</h3>
                <p>{entry.observed}</p><p><b>建议　</b>{entry.suggestion}</p>
                <Link href={primary} variant="brand" external>
                  {purchase?'单机配置':entry.view===views[0]?'手机截图':'桌面截图'}</Link>
                {price && price!==primary && price!==after &&
                  <Link href={price} variant="brand" external>主价</Link>}
                {after && after!==primary &&
                  <Link href={after} variant="brand" external>{purchase?'升级配重':'展开明细'}</Link>}
                {p.support.filter(a => a.label!==entry.image && !/Amazon|Walmart/i.test(a.label))
                  .map(a => <Link key={a.path} href={a.path} variant="brand" external>{a.label}</Link>)}
              </article>;
            })}
          </div>}
          {active===2 && <>
            <p>{shortName(own)} · {own.spec}。Amazon 和 Walmart 仅采用用户手动截图。AI 不访问平台，原图留在本机。</p>
            <div className="reviewGrid channelQuotes">{[{platform:'官网'}, ...review.channels].map(c => {
              const direct = c.platform==='官网', now=currentQuote(r,c.platform);
              const url=direct ? productUrl(own) : c.listing && (c.platform==='Amazon' ?
                'https://www.amazon.com/dp/' : 'https://www.walmart.com/ip/') + c.listing;
              const delta=now && !direct && quote ? Math.round(now.price*100)-Math.round(quote.price*100) : null;
              const photo=direct && views.map(v => own.images[v]?.['价格']).find(Boolean);
              return <article key={c.platform}>
                <h3>{c.platform} · {now ? money(now.price) : c.status || '待核实'}</h3>
                <p>{channelChange(r,prior,c.platform)}</p>
                {delta!==null && <p>{delta===0?'与官网标价相同':'比官网标价'+(delta<0?'低 ':'高 ')+money(Math.abs(delta)/100)}</p>}
                {c.seller && <p>{c.seller} · {c.terms}</p>}
                {now && !direct && <p>{c.captured} · {c.source}</p>}
                <p>{direct ? (now ? own.conditions : '本轮未确认官网报价。') : c.note}</p>
                {url && <Link href={url} variant="brand" external>{direct ? '查看官网' : '手动打开 · '+c.listing}</Link>}
                {photo && now && <Link href={photo} variant="brand" external>报价截图</Link>}
              </article>;
            })}</div>
          </>}
        </div>
      </section>
    </Card>
  );
}

function Overview({ db, r, index, up, go, detail, titles, labels, example }) {
  return (
    <>
      {r.issues.length > 0 && (
        <Alert
          intent="warning"
          title="本轮存在缺项，未核实的标价沿用最近记录"
          description={r.issues.join('。')}
        />
      )}
      {r.changes.length > 0 && (
        <Alert
          intent="info"
          title={
            <div className="apart">
              本轮确认 {r.changes.length} 项变化<Jump onClick={() => go(1)}>前后对照</Jump>
            </div>
          }
        />
      )}
      <ReviewPanel key={runKey(r)} r={r} prior={db.runs.slice(0,index)} />
      <div className="mpGrid">
        {r.items.map((p, i) => {
          const changes = r.changes.filter((c) => c.id === p.id);
          const status =
            p.valid < 4 ? '采集缺项' : changes.length ? changes.length + ' 项变动' : null;
          return (
            <ProductCard
              key={p.id}
              className="monitorprod"
              title={titles[i]}
              subtitle={p.spec}
              image={<Picture db={db} p={p} i={i} status={status} />}
              badge={
                status
                  ? { label: status, intent: 'warning' }
                  : i
                    ? undefined
                    : { label: '基准', intent: 'brand' }
              }
              price={isPrice(p) ? num(p.price) : NaN}
              originalPrice={p.cross ? num(p.cross) : undefined}
              symbol="$"
              metrics={[
                {
                  label:
                    !currentPrice(p,r)
                      ? '上次价格'
                      : i
                        ? example
                          ? '对比 ' + labels[0]
                          : '对比基准'
                        : '标价口径',
                  value: delta(r, i),
                },
                { label: '公开优惠', value: p.short || p.offer || '待核对' },
              ]}
              onDetail={() => detail(i)}
              detailText="查看详情"
            />
          );
        })}
      </div>
      <div className="summaryGrid">
        <PriceChart example={example} runs={db.runs.slice(0, index + 1)} r={r} />
        <Upcoming up={up} go={go} />
      </div>
      <Card
        title="选购信息核对"
        extra={<Jump onClick={() => go(2)}>对照截图</Jump>}
        className="panel"
      >
        {r.items.map((p, i) => (
          <div className="observation" key={p.id}>
            <b>{labels[i]}</b>
            <p>{p.note || p.reason || p.feature}</p>
            <Jump onClick={() => detail(i)}>查看依据</Jump>
          </div>
        ))}
      </Card>
    </>
  );
}
function Campaigns({ db, up, jump, small }) {
  const [mode, set] = useState(0);
  const plans = db.plan?.items || [];
  const all = db.calendar || [];
  const done = scheduledIndices(db.runs),
    next = up[0]?.date;
  const filtered = all.filter(
    (d) => !mode || d.reasons.some((t) => (mode === 1 ? t !== '常规采集' : t === '常规采集')),
  );
  const tags = (d) => (
    <div className="inlineRow">
      {d.reasons.map((t) => (
        <Tag
          key={t}
          size="sm"
          intent={t === '常规采集' ? 'default' : t.includes('当天') ? 'success' : 'brand'}
        >
          {t}
        </Tag>
      ))}
    </div>
  );
  const status = (d) =>
    done.has(d.date) ? (
      <Jump onClick={() => jump(done.get(d.date))}>回看本轮</Jump>
    ) : d.date === next ? (
      <Tag intent="brand" variant="solid" size="sm">
        下一次
      </Tag>
    ) : (
      <span className="muted">{d.date < today() ? '无记录' : '计划中'}</span>
    );
  const columns = [
    {
      key: 'date',
      title: '采集日期',
      render: (_, d) => (
        <b>
          {d.date}　{wk(d.date)}
        </b>
      ),
    },
    { key: 'time', title: '北京时间', render: () => '09:00' },
    { key: 'reasons', title: '采集原因', render: (_, d) => tags(d) },
    { key: 'status', title: '状态', align: 'right', render: (_, d) => status(d) },
  ];
  return (
    <>
      <Card
        title="公开采集日期"
        className="panel calendarPanel"
        extra={
          plans.length > 0 && (
            <Switcher
              title="筛选采集计划"
              items={['全部计划', '营销节点', '常规采集']}
              set={set}
              value={mode}
            />
          )
        }
      >
        <p className="caption">
          常规采集时间为每月 1 日、15 日，北京时间 09:00。
          {plans.length > 0 ? '已列出的活动在上线前 15 天及上线当天加采，同日合并。' : ''}
          实际采集结果见变动记录。
        </p>
        {small ? (
          filtered.map((d) => (
            <div key={d.date} className="slot">
              <div className="apart">
                <b>
                  {d.date}　{wk(d.date)}　09:00
                </b>
                {status(d)}
              </div>
              {tags(d)}
            </div>
          ))
        ) : (
          <Table rowKey="date" dataSource={filtered} columns={columns} />
        )}
      </Card>
      {plans.length > 0 && (
        <Card title="公开活动档期" className="panel">
          {plans.map((e) => (
            <div className="apart campaign" key={e.name}>
              <b>{e.name}</b>
              <span>
                {e.early} 提前采集　→　{e.launch} 上线
              </span>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
function Evidence({ r, detail, small, preview, view, setView, kind, setKind, labels, titles }) {
  const [pick, choose] = useState(0);
  return (
    <>
      <Card className="panel tools">
        <div className="apart">
          <Switcher
            title="截图类型"
            items={types}
            value={kind}
            set={setKind}
            className="shotTabs"
          />
          <Switcher
            title="截图视口"
            items={[
              <>
                <Smartphone size={15} />
                移动端
              </>,
              <>
                <Monitor size={15} />
                桌面端
              </>,
            ]}
            value={view}
            set={setView}
          />
        </div>
        <p className="muted">
          {views[view].replace('x', ' × ')}　·　点击截图放大。公开版保留与购买决策相关的局部截图。
        </p>
        {small && (
          <Switcher
            title="切换商品"
            items={labels}
            value={pick}
            set={choose}
            variant="line"
            className="productSwitch"
          />
        )}
      </Card>
      <div className={'mpGrid evidence ' + (view ? 'pc' : '')}>
        {r.items.map((p, i) => {
          if (small && pick !== i) return null;
          const path = p.images?.[views[view]]?.[types[kind]];
          return (
            <Card
              key={p.id}
              title={titles[i]}
              extra={<Jump onClick={() => detail(i)}>详情</Jump>}
              className="panel screenCard"
            >
              <p className="caption">
                {kind === 4 ? p.after : kind === 3 ? beforeCaption(p) : kind === 2 ? p.offer : p.spec}
              </p>
              {path ? (
                <Button
                  variant="ghost"
                  block
                  className="shotBtn"
                  onClick={() => preview(i)}
                  aria-label={'放大 ' + p.model + ' ' + types[kind]}
                >
                  <img alt={p.model + ' ' + types[kind]} src={path} />
                  <ZoomIn size={18} />
                </Button>
              ) : (
                <Alert title="本轮暂无公开截图" />
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
function Log({ db, r, index, jump }) {
  const [id, filter] = useState('all');
  return (
    <>
      <div className="apart">
        <span className="muted">截至 {runStamp(r)}，两端同一变化只列一次。</span>
        <Select
          placeholder="选择商品"
          className="filter"
          options={[
            { value: 'all', label: '全部商品' },
            ...r.items.map((p) => ({ value: p.id, label: p.model })),
          ]}
          value={id}
          onChange={filter}
        />
      </div>
      {db.runs
        .slice(0, index + 1)
        .map((run, k) => {
          const events = run.changes.filter((e) => id === 'all' || e.id === id);
          return (
            <Card
              key={runKey(run)}
              title={full(run.date)}
              subtitle={(manualRun(run) ? "手动采集 · " : "") + run.time + ' · ' + run.valid + '/' + completeCount(run) + ' 项合格'}
              extra={<Jump onClick={() => jump(k)}>回看本轮</Jump>}
              className="panel"
            >
              {k === 0 && (
                <Empty
                  title="首次建立对照基线"
                  description="从第二轮开始，逐项比较同一规格、视口和展示状态的上次有效记录。"
                />
              )}
              {run.issues.length > 0 && <Alert intent="warning" title={run.issues.join('。')} />}
              {k > 0 && !events.length && (
                <p className="muted">
                  {run.valid === completeCount(run)
                    ? '未发现实质变化。'
                    : '暂无确认的变化，缺项不作判断。'}
                </p>
              )}
              {events.map((c, j) => (
                <div className="field" key={j}>
                  <h3>
                    {run.items.find((p) => p.id === c.id).model} · {c.label}
                  </h3>
                  <p>
                    {c.old}　→　<b>{c.new}</b>
                  </p>
                  <p>{c.impact}</p>
                  {c.hypothesis && <p>运营假设　{c.hypothesis}</p>}
                  {c.pairs.map((t) => (
                    <div className="inlineRow" key={t.view}>
                      {t.view}　
                      <Link external variant="brand" href={t.old}>
                        前图 {t.fromDate || c.fromDate}
                      </Link>
                      <ArrowRight size={14} />
                      <Link variant="brand" external href={t.new}>
                        后图 {runStamp(run)}
                      </Link>
                    </div>
                  ))}
                </div>
              ))}
            </Card>
          );
        })
        .reverse()}
    </>
  );
}
function Details({ p }) {
  return (
    <>
      <div className="apart">
        <div>
          <p className="muted">
            {p.spec} · {priceStamp(p) || '待补'} 记录
          </p>
          <Price
            size="lg"
            price={isPrice(p) ? p.price : '待核对'}
            originalPrice={p.cross || undefined}
            symbol="$"
          />
        </div>
        <Link external variant="brand" href={productUrl(p)}>
          商品官网
        </Link>
      </div>
      {p.reason && <Alert intent="warning" title={p.reason} />}
      <div className="field">
        <h3>公开优惠</h3>
        <p>{p.offer}</p>
        <p>{p.conditions}</p>
        <details>
          <summary>优惠原文与弹窗</summary>
          <p>{p.raw}</p>
          <p>{p.popup || '无已核实弹窗'}</p>
        </details>
      </div>
      <div className="field">
        <h3>产品功能</h3>
        <p>{p.feature}</p>
      </div>
      <div className="field">
        <h3>页面交互</h3>
        <p>
          {p.before}　→　{p.action}
        </p>
        <p>{p.after || '本轮未核实'}</p>
      </div>
      {p.note && (
        <div className="field">
          <h3>核对结果</h3>
          <p>{p.note}</p>
        </div>
      )}
      <div className="field">
        <h3>本轮证据</h3>
        {views.map((v) => (
          <div className="shots" key={v}>
            <b>{v.replace('x', ' × ')}</b>
            <div className="inlineRow">
              {[...types, '弹窗']
                .filter((t) => p.images?.[v]?.[t])
                .map((t) => (
                  <Link
                    key={t}
                    variant="brand"
                    href={p.images?.[v]?.[t]}
                    target="_blank"
                    rel="noopener"
                  >
                    {t}
                  </Link>
                ))}
              {!Object.keys(p.images?.[v] || {}).length && '暂无公开截图'}
            </div>
          </div>
        ))}
        <div className="inlineRow">
          {(p.support || [])
            .filter((s) => s.label !== '首次弹窗')
            .map((s) => (
              <Link key={s.path} variant="brand" href={s.path} target="_blank" rel="noopener">
                {s.label}
              </Link>
            ))}
        </div>
      </div>
      <p className="muted">美国站 · USD · 访客 · 变体 {p.sku}</p>
    </>
  );
}
function saveCsv(r) {
  const cells = [
    [
      '采集时间 UTC+8',
      '采集原因',
      '商品',
      '固定规格',
      '变体 ID',
      '标价 USD',
      '价格日期',
      '划线价 USD',
      '公开优惠',
      '优惠条件',
      '产品功能',
      '操作',
      '交互结果',
      '核对',
      '合格项',
      '缺项',
      '链接',
    ],
    ...r.items.map((p) => [
      runStamp(r),
      manualRun(r) ? '手动采集' : r.reasons.join('、'),
      p.brand + ' ' + p.model,
      p.spec,
      p.sku,
      isPrice(p) ? num(p.price) : '',
      priceStamp(p),
      p.cross ? num(p.cross) : '',
      p.offer,
      p.conditions,
      p.feature,
      p.action,
      p.after,
      p.note,
      p.valid,
      p.reason,
      productUrl(p),
    ]),
  ];
  const csv = cells
    .map((row) =>
      row
        .map(
          (c) =>
            '"' +
            String(c ?? '')
              .replace(/^\s*[=+@-]/, (v) => "'" + v)
              .replace(/"/g, '""') +
            '"',
        )
        .join(','),
    )
    .join('\r\n');
  const a = document.createElement('a');
  a.download = 'PDP-' + runKey(r) + '.csv';
  a.href = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const active = () => Math.max(0, routes.indexOf(location.hash.slice(1)));
function App({ db, stamp, error }) {
  const [tab, setTab] = useState(active),
    [chosen, setDate] = useState(''),
    [small, setSmall] = useState(innerWidth < 768),
    [drawer, show] = useState(null),
    [message, say] = useState(''),
    [, tick] = useState(Date.now()),
    [kind, setKind] = useState(1),
    [view, setView] = useState(0);
  useEffect(() => {
    let onResize = () => setSmall(innerWidth < 768),
      onHash = () => {
        show(null);
        setTab(active());
        window.scrollTo(0, 0);
      },
      timer = setInterval(() => tick(Date.now()), 60000);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('resize', onResize);
    return () => {
      clearInterval(timer);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  useEffect(() => {
    show(null);
  }, [stamp]);
  const index =
      chosen && db.runs.some((d) => runKey(d) === chosen)
        ? db.runs.findIndex((d) => runKey(d) === chosen)
        : db.runs.length - 1,
    r = db.runs[index],
    isLast = index === db.runs.length - 1,
    go = (i) => {
      location.hash = routes[i];
    },
    jump = (i) => {
      setDate(i === db.runs.length - 1 ? '' : runKey(db.runs[i]));
      go(0);
    },
    done = new Set(scheduledIndices(db.runs).keys());
  const up = (db.calendar || []).filter((d) => d.date >= today() && !done.has(d.date));
  const repo = repoUrl(db.repo),
    zip = repo + '/archive/refs/heads/main.zip';
  const example = matchSample(db);
  const labels = r.items.map(shortName);
  const titles = r.items.map((p, i) => titleFor({ ...p, model: labels[i] }));
  const title = labels[0] + ' 竞品监控';
  useEffect(() => {
    document.title = title + ' · 美国站';
  }, [title]);
  const detail = (i) => show({ i }),
    preview = (i) => show({ i, pic: true }),
    p = drawer && r.items[drawer.i],
    close = () => show(null);
  const params = {
    db,
    r,
    index,
    up,
    go,
    detail,
    jump,
    small,
    kind,
    setKind,
    view,
    setView,
    preview,
    labels,
    titles,
    example,
  };
  const Panel = [Overview, Log, Evidence, Campaigns][tab];
  const image = drawer?.pic && p.images?.[views[view]]?.[types[kind]],
    dialogTitle = p && (
      <div className="apart">
        <span>
          {p.brand} {p.model}
        </span>
        {!small && (
          <Button size="sm" variant="ghost" onClick={close} aria-label="关闭">
            关闭
          </Button>
        )}
      </div>
    );
  const contents =
    p &&
    (drawer.pic ? (
      <>
        <Switcher title="查看截图" items={types} set={setKind} value={kind} className="shotTabs" />
        {image ? (
          <>
            <div className="apart magnify">
              <span className="muted">
                {views[view]} · {types[kind]}
              </span>
              <Link href={image} variant="brand" external>
                打开大图
              </Link>
            </div>
            <img className="preview" alt={p.model + types[kind]} src={image} />
          </>
        ) : (
          <Alert title="此项暂无公开截图" />
        )}
      </>
    ) : (
      <Details p={p} />
    ));
  return (
    <>
      <div className="barTop">
        <div className="shell headerLine">
          {example ? (
            <img className="wordmark" alt="MERACH" src="./assets/merach.svg" />
          ) : (
            <span className="customBrand">PDP Monitor</span>
          )}
          <nav>
            <Switcher
              title="页面导航"
              items={names.map((n, i) => {
                const I = navIcons[i];
                return (
                  <>
                    {!small && <I size={16} />}
                    {n}
                  </>
                );
              })}
              value={tab}
              set={go}
              variant="line"
              className="mainTabs"
            />
          </nav>
          <div className="projectlinks">
            <div className="country inlineRow">
              <Globe size={16} />
              美国站
              <i /> USD
            </div>
            <Link className="remixLink" variant="brand" href={repo + '#readme'} external>
              复刻说明
            </Link>
          </div>
        </div>
      </div>
      <main className="shell">
        <PageHeader
          className="heading"
          bordered={false}
          title={tab === 0 ? title : names[tab]}
          tags={
            tab === 0 && (
              <Tag intent="brand" size="sm">
                {manualRun(r) ? '手动采集' : index === 0 ? '首轮基线' : isLast ? '最新记录' : '历史记录'}
              </Tag>
            )
          }
          subtitle={
            <span className="inlineRow meta">
              <Clock3 size={15} />
              {tab === 3
                ? '北京时间 09:00'
                : full(r.date) + ' ' + r.time + (isLast ? ' 更新' : ' 采集')}
              <i />
              {tab === 3 ? (
                '每月 1 日、15 日'
              ) : (
                <span className={r.valid === completeCount(r) ? 'valid' : 'warn'}>
                  {r.valid === completeCount(r) && <CheckCircle2 size={15} />} {r.valid}/
                  {completeCount(r)} 项合格
                </span>
              )}
            </span>
          }
          extra={
            tab === 3 ? (
              <Link external href={zip} variant="brand">
                下载项目 ZIP
              </Link>
            ) : (
              <>
                <Select
                  className="datePicker"
                  placeholder="选择监控轮次"
                  size={small ? 'lg' : 'md'}
                  options={db.runs
                    .map((x) => ({
                      value: runKey(x),
                      label: (
                        <span className="inlineRow">
                          <CalendarDays size={16} />
                          {runLabel(x,db)}
                        </span>
                      ),
                      description: runNote(x),
                    }))
                    .reverse()}
                  value={runKey(r)}
                  onChange={(date) => setDate(date === runKey(db.runs.at(-1)) ? '' : date)}
                />
                <Button
                  icon={<Download size={16} />}
                  className="export"
                  onClick={() => {
                    saveCsv(r);
                    say('已生成 ' + runStamp(r) + ' 的 CSV');
                  }}
                >
                  导出数据
                </Button>
              </>
            )
          }
        />
        {error && <Alert intent="warning" title="数据暂不可用，仍显示上次记录。" />}
        <Panel {...params} />
      </main>
      <footer className="shell apart">
        <span>
          美国站商品页监控　
          {tab === 3
            ? '同日计划合并，手动采集独立记录'
            : r.count + ' 张站点截图副本 · 访客模式，未验证结账优惠'}
        </span>
        <div className="inlineRow">
          {tab !== 3 && (
            <>
              <Link variant="quiet" href={r.folder + '/snapshot.json'} download>
                本轮 JSON
              </Link>
              <Link variant="quiet" href={r.folder + '/log.csv'} download>
                本轮日志 CSV
              </Link>
            </>
          )}
          <Link variant="quiet" href={repo} external>
            GitHub 仓库
          </Link>
          <Link variant="brand" href={zip} external>
            下载项目 ZIP
          </Link>
        </div>
      </footer>
      <Message open={!!message} content={message} intent="success" onClose={() => say('')} />
      {small ? (
        <Drawer
          className="readout"
          open={!!p}
          side="bottom"
          size="89dvh"
          title={dialogTitle}
          onClose={close}
        >
          {contents}
        </Drawer>
      ) : (
        <Dialog
          open={!!p}
          title={dialogTitle}
          showCancel={false}
          confirmText="完成"
          onClose={close}
          className="readout"
          style={{ maxWidth: drawer?.pic ? 1024 : 620 }}
        >
          {contents}
        </Dialog>
      )}
    </>
  );
}
const root = createRoot(document.getElementById('root'));
let stamp,
  db,
  offline = false;
function render() {
  if (db) root.render(<App db={db} stamp={stamp} error={offline} />);
}
window.P16_LOAD = (next, data) => {
  if (!data?.runs?.length || (!offline && stamp === next)) return;
  db = data;
  stamp = next;
  offline = false;
  render();
};
function refresh() {
  if (document.hidden || document.getElementById('recheck')) return;
  const s = document.createElement('script');
  s.src = './assets/history.js?v=' + Date.now();
  s.id = 'recheck';
  s.onload = () => s.remove();
  s.onerror = () => {
    s.remove();
    offline = true;
    render();
  };
  document.head.append(s);
}
setInterval(refresh, 60000);
document.addEventListener('visibilitychange', refresh);
