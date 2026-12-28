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
  html: "",
  js: "",
  css: `*{box-sizing:border-box}
body{margin:0;display:grid;place-items:center;min-height:100vh;background:#eee9d9;color:#153f34;font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
#root{width:min(100%,820px)}
main{width:100%;display:grid;grid-template-columns:43% 1fr;overflow:hidden;background:#fffcf3;border-radius:24px;box-shadow:0 15px 45px #3c382119}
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
@media(max-width:640px){#root{max-width:440px}main{grid-template-columns:minmax(0,1fr);border-radius:0}svg{height:clamp(105px,22vh,190px);margin:8px 0 26px}.art:after{height:18px;background-size:36px 36px}section{padding-top:14px}h1{font-size:26px;margin:3px 0}.order{margin:12px 0}.ticket{margin-bottom:12px}}`,
  react: {
    app: `import React, { useState } from "react";
import View from "./components/View.jsx";
import { bill, updateOrder } from "./logic.js";

export default function App() {
  const [order, setOrder] = useState({ qty: 1, applied: false, ordered: false });
  const dispatch = action => setOrder(current => updateOrder(current, action));

  return <View order={order} bill={bill(order)} dispatch={dispatch} />;
}
`,
    view: `import React from "react";

const money = n => "¥" + n;

function Cup() {
  return (
    ${cup.replaceAll("stroke-width", "strokeWidth").replaceAll("stroke-linejoin", "strokeLinejoin").replaceAll("stroke-linecap", "strokeLinecap").replaceAll("\n", "\n    ")}
  );
}

export default function View({ order, bill, dispatch }) {
  const { qty, applied, ordered } = order;
  const { price, threshold, saving, subtotal, eligible, discount, total } = bill;

  return (
    <main>
      <div className="art"><Cup /></div>
      <section>
        <small>角落咖啡　/　CORNER COFFEE</small>
        <h1>燕麦拿铁</h1>
        <p>中度烘焙 · 榛果与焦糖风味</p>
        <div className="line order">
          <b id="price">{money(price)} / 杯</b>
          <div className="stepper">
            <button data-testid="minus" aria-label="减少一杯"
              disabled={qty <= 1} onClick={() => dispatch("minus")}>−</button>
            <output data-testid="qty">{qty}</output>
            <button data-testid="plus" aria-label="增加一杯"
              disabled={qty >= 99} onClick={() => dispatch("plus")}>+</button>
          </div>
        </div>
        <button data-testid="coupon" className="line ticket" aria-pressed={applied}
          disabled={!eligible} onClick={() => dispatch("coupon")}>
          <b id="offer">满 {threshold} 减 {saving}</b>
          <span id="hint">
            {!eligible ? "还差 " + money(threshold - subtotal) : applied ? "已用券 · 取消" : "使用优惠券"}
          </span>
        </button>
        <div className="line">
          <span>商品小计</span><span data-testid="subtotal">{money(subtotal)}</span>
        </div>
        <div className="line">
          <span>优惠</span><span data-testid="discount">{discount > 0 && "−"}{money(discount)}</span>
        </div>
        <div className="line bill">
          <strong>应付</strong><output data-testid="total">{money(total)}</output>
        </div>
        <button className="confirm" data-testid="order" onClick={() => dispatch("order")}>
          模拟下单
        </button>
        <p id="receipt" role="status">
          {ordered && "已模拟下单 · " + qty + " 杯 · " + money(total) + "，未扣款"}
        </p>
      </section>
    </main>
  );
}
`,
    logic: `const price = 25;
const threshold = 40;
const saving = 10;

export function bill({ qty, applied }) {
  const subtotal = price * qty;
  const eligible = subtotal >= threshold;
  const discount = eligible && applied ? saving : 0;
  return { price, threshold, saving, subtotal, eligible, discount, total: subtotal - discount };
}

export function updateOrder(order, action) {
  if (action === "order") return { ...order, ordered: true };
  const delta = action === "plus" ? 1 : action === "minus" ? -1 : 0;
  const qty = Math.min(99, Math.max(1, order.qty + delta));
  const wantsCoupon = action === "coupon" ? !order.applied : order.applied;
  // Crossing back below the threshold cancels the coupon until the next explicit click.
  return { qty, applied: bill({ qty }).eligible && wantsCoupon, ordered: false };
}
`,
  },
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
  html: "",
  js: "",
  css: "",
  files: {
    "src/App.jsx": `import React, { useState } from "react";
import Flower from "./components/Flower.jsx";
import Controls from "./components/Controls.jsx";
import { palettes } from "./data/palettes.js";

export default function App() {
  const [petals, setPetals] = useState(12);
  const [twist, setTwist] = useState(18);
  const [palette, setPalette] = useState(0);

  function shuffle() {
    setPalette(current => (current + 1) % palettes.length);
    setPetals(5 + Math.floor(Math.random() * 22));
    setTwist(Math.floor(Math.random() * 101) - 50);
  }

  return (
    <main>
      <Flower petals={petals} twist={twist} colors={palettes[palette]} />
      <Controls
        palettes={palettes} palette={palette} setPalette={setPalette}
        petals={petals} setPetals={setPetals}
        twist={twist} setTwist={setTwist}
        shuffle={shuffle}
      />
    </main>
  );
}
`,
    "src/components/Flower.jsx": `import React from "react";
import { petalLayers } from "../lib/petals.js";

export default function Flower({ petals, twist, colors }) {
  const layers = petalLayers(petals, twist, colors);
  return (
    <div className="art" style={{ "--paper": colors.background }}>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-160 -160 320 320" role="img" aria-label="几何花朵">
        <circle r="149" fill="none" stroke="#b0aed5" strokeDasharray="2 7" />
        <g id="flower">
          {layers.map(({ scale, fill, width, rotations }) => (
            <g key={scale} transform={"scale(" + scale + ")"} fill={fill}>
              {rotations.map((transform, i) => (
                <ellipse key={i} transform={transform} cy="-78" rx={width} ry="59" />
              ))}
            </g>
          ))}
          <circle r="21" fill={colors.center} />
          <circle r="9" fill={colors.base} />
        </g>
      </svg>
    </div>
  );
}
`,
    "src/components/Controls.jsx": `import React from "react";
import Swatches from "./controls/Swatches.jsx";

export default function Controls({
  palettes, palette, setPalette, petals, setPetals, twist, setTwist, shuffle
}) {
  return (
    <section>
      <small>BLOOM　/　01</small>
      <h1>万花工坊</h1>
      <p>旋转花瓣，设计一枚属于你的花纹。</p>
      <Swatches items={palettes} value={palette} onChange={setPalette} />
      <label>花瓣数 <output id="count">{petals}</output>
        <input data-testid="petals" type="range" min="5" max="26" value={petals}
          onChange={event => setPetals(event.target.valueAsNumber)} />
      </label>
      <label>倾斜角度 <output id="angle">{twist}°</output>
        <input data-testid="twist" type="range" min="-50" max="50" value={twist}
          onChange={event => setTwist(event.target.valueAsNumber)} />
      </label>
      <button id="shuffle" data-testid="shuffle" onClick={shuffle}>✳　换一朵</button>
    </section>
  );
}
`,
    "src/components/controls/Swatches.jsx": `import React from "react";
import clsx from "clsx";

export default function Swatches({ items, value, onChange }) {
  return (
    <div className="swatches" role="group" aria-label="选择配色">
      {items.map((item, i) => (
        <button key={item.id} data-testid={item.id}
          className={clsx("swatch", { "is-active": value === i })}
          aria-pressed={value === i} style={{ "--color": item.base }}
          onClick={() => onChange(i)}>
          {item.name}
        </button>
      ))}
    </div>
  );
}
`,
    "src/data/palettes.js": `export const palettes = [
  { id: "violet", name: "晚霞", base: "#6557dc", accent: "#ff9274", center: "#ffcc52", background: "#e5e1ff" },
  { id: "mint", name: "青柠", base: "#167565", accent: "#b6de40", center: "#ff9274", background: "#def6df" },
  { id: "peach", name: "杏桃", base: "#ed5f38", accent: "#ffcc52", center: "#6044c2", background: "#ffe3d8" }
];
`,
    "src/lib/petals.js": `export function petalLayers(count, twist, colors) {
  return [1, 0.62, 0.37].map((scale, layer) => ({
    scale,
    fill: layer === 1 ? colors.accent : colors.base,
    width: Math.min(42, 250 / count),
    rotations: Array.from({ length: count }, (_, i) => {
      const angle = (i + layer / 2) * 360 / count;
      return "rotate(" + angle + ") rotate(" + twist + " 0 -78)";
    })
  }));
}
`,
    "src/styles.css": `*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,sans-serif;display:grid;min-height:100vh;place-items:center;color:#222043;background:#eeeefa}
#root{width:min(100%,860px)}
main{background:#fff;display:grid;width:100%;grid-template-columns:53% 1fr;border-radius:24px;overflow:hidden;box-shadow:0 20px 60px #382d7b13}
.art{display:grid;place-items:center;background:var(--paper);transition:background .3s}
svg{width:96%;max-height:450px}
section{padding:clamp(20px,4vw,42px)}
small{letter-spacing:3px;font-size:11px;font-weight:700;color:#635e85}
h1{font-size:32px;margin:8px 0 0}
p{font-size:14px;color:#716c89;margin:3px 0 22px}
.swatches{display:flex;gap:7px}
.swatch:focus-visible,input:focus-visible,#shuffle:focus-visible{outline:3px solid #6557dc;outline-offset:3px}
button{cursor:pointer;font:inherit;flex:1;background:white;color:inherit;border:1px solid #dedee8;border-radius:22px;padding:9px 3px;font-size:13px}
button:before{display:inline-block;content:"";width:13px;height:13px;vertical-align:-2px;margin-right:6px;background:var(--color);border-radius:50%}
.swatch.is-active{border-color:#222043;box-shadow:inset 0 0 0 1px}
button:hover{background:#f4f4fd}
label{display:block;margin-top:20px;font-size:14px;font-weight:600}
output{float:right;font-variant-numeric:tabular-nums}
input{display:block;width:100%;margin:5px 0 0;accent-color:#39335e;height:24px;cursor:pointer}
#shuffle{margin-top:23px;width:100%;background:#252342;color:#fff;font-size:15px;padding:11px 0}
#shuffle:before{display:none}
#shuffle:hover{background:#473c72}
@media(max-width:660px){#root{max-width:455px}main{grid-template-columns:minmax(0,1fr);border-radius:0}svg{height:clamp(170px,38vh,320px)}h1{font-size:26px;margin-top:2px}label,#shuffle{margin-top:12px}p{margin-bottom:13px}}
`,
  },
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
  html: "",
  js: "",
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
  react: {
    app: `import React, { useState } from "react";
import View from "./components/View.jsx";
import { sample, parseLogs, analyze } from "./logic.js";

const example = "[\\n" + sample.map(row => JSON.stringify(row)).join(",\\n") + "\\n]";

export default function App() {
  const [source, setSource] = useState(example);
  const [logs, setLogs] = useState(sample);
  const [service, setService] = useState("*");
  const [dedup, setDedup] = useState(false);
  const [message, setMessage] = useState("");

  function apply() {
    try {
      setLogs(parseLogs(source));
      setService("*");
      setMessage("");
    } catch {
      setMessage("无法载入。请检查 JSON 数组和每行的 at、service、requestId、status、ms。上方保留上次结果。");
    }
  }

  function reset() {
    setLogs(sample);
    setSource(example);
    setService("*");
    setDedup(false);
    setMessage("");
  }

  return (
    <View
      stats={analyze(logs, service, dedup)}
      services={Array.from(new Set(logs.map(row => row.service)))}
      service={service} setService={setService} dedup={dedup} setDedup={setDedup}
      source={source} setSource={setSource} apply={apply} reset={reset} message={message}
    />
  );
}
`,
    view: `import React from "react";

function Requests({ rows }) {
  return (
    <div className="scroll">
      <table aria-label="请求明细">
        <thead><tr><th>时间</th><th>服务</th><th>请求 ID</th><th>状态</th><th>耗时 (ms)</th></tr></thead>
        <tbody data-testid="rows">
          {rows.map((row, i) => (
            <tr key={i} data-request-id={row.requestId} data-status={row.status}>
              <td>{row.at}</td><td>{row.service}</td><td>{row.requestId}</td>
              <td><span className={row.failed ? "fault" : ""}>{row.status}</span></td>
              <td>{row.ms}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function View({
  stats, services, service, setService, dedup, setDedup, source, setSource, apply, reset, message
}) {
  return (
    <main>
      <header>
        <svg aria-hidden="true" viewBox="0 0 36 36">
          <rect width="36" height="36" rx="10" fill="#123c4c" />
          <path d="M5 19h6l4-10 5 18 4-8h7" stroke="#83f5d6" strokeWidth="2.6" strokeLinejoin="round" fill="none" />
        </svg>
        <h1>请求观测台</h1><span>本地分析</span>
      </header>
      <section className="panel">
        <div className="tools">
          <select aria-label="服务" data-testid="service" value={service}
            onChange={event => setService(event.target.value)}>
            <option value="*">全部服务</option>
            {services.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <label title="同一服务、同一请求 ID 只保留最新记录">
            <input type="checkbox" data-testid="dedup" checked={dedup}
              onChange={event => setDedup(event.target.checked)} /> 请求去重
          </label>
        </div>
        <div className="stats" aria-live="polite">
          <div>请求总数<strong data-testid="total">{stats.rows.length}</strong></div>
          <div>5xx 失败率<strong data-testid="rate">{stats.rate}</strong></div>
          <div>平均耗时 <small>ms</small><strong data-testid="mean">{stats.mean}</strong></div>
        </div>
        <Requests rows={stats.rows} />
        <p id="empty" hidden={stats.rows.length > 0}>暂无请求，请在下方载入日志。</p>
      </section>
      <div className="tools">
        <label htmlFor="source">JSON 日志</label>
        <button id="reset" onClick={reset}>恢复示例</button>
        <button data-testid="apply" onClick={apply}>应用日志</button>
      </div>
      <textarea id="source" data-testid="logs" spellCheck={false} rows={4} value={source}
        onChange={event => setSource(event.target.value)} />
      <p id="message" role="alert" hidden={!message}>{message}</p>
      <footer>请只使用虚构数据。去重时取同服务、同请求 ID 的最新记录，同一时间以输入靠后的记录为准。</footer>
    </main>
  );
}
`,
    logic: `export const sample = [
  { at: "2026-01-12T10:00:01Z", service: "checkout", requestId: "A", status: 503, ms: 820 },
  { at: "2026-01-12T10:00:02Z", service: "checkout", requestId: "A", status: 200, ms: 115 },
  { at: "2026-01-12T10:00:03Z", service: "checkout", requestId: "B", status: 500, ms: 430 },
  { at: "2026-01-12T10:00:04Z", service: "catalog", requestId: "C", status: 200, ms: 64 }
];

export function parseLogs(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data) || !data.every(row =>
    row && typeof row.at === "string" && Number.isFinite(Date.parse(row.at)) &&
    typeof row.service === "string" && typeof row.requestId === "string" &&
    Number.isInteger(row.status) && Number.isFinite(row.ms) && row.ms >= 0
  )) throw new Error("日志格式错误");
  return data;
}

function latestByRequest(rows) {
  const latest = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.service, row.requestId]);
    const prior = latest.get(key);
    if (!prior || Date.parse(row.at) >= Date.parse(prior.at)) latest.set(key, row);
  }
  return Array.from(latest.values());
}

export function analyze(logs, service, dedup) {
  const filtered = logs.filter(row => service === "*" || row.service === service);
  const rows = (dedup ? latestByRequest(filtered) : filtered).map(row => ({
    ...row, failed: row.status >= 500 && row.status <= 599
  }));
  const count = rows.length;
  const failures = rows.filter(row => row.failed).length;
  const elapsed = rows.reduce((sum, row) => sum + row.ms, 0);
  return {
    rows,
    rate: count ? (100 * failures / count).toFixed(1) + "%" : "—",
    mean: count ? (elapsed / count).toFixed(1) : "—"
  };
}
`,
  },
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
