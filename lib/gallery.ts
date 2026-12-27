import type { AppCode } from "./preview";

// Authored examples. The server accepts only the ID when making a copy.
const cup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 244" fill="none" aria-hidden="true">
  <circle cx="144" cy="118" r="108" fill="#ffe0a2"/>
  <ellipse cx="157" cy="208" rx="131" ry="21" fill="#bb593d"/>
  <g stroke="#153f34" stroke-width="4" stroke-linejoin="round">
    <ellipse cx="146" cy="197" rx="127" ry="25" fill="#fff8e7"/>
    <ellipse cx="146" cy="194" rx="89" ry="14" fill="#cadaa4"/>
    <path d="M212 102C295 52 287 186 209 166L209 149C254 164 272 85 214 120Z" fill="#fff8e7"/>
    <path d="M58 85C60 149 81 195 126 197H156C200 194 222 151 224 85Z" fill="#fff8e7"/>
    <ellipse cx="141" cy="85" rx="83" ry="24" fill="#ffe4b6"/>
    <ellipse cx="141" cy="89" rx="72" ry="18" fill="#a74828"/>
    <path d="M140 102C132 98 102 90 119 85Q129 82 140 88Q156 80 165 86Q176 90 140 102Z" stroke="none" fill="#fff8e7"/>
    <g stroke-linecap="round"><path d="M123 53Q114 44 124 34T123 15M150 54Q143 45 152 35T151 15M176 53Q167 44 177 34T176 15"/></g>
  </g>
  <g fill="#133e33">
    <path d="M141 179Q100 140 112 128Q137 126 141 168Q143 120 171 129Q183 140 141 179Z"/>
    <path d="M30 40l5 14 14 5-14 5-5 14-5-14-14-5 14-5zm224-18 4 12 12 4-12 4-4 12-4-12-12-4 12-4z"/>
  </g>
</svg>`;

const coffee: AppCode = {
  html: `<main>
  <div class="art">${cup}</div>
  <section>
    <small>角落咖啡　/　CORNER COFFEE</small>
    <h1>燕麦拿铁</h1>
    <p>中度烘焙 · 榛果与焦糖风味</p>
    <div class="line order">
      <b id="price"></b>
      <div class="stepper">
        <button data-testid="minus" aria-label="减少一杯">−</button>
        <output data-testid="qty"></output>
        <button data-testid="plus" aria-label="增加一杯">+</button>
      </div>
    </div>
    <button data-testid="coupon" class="line ticket" aria-pressed="false">
      <b id="offer"></b><span id="hint"></span>
    </button>
    <div class="line"><span>商品小计</span><span data-testid="subtotal"></span></div>
    <div class="line"><span>优惠</span><span data-testid="discount"></span></div>
    <div class="line bill"><strong>应付</strong><output data-testid="total"></output></div>
    <button class="confirm" data-testid="order">模拟下单</button>
    <p id="receipt" role="status"></p>
  </section>
</main>`,
  css: `*{box-sizing:border-box}
body{margin:0;display:grid;place-items:center;min-height:100vh;background:#eee9d9;color:#153f34;font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{width:min(100%,820px);display:grid;grid-template-columns:43% 1fr;overflow:hidden;background:#fffcf3;border-radius:24px;box-shadow:0 15px 45px #3c382119}
.art{background:#f8a17b;display:grid;place-items:center;position:relative}
.art:after{content:"";position:absolute;inset:auto 0 0;height:40px;background:conic-gradient(#fff6df 25%,#e37758 0 50%,#fff6df 0 75%,#e37758 0) 0 0/40px 40px}
svg{width:85%;max-height:300px}
section{padding:clamp(20px,4vw,40px) clamp(18px,5vw,48px) 10px}
small{font-weight:700;letter-spacing:1.5px;font-size:11px}
h1{font-size:32px;letter-spacing:-1px;margin:12px 0 0}
p{font-size:14px;color:#64716b;margin:3px 0}
button{font:inherit;color:inherit;border:0;background:none;cursor:pointer;touch-action:manipulation}
button:disabled{cursor:default}
button:focus-visible{outline:3px solid #436bdd;outline-offset:3px}
.line,.stepper{display:flex;align-items:center;justify-content:space-between;gap:8px}
.line{min-height:28px}
.order{margin:23px 0 18px}
#price{font-size:19px}
.stepper{background:var(--surface,#f1eddf);border-radius:24px;padding:3px;gap:5px}
.stepper button{width:36px;height:36px;font-size:23px;line-height:1;border-radius:50%;color:white;background:#153f34}
.stepper button:disabled{background:#dedbcf;color:#767c71}
.stepper output{min-width:27px;text-align:center;font-weight:700}
.ticket{width:100%;padding:13px 14px;border-radius:10px;border:1px dashed #cc6234;color:#a8421e;background:#ffead6;margin-bottom:16px}
.ticket:disabled{color:#795b49;background:#f7efdf;border-color:#c8ae9a}
.ticket[aria-pressed=true]{color:#15503e;background:#dcedd9;border-color:#278365}
#hint{font-size:13px}
.bill{padding-top:12px;border-top:1px dashed #d3d1c6;margin:12px 0}
.bill output{font-size:27px;font-weight:800}
.confirm{width:100%;background:#153f34;color:#fffcf3;border-radius:12px;padding:12px;font-weight:700}
.confirm:hover,.stepper button:hover:enabled{background:#2b624f}
#receipt{text-align:center;min-height:21px;margin-top:7px;color:#205340}
@media(max-width:640px){main{grid-template-columns:1fr;border-radius:0;max-width:440px}svg{height:clamp(105px,22vh,190px);margin:8px 0 26px}.art:after{height:18px;background-size:36px 36px}section{padding-top:14px}h1{font-size:26px;margin:3px 0}.order{margin:12px 0}.ticket{margin-bottom:12px}}`,
  js: `const price = 25, threshold = 40, saving = 10;
const el = key => document.querySelector('[data-testid="' + key + '"]');
let qty = 1, applied = false;
const money = n => '¥' + n;
document.getElementById('price').textContent = money(price) + ' / 杯';
document.getElementById('offer').textContent = '满 ' + threshold + ' 减 ' + saving;
function render() {
  const subtotal = price * qty;
  const eligible = subtotal >= threshold;
  if (!eligible) applied = false;
  el('minus').disabled = qty <= 1;
  el('plus').disabled = qty >= 99;
  el('qty').textContent = qty;
  el('coupon').disabled = !eligible;
  el('coupon').setAttribute('aria-pressed', String(applied));
  document.getElementById('hint').textContent = !eligible ? '还差 ' + money(threshold - subtotal) : applied ? '已用券 · 取消' : '使用优惠券';
  el('subtotal').textContent = money(subtotal);
  el('discount').textContent = applied ? '−' + money(saving) : money(0);
  el('total').textContent = money(subtotal - (applied ? saving : 0));
  document.getElementById('receipt').textContent = '';
}
el('plus').onclick = () => { if (qty < 99) qty++; render(); };
el('minus').onclick = () => { if (qty > 1) qty--; render(); };
el('coupon').onclick = () => { applied = !applied; render(); };
el('order').onclick = () => {
  document.getElementById('receipt').textContent = '已模拟下单 · ' + qty + ' 杯 · ' + el('total').textContent + '，未扣款';
};
render();`,
};

const blossom = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-160 -160 320 320" role="img" aria-label="几何花朵">
  <circle r="149" fill="none" stroke="#b0aed5" stroke-dasharray="2 7"/>
  <g id="flower">${Array.from(
    { length: 12 },
    (_, i) =>
      `<g transform="rotate(${i * 30})"><ellipse cx="0" cy="-78" rx="22" ry="59" fill="#6557dc"/><ellipse cx="0" cy="-39" rx="10" ry="32" fill="#ff9274"/></g>`,
  ).join("")}<circle r="20" fill="#ffcc52"/></g>
</svg>`;

const garden: AppCode = {
  html: `<main>
  <div class="art">${blossom.replace(/<g id="flower">.*<\/g>/, '<g id="flower"></g>')}</div>
  <section>
    <small>BLOOM　/　01</small>
    <h1>万花工坊</h1>
    <p>旋转花瓣，设计一枚属于你的花纹。</p>
    <div class="swatches" aria-label="选择配色">
      <button data-testid="violet">晚霞</button>
      <button data-testid="mint">青柠</button>
      <button data-testid="peach">杏桃</button>
    </div>
    <label>花瓣数 <output id="count"></output><input data-testid="petals" type="range" min="5" max="26" value="12"></label>
    <label>倾斜角度 <output id="angle"></output><input data-testid="twist" type="range" min="-50" max="50" value="18"></label>
    <button id="shuffle" data-testid="shuffle">✳　换一朵</button>
  </section>
</main>`,
  css: `*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,sans-serif;display:grid;min-height:100vh;place-items:center;color:#222043;background:#eeeefa}
main{background:#fff;display:grid;width:min(100%,860px);grid-template-columns:53% 1fr;border-radius:24px;overflow:hidden;box-shadow:0 20px 60px #382d7b13}
.art{display:grid;place-items:center;background:var(--paper);transition:background .3s}
svg{width:96%;max-height:450px}
section{padding:clamp(20px,4vw,42px)}
small{letter-spacing:3px;font-size:11px;font-weight:700;color:#635e85}
h1{font-size:32px;margin:8px 0 0}
p{font-size:14px;color:#716c89;margin:3px 0 22px}
.swatches{display:flex;gap:7px}
button{cursor:pointer;font:inherit;flex:1;background:white;color:inherit;border:1px solid #dedee8;border-radius:22px;padding:9px 3px;font-size:13px}
button:before{display:inline-block;content:"";width:13px;height:13px;vertical-align:-2px;margin-right:6px;background:var(--color);border-radius:50%}
button[aria-pressed=true]{border-color:#222043;box-shadow:inset 0 0 0 1px}
button:hover{background:#f4f4fd}
label{display:block;margin-top:20px;font-size:14px;font-weight:600}
output{float:right;font-variant-numeric:tabular-nums}
input{display:block;width:100%;margin:5px 0 0;accent-color:#39335e;height:24px;cursor:pointer}
#shuffle{margin-top:23px;width:100%;background:#252342;color:#fff;font-size:15px;padding:11px 0}
#shuffle:before{display:none}
#shuffle:hover{background:#473c72}
@media(max-width:660px){main{grid-template-columns:1fr;border-radius:0;max-width:455px}svg{height:clamp(170px,38vh,320px)}h1{font-size:26px;margin-top:2px}label,#shuffle{margin-top:12px}p{margin-bottom:13px}}`,
  js: `const palettes = [
  ['#6557dc','#ff9274','#ffcc52','#e5e1ff'],
  ['#167565','#b6de40','#ff9274','#def6df'],
  ['#ed5f38','#ffcc52','#6044c2','#ffe3d8']
];
const buttons = document.querySelectorAll('.swatches button');
const [petals, twist] = document.querySelectorAll('input');
const flower = document.getElementById('flower');
let palette = 0;
function draw(){
  const n = Number(petals.value), a = Number(twist.value);
  const [base, accent, center, background] = palettes[palette];
  document.body.style.setProperty('--paper', background);
  document.getElementById('count').textContent = n;
  document.getElementById('angle').textContent = a + '°';
  buttons.forEach((button,i) => {
    button.style.setProperty('--color', palettes[i][0]);
    button.setAttribute('aria-pressed', String(palette === i));
  });
  const layers = [1,.62,.37].map((s,layer) => {
    const fill = [base, accent, base][layer];
    const leaves = Array.from({length:n}, (_,i) => {
      const angle = i * 360/n + layer * 180/n;
      return '<ellipse transform="rotate('+angle+') rotate('+a+' 0 -78)" cy="-78" rx="'+Math.min(42,250/n)+'" ry="59"/>';
    });
    return '<g transform="scale('+s+')" fill="'+fill+'">'+leaves.join('')+'</g>';
  });
  flower.innerHTML = layers.join('')+'<circle r="21" fill="'+center+'"/><circle r="9" fill="'+base+'"/>';
}
buttons.forEach((button,i) => button.onclick = () => { palette = i; draw(); });
petals.oninput = twist.oninput = draw;
document.getElementById('shuffle').onclick = () => {
  palette = (palette + 1) % palettes.length;
  petals.value = 5 + Math.floor(Math.random()*22);
  twist.value = Math.floor(Math.random()*101) - 50;
  draw();
};
draw();`,
};

const scope = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 244" fill="none">
  <circle cx="142" cy="118" r="108" fill="#e2faf1"/>
  <ellipse cx="144" cy="216" rx="114" ry="12" fill="#6bb4aa"/>
  <g stroke="#14374b" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
    <path d="M116 169h48l7 33h22l5 11H82l6-11h22Z" fill="#f9c35f"/>
    <rect x="22" y="40" width="236" height="146" rx="24" fill="#43848a"/>
    <rect x="22" y="32" width="236" height="145" rx="24" fill="#fff8df"/>
    <rect x="35" y="45" width="181" height="118" rx="14" fill="#123c4c"/>
    <path d="M66 48v112m30-112v112m30-112v112m30-112v112m30-112v112M38 75h175M38 105h175M38 135h175" stroke="#2e6269" stroke-width="2"/>
    <path d="M46 110h32l14-26 13 57 20-78 18 63 11-16h42" stroke="#83f5d6" stroke-width="7"/>
    <circle cx="193" cy="110" r="9" fill="#ffda64" stroke="none"/>
    <circle cx="236" cy="69" r="10" fill="#ffad76"/>
    <circle cx="236" cy="100" r="10" fill="#a5eee3"/>
    <path d="M230 137h12m-12 11h12"/>
  </g>
</svg>`;

const inspector: AppCode = {
  html: `<main>
  <header>
    <svg aria-hidden="true" viewBox="0 0 36 36"><rect width="36" height="36" rx="10" fill="#123c4c"/><path d="M5 19h6l4-10 5 18 4-8h7" stroke="#83f5d6" stroke-width="2.6" stroke-linejoin="round" fill="none"/></svg>
    <h1>请求观测台</h1><span>本地分析</span>
  </header>
  <section class="panel">
    <div class="tools">
      <select aria-label="服务" data-testid="service"></select>
      <label title="同一服务、同一请求 ID 只保留最新记录"><input type="checkbox" data-testid="dedup"> 请求去重</label>
    </div>
    <div class="stats" aria-live="polite">
      <div>请求总数<strong data-testid="total"></strong></div>
      <div>5xx 失败率<strong data-testid="rate"></strong></div>
      <div>平均耗时 <small>ms</small><strong data-testid="mean"></strong></div>
    </div>
    <div class="scroll">
      <table aria-label="请求明细">
        <thead><tr><th>时间</th><th>服务</th><th>请求 ID</th><th>状态</th><th>耗时 (ms)</th></tr></thead>
        <tbody data-testid="rows"></tbody>
      </table>
    </div>
    <p id="empty" hidden>暂无请求，请在下方载入日志。</p>
  </section>
  <div class="tools">
    <label for="source">JSON 日志</label>
    <button id="reset">恢复示例</button><button data-testid="apply">应用日志</button>
  </div>
  <textarea id="source" data-testid="logs" spellcheck="false" rows="4"></textarea>
  <p id="message" role="alert" hidden></p>
  <footer>请只使用虚构数据。去重时取同服务、同请求 ID 的最新记录，同一时间以输入靠后的记录为准。</footer>
</main>`,
  css: `*{box-sizing:border-box}
body{margin:0;background:#f2f7f8;color:#14374b;font:14px/1.45 system-ui,sans-serif}
main{max-width:940px;margin:auto;padding:clamp(12px,3vw,28px)}
header,.tools,label{display:flex;align-items:center;gap:9px}
header svg{width:36px}
h1{font-size:21px;margin:0;letter-spacing:.025em}
header span{margin-left:auto;border:1px solid #b6dfd6;background:#e1f5ef;color:#176655;padding:3px 10px;border-radius:18px;font-size:12px}
section{background:white;border:1px solid #d9e5eb;border-radius:16px;overflow:hidden;margin:16px 0;box-shadow:0 7px 18px #123c4c08}
section .tools{justify-content:space-between;padding:14px}
button,select,textarea{font:inherit;color:inherit;border:1px solid #cedde4;border-radius:8px;background:white;padding:7px 11px}
button,select,input{cursor:pointer}
select{max-width:53%}
label{gap:6px;font-weight:570}
input{accent-color:#08715f;width:17px;height:17px;margin:0}
.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:14px 0 18px;background:#123c4c;color:#c8e6eb;font-size:13px}
.stats div{padding:0 clamp(8px,3vw,24px);overflow-wrap:anywhere}
.stats div+div{border-left:1px solid #376171}
strong{display:block;color:#fff;font-size:clamp(20px,4vw,30px);font-weight:600;font-variant-numeric:tabular-nums}
[data-testid=rate]{color:#ffda82}
[data-testid=mean]{color:#83f5d6}
.scroll{overflow:auto;max-height:320px}
table{border-collapse:collapse;width:100%;white-space:nowrap;text-align:left;font-size:13px}
th,td{padding:10px 14px;border-bottom:1px solid #e9f0f2}
th{position:sticky;top:0;background:#f3f8fa;color:#4a6878;font-weight:500}
td{font:13px ui-monospace,monospace}
tr:last-child td{border:0}
td span{padding:2px 7px;border-radius:5px;background:#daf5ed;color:#116256}
td .fault{color:#a33721;background:#ffe7db}
td:last-child,th:last-child{text-align:right}
tr:hover{background:var(--surface,#effaf9)}
#reset{margin-left:auto}
[data-testid=apply]{background:#126a61;border-color:#126a61;color:white}
button:hover{filter:brightness(.93)}
textarea{display:block;resize:vertical;width:100%;margin:8px 0;font:12px/1.6 ui-monospace,monospace}
:focus-visible{outline:2px solid #118774;outline-offset:2px}
footer,p{color:#506a78;font-size:12px}
#message{color:#aa3225}
#empty{text-align:center;padding:8px}
@media(max-width:430px){body,.stats{font-size:12px}.tools{gap:6px}button,select{padding:7px}th,td{padding:9px 10px}.stats div{padding:0 8px}strong{font-size:19px}}`,
  js: `const el = name => document.querySelector('[data-testid="' + name + '"]');
const source = el('logs'), service = el('service'), dedup = el('dedup');
const message = document.getElementById('message');
const sample = [
  {at:'2026-01-12T10:00:01Z',service:'checkout',requestId:'A',status:503,ms:820},
  {at:'2026-01-12T10:00:02Z',service:'checkout',requestId:'A',status:200,ms:115},
  {at:'2026-01-12T10:00:03Z',service:'checkout',requestId:'B',status:500,ms:430},
  {at:'2026-01-12T10:00:04Z',service:'catalog',requestId:'C',status:200,ms:64}
];
let raw = [];
const failed = r => r.status >= 500 && r.status <= 599;
function render() {
  let list = raw.filter(r => service.value === '*' || r.service === service.value);
  if (dedup.checked) {
    const latest = new Map();
    for (const row of list) {
      const key = JSON.stringify([row.service, row.requestId]);
      const prior = latest.get(key);
      if (!prior || Date.parse(row.at) >= Date.parse(prior.at)) latest.set(key, row);
    }
    list = Array.from(latest.values());
  }
  const n = list.length;
  el('total').textContent = n;
  el('rate').textContent = n ? (100 * list.filter(failed).length / n).toFixed(1) + '%' : '—';
  el('mean').textContent = n ? (list.reduce((sum,r) => sum + r.ms, 0) / n).toFixed(1) : '—';
  const body = el('rows');
  body.replaceChildren();
  for (const r of list) {
    const tr = body.insertRow();
    tr.dataset.requestId = r.requestId;
    tr.dataset.status = r.status;
    for (const value of [r.at, r.service, r.requestId]) tr.insertCell().textContent = value;
    const badge = document.createElement('span');
    badge.textContent = r.status;
    if (failed(r)) badge.className = 'fault';
    tr.insertCell().append(badge);
    tr.insertCell().textContent = r.ms;
  }
  document.getElementById('empty').hidden = n > 0;
}
function applyLogs() {
  try {
    const data = JSON.parse(source.value);
    if (!Array.isArray(data) || !data.every(r => r && typeof r.at === 'string' &&
      Number.isFinite(Date.parse(r.at)) && typeof r.service === 'string' &&
      typeof r.requestId === 'string' && Number.isInteger(r.status) &&
      Number.isFinite(r.ms) && r.ms >= 0)) throw Error();
    raw = data;
  } catch {
    message.textContent = '无法载入。请检查 JSON 数组和每行的 at、service、requestId、status、ms。上方保留上次结果。';
    message.hidden = false;
    return;
  }
  message.hidden = true;
  service.replaceChildren(new Option('全部服务', '*'));
  for (const name of new Set(raw.map(r => r.service))) service.add(new Option(name, name));
  service.value = '*';
  render();
}
function reset() {
  source.value = '[\\n' + sample.map(r => JSON.stringify(r)).join(',\\n') + '\\n]';
  dedup.checked = false;
  applyLogs();
}
el('apply').addEventListener('click', applyLogs);
document.getElementById('reset').addEventListener('click', reset);
service.addEventListener('change', render);
dedup.addEventListener('change', render);
reset();`,
};

export const gallery = [
  {
    id: "coffee",
    title: "咖啡点单",
    description: "试试加一杯，再用满减券",
    cover: cup,
    code: coffee,
  },
  {
    id: "garden",
    title: "万花工坊",
    description: "调一调花瓣、角度和配色",
    cover: blossom,
    code: garden,
  },
  {
    id: "inspector",
    title: "请求观测台",
    description: "筛选服务，核对去重结果",
    cover: scope,
    code: inspector,
  },
];
