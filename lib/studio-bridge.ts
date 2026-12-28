import { indexJSX, patchJSX } from "./jsx-edit.ts";
import { previewDocument, validateCode, type AppCode, type Check } from "./preview";

export type Target = { selector: string; label: string };
export type Step =
  | { kind: "click"; target: Target }
  | { kind: "input" | "select"; target: Target; value: string }
  | { kind: "check"; target: Target; checked: boolean };
export type Recipe = {
  id: string;
  name: string;
  steps: Step[];
  assertion: { target: Target; expected: string };
};
export type Selection = Target & {
  tag: string;
  text?: string;
  index: number;
  style: Record<string, string>;
};
export type Edit = { target: Selection; text?: string; style: Record<string, string> };
export type Draft = { theme?: number; edits: Edit[] };
export type Mode = "edit" | "record" | "pick" | "idle" | "replay";
export type Notice =
  | { kind: "ready" }
  | { kind: "selected"; item: Selection }
  | { kind: "step"; step: Step }
  | { kind: "result"; target: Target; text: string }
  | { kind: "warning" | "error" | "observed"; text: string }
  | { kind: "done" };

export const themes = [
  {
    name: "海盐蓝",
    bg: "#eff5ff",
    ink: "#172b4e",
    accent: "#2456d7",
    surface: "#ffffff",
    radius: 14,
  },
  {
    name: "松柏绿",
    bg: "#ebf5ee",
    ink: "#163831",
    accent: "#116b55",
    surface: "#fcfffb",
    radius: 8,
  },
  {
    name: "暖陶橙",
    bg: "#fff4e5",
    ink: "#4d281b",
    accent: "#ad4218",
    surface: "#fffdf7",
    radius: 22,
  },
  {
    name: "午夜紫",
    bg: "#151526",
    ink: "#f0eeff",
    accent: "#6845c7",
    surface: "#24243b",
    radius: 12,
  },
];
const safeSelector =
  /^(?:(?:body|#[\w-]+|\[data-testid="[\w-]+"\])(?:>[a-z][a-z0-9-]*:nth-of-type\([1-9]\d*\))*)$/;
export function draftCSS(draft: Draft) {
  const t = draft.theme === undefined ? undefined : themes[draft.theme];
  const css = t
    ? [
        ":root{--primary:" +
          t.accent +
          "!important;--accent:" +
          t.accent +
          "!important;--bg:" +
          t.bg +
          "!important;--text:" +
          t.ink +
          "!important;--surface:" +
          t.surface +
          "!important;--radius:" +
          t.radius +
          "px!important}",
        "html,body,body :is(main,.app,.page,#app){background:" +
          t.bg +
          "!important;color:" +
          t.ink +
          "!important;accent-color:" +
          t.accent +
          "}",
        "body :is(article,.card,.panel,.summary,.box,.sheet,input,textarea,select){background:" +
          t.surface +
          "!important;color:" +
          t.ink +
          "!important;border-radius:" +
          t.radius +
          "px!important}",
        // Preserve explicit contrast on nested badges, charts and dark statistic panels.
        "body :is(h1,h2,h3,h4,p,label){color:" + t.ink + "!important}",
        "body :is(button,.btn) :is(h1,h2,h3,h4,p,label){color:inherit!important}",
        "body :is(button,.btn,[type=submit]){background:" +
          t.accent +
          "!important;color:#fff!important;border-radius:" +
          t.radius +
          "px!important;border-color:" +
          t.accent +
          "!important}",
      ]
    : [];
  for (const {
    target: { selector },
    style,
  } of draft.edits) {
    if (!safeSelector.test(selector)) throw Error("元素定位已失效，请重新选择。");
    const rules = Object.entries(style).map(([key, value]) => {
      if (
        !/^(?:color|background|border-radius|padding|margin|font-size|gap|text-align|font-weight|display|flex-direction)$/.test(
          key,
        ) ||
        !/^(?:#[a-fA-F0-9]{6}|\d{1,3}px|left|center|right|400|700|block|flex|grid|row|column)$/.test(
          value,
        )
      )
        throw Error("无效的样式");
      return key + ":" + value + "!important";
    });
    // Give direct edits precedence over theme rules even for nested elements.
    if (rules.length)
      css.push(selector + ":not(#layer-unused#layer-never){" + rules.join(";") + "}");
  }
  return css.length ? "\n/* Layer */\n" + css.join("\n") : "";
}

export function applyDraft(code: AppCode, draft: Draft): AppCode {
  let html = code.html;
  const changes = draft.edits.filter((e) => e.text !== undefined);
  let files = code.files;
  let react = code.react;
  if (changes.length && files) {
    files = patchJSX(files, changes);
  } else if (changes.length && react) {
    react = patchJSX(react, changes);
  } else if (changes.length) {
    // Only parse in inert template contents. Do not copy the running app's DOM,
    // JS-created nodes, user input or preview instrumentation into saved HTML.
    const template = document.createElement("template");
    template.innerHTML = "<div>" + html + "</div>";
    const root = template.content.firstElementChild;
    if (!root || root.nextSibling) throw Error("页面结构不完整，请使用对话修改。");
    const probe = document.createElement("template");
    const escape = (value: string) =>
      value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    let budget = 36;
    for (const { target, text } of changes) {
      const nodes = root.querySelectorAll(target.selector.replace(/^body>/, ":scope>"));
      const el = target.selector === "body" ? root : nodes.length === 1 ? nodes[0] : null;
      const node = el?.childNodes[target.index];
      if (
        !safeSelector.test(target.selector) ||
        node?.nodeType !== 3 ||
        node.textContent !== target.text ||
        text === undefined ||
        text.length > 500
      )
        throw Error("原始文案已变化，请重新选择或使用对话修改。");
      const before = node.textContent!;
      node.textContent = text;
      // Preserve source formatting, attribute quoting and SVG syntax. Accept a
      // literal replacement only when its DOM matches the exact intended edit.
      const expected = root.innerHTML;
      let patched = "";
      for (const raw of new Set([before, escape(before)])) {
        if (!raw || patched) continue;
        for (
          let at = html.indexOf(raw);
          at !== -1 && budget > 0;
          at = html.indexOf(raw, at + raw.length)
        ) {
          budget--;
          const candidate = html.slice(0, at) + escape(text) + html.slice(at + raw.length);
          probe.innerHTML = "<div>" + candidate + "</div>";
          const parsed = probe.content.firstElementChild;
          if (parsed && !parsed.nextSibling && parsed.innerHTML === expected) {
            patched = candidate;
            break;
          }
        }
      }
      html = patched || expected;
    }
  }
  const css = draftCSS(draft);
  if (files && typeof files["src/styles.css"] !== "string")
    throw Error("缺少必要文件 src/styles.css");
  // Keep nested component CSS and the empty legacy fields byte-for-byte intact.
  const next = files
    ? { ...code, files: { ...files, "src/styles.css": files["src/styles.css"] + css } }
    : { ...code, ...(react ? { react } : {}), html, css: code.css + css };
  if (
    !files &&
    (html.length > 36000 || next.css.length > 36000 || JSON.stringify(next).length > 48000)
  )
    throw Error("修改后源码过长，请减少改动。");
  const check = validateCode(next)[0];
  if (check.status !== "pass") throw Error(check.actual);
  return next;
}

// This bootstrap executes before any generated markup, without exposing the port
// or a host callback on window. Keep as JS so bundles cannot add free variables.
const bootstrap = String.raw`
(()=>{
 const script=document.currentScript
 const id=script.dataset.bridge
 let mode=script.dataset.mode
 script.remove()
 const {port1,port2}=new MessageChannel()
 const send=port1.postMessage.bind(port1)
 parent.postMessage(id,"*",[port2])
 const short=s=>String(s||"").replace(/\s+/g," ").trim()
 const warn=text=>send({kind:"warning",text})
 const original=new WeakMap()
 let observer
 if(mode==="edit") window.addEventListener("layer-static",()=>{
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  for(let n; (n=walker.nextNode());) original.set(n,n.nodeValue)
  observer=new MutationObserver(changes=>{
   for(const change of changes) original.delete(change.target)
  })
  observer.observe(document.body,{subtree:true,characterData:true})
 },{once:true})
 function sensitive(el){
  if(el.closest("[contenteditable]:not([contenteditable=false])")) return true
  if(!el.matches("input,textarea,select")) return false
  const description=[el.type,el.name,el.id,el.autocomplete,el.placeholder,el.getAttribute("aria-label"),
    ...(Array.from(el.labels||[]).map(l=>l.innerText))].join(" ")
  return (el.matches("input")&&!/^(text|search|number|range|checkbox|radio|button|submit|reset)$/.test(el.type))
   || /pass|pwd|secret|token|key|card|phone|tel\b|mail|cvc|cvv|ssn|otp|pin(?:code|\b)|credit|address|user[-_ ]?name|auth|cookie|mobile|one-time-code|cc-|身份证|姓名|地址|电话|手机|邮箱|密码|口令|密钥|验证码|信用卡|银行卡/i.test(description)
 }
 const privateValue=value=>/@|(?:\d[ -]*){11,}|(?:bearer|password|api[-_]?key|secret|token)\s*["':= ]|\bsk-[\w-]{8}/i.test(value)
 const unique=selector=>{
  const matches=document.querySelectorAll(selector)
  return matches.length===1?matches[0]:null
 }
 function target(el){
  const parts=[]
  for(let p=el;p;p=p.parentElement){
   if(p===document.body){parts.unshift("body");break}
   const test=p.getAttribute("data-testid")
   const anchor=test&&/^[\w-]+$/.test(test)?'[data-testid="'+test+'"]':/^[A-Za-z_][\w-]*$/.test(p.id)?"#"+p.id:""
   if(anchor&&unique(anchor)===p){parts.unshift(anchor);break}
   let index=1
   for(let sib=p.previousElementSibling;sib;sib=sib.previousElementSibling)
     if(sib.localName===p.localName) index++
   parts.unshift(p.localName+":nth-of-type("+index+")")
  }
  const selector=parts.join(">")
  if(selector.length>240||unique(selector)!==el||!/^(?:body|#|\[data-testid=)/.test(selector))
   throw Error("无法稳定定位该元素，请选择另一处。")
  const name=el.getAttribute("aria-label")||(!el.matches("input,textarea,select")&&el.innerText)||el.id||el.localName
  const label=short(name)
  return {selector,label:(!label||privateValue(label)?el.localName:label).slice(0,48)}
 }
 function read(el){
  if(!el) throw Error("找不到唯一匹配的结果")
  if(!el.getClientRects().length||el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))
    throw Error("结果不可见")
  if(el.closest("input,textarea,select,[contenteditable]")||el.querySelector("input,textarea,select,[contenteditable]"))
    throw Error("请单独选择结果文字，避开表单")
  const text=short(el.innerText)
  if(!text||text.length>240||privateValue(text)) throw Error("请选择 1–240 字的非敏感结果文字")
  return text
 }
 let selected,hover,style,box
 function outline(el){
  if(!box){
   box=document.createElement("div")
   box.setAttribute("aria-hidden","true")
   box.style.cssText="position:fixed!important;z-index:2147483647!important;pointer-events:none!important;border:2px solid #3459ef!important;background:#3459ef13!important;border-radius:4px!important;margin:0!important;padding:0!important;box-sizing:border-box!important"
   document.documentElement.append(box)
  }
  box.hidden=!el
  if(!el)return
  const r=el.getBoundingClientRect()
  Object.assign(box.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"})
 }
 function inspect(el){
  const style={}
  const computed=getComputedStyle(el)
  for(const name of ["color","background-color","font-size","padding-top","margin-top","border-top-left-radius","gap","text-align","font-weight","display","flex-direction"])
   style[name]=computed.getPropertyValue(name).slice(0,60)
  const nodes=Array.from(el.childNodes)
  const texts=nodes.filter(n=>n.nodeType===3&&n.nodeValue.trim())
  const node=texts.length===1?texts[0]:null
  const text=node&&original.get(node)
  const editable=typeof text==="string"&&text.length<=500&&(node.nodeValue===text||previous.some(p=>p.node===node))&&!el.closest("script,style,textarea,select,option,[contenteditable]")
  selected=el
  outline(el)
  send({kind:"selected",item:{...target(el),tag:el.localName,style,index:editable?nodes.indexOf(node):-1,text:editable?text:undefined}})
 }
 const picking=()=>mode==="edit"||mode==="pick"
 function pick(e){
  if(!(e.target instanceof Element)||!document.body.contains(e.target))return null
  const el=e.target.closest("svg")||e.target
  // A decorative ring may cover the numeric output even where the SVG is transparent.
  // Consider only result labels under this point, then run normal visibility and privacy checks.
  if(mode==="pick"&&el.localName==="svg"){
   const hit=document.elementsFromPoint(e.clientX,e.clientY)
     .find(node=>node!==el&&!el.contains(node)&&document.body.contains(node)&&!node.closest("svg")&&node.matches("output,[role=status],[data-testid]")&&short(node.innerText))
   if(hit)return hit
   for(const node of el.parentElement?.querySelectorAll("output,[role=status]")||[]){
    const r=node.getBoundingClientRect()
    if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return node
   }
  }
  return el
 }
 window.addEventListener("pointermove",e=>{if(picking()) outline(hover=pick(e))},true)
 window.addEventListener("pointerout",e=>{if(picking()&&!e.relatedTarget){hover=null;outline(selected)}},true)
 const refresh=()=>{if(picking())outline(hover||selected)}
 window.addEventListener("scroll",refresh,true)
 window.addEventListener("resize",refresh)
 for(const name of ["pointerdown","mousedown","pointerup","mouseup","submit","keydown"])
  window.addEventListener(name,e=>{
   if(!picking())return
   e.preventDefault()
   e.stopImmediatePropagation()
   if(name==="pointerup"&&mode==="edit"&&e.isTrusted&&pick(e)?.matches(":disabled")){
    try{inspect(pick(e))}catch(error){warn(error.message)}
   }
  },true)
 window.addEventListener("click",e=>{
  if(picking()){
   e.preventDefault();e.stopImmediatePropagation()
   if(!e.isTrusted)return
   const el=pick(e)
   if(!el)return
   try{
    if(mode==="edit")inspect(el)
    else {
     const text=read(el)
     selected=el
     outline(el)
     send({kind:"result",target:target(el),text})
    }
   }catch(error){warn(error.message)}
  }else if(mode==="record"&&e.isTrusted){
   const el=e.target.closest("button,a,[role=button],[role=tab],[role=switch],label,input,textarea,select")||e.target
   if(el.matches("label,textarea,select,option,input:not([type=submit],[type=button],[type=reset])")||sensitive(el))return
   try{send({kind:"step",step:{kind:"click",target:target(el)}})}catch(error){warn(error.message)}
  }
 },true)
 function record(e){
  if(mode!=="record"||!e.isTrusted)return
  const el=e.target
  if(sensitive(el)){warn("已跳过敏感或不支持的输入框，请仅使用虚构数据。");return}
  if(!el.matches("textarea,select,input"))return
  const check=el.matches("input[type=checkbox],input[type=radio]")
  const select=el.matches("select")
  if((check||select)!==(e.type==="change"))return
  if(select&&el.multiple){warn("不支持多选列表，请重新录制。");return}
  if(!check&&(el.value.length>500||privateValue(el.value))){warn("输入过长或含敏感信息，请修改后重新录制。");return}
  try{
   const action=check?{kind:"check",checked:el.checked}:{kind:select?"select":"input",value:el.value}
   send({kind:"step",step:{...action,target:target(el)}})
  }catch(error){warn(error.message)}
 }
 window.addEventListener("input",record,true)
 window.addEventListener("change",record,true)
 function play(step) {
  const el=unique(step.target.selector)
  if(!el) throw Error("找不到唯一匹配的元素")
  if(!el.getClientRects().length||el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))throw Error("元素不可见")
  if(el.matches(":disabled,[aria-disabled=true]")||el.closest("[inert]")||sensitive(el))throw Error("此控件不可用")
  el.scrollIntoView({block:"nearest",behavior:"instant"})
  if(step.kind==="click")el.click()
  else if(step.kind==="check"){
   if(!el.matches("input[type=checkbox],input[type=radio]"))throw Error("开关类型已改变")
   if(el.checked!==step.checked)el.click()
   if(el.checked!==step.checked)throw Error("开关状态未生效")
  }else{
   if(!el.matches(step.kind==="select"?"select":"input,textarea")||el.readOnly||privateValue(step.value))throw Error("输入框已改变或不支持该值")
   const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value")?.set
   if(setter)setter.call(el,step.value)
   else el.value=step.value
   if(el.value!==step.value)throw Error("该选项或输入值不可用")
   for(const type of ["input","change"])el.dispatchEvent(new Event(type,{bubbles:true}))
  }
  send({kind:"done"})
 }
 let previous=[]
 function edit(update){
  if(!style){style=document.createElement("style");document.head.append(style)}
  style.textContent=update.css
  for(const entry of previous){
   if(entry.node.isConnected)entry.node.nodeValue=entry.before
  }
  previous=[]
  for(const {selector,index,text,before} of update.changes){
   const node=unique(selector)?.childNodes[index]
   if(!node||original.get(node)!==before){warn("这段文字已由程序更新，请改用对话修改。");continue}
   previous.push({node,before})
   node.nodeValue=text
  }
  observer?.takeRecords()
  refresh()
 }
 port1.onmessage=({data})=>{
  try{
   if(data.kind==="ping")send({kind:"pong"})
   if(mode==="edit"&&data.kind==="edit")edit(data)
   if(mode==="edit"&&data.kind==="parent"&&selected?.parentElement&&selected!==document.body)inspect(selected.parentElement)
   if(["idle","pick","record"].includes(mode)&&data.kind==="mode"){
    mode=data.mode
    selected=hover=null
    if(box)outline(null)
   }
   if(mode==="replay"&&data.kind==="step")play(data.step)
   if(mode==="replay"&&data.kind==="read")send({kind:"observed",text:read(unique(data.selector))})
  }catch(error){send({kind:"error",text:short(error.message).slice(0,160)})}
 }
 window.addEventListener("load",()=>send({kind:"ready"}),{once:true})
})()
`;

export function connectCanvas(
  frame: HTMLIFrameElement,
  code: AppCode,
  mode: Mode,
  receive: (msg: Notice) => void,
  lost: () => void,
) {
  const id = crypto.randomUUID();
  let port: MessagePort | undefined;
  let closed = false;
  const sources = code.files ?? code.react;
  let literalAt: ReturnType<typeof indexJSX> | undefined;
  let last = Date.now();
  const tick = window.setInterval(() => {
    if (Date.now() - last > 5500) {
      close();
      lost();
    } else port?.postMessage({ kind: "ping" });
  }, 1500);
  function close() {
    closed = true;
    window.clearInterval(tick);
    window.removeEventListener("message", connect);
    port?.close();
  }
  function connect(event: MessageEvent) {
    if (
      closed ||
      port ||
      event.source !== frame.contentWindow ||
      event.origin !== "null" ||
      event.data !== id ||
      event.ports.length !== 1
    )
      return;
    window.removeEventListener("message", connect);
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (closed || typeof data?.kind !== "string") return;
      last = Date.now();
      if (data.kind === "pong") return;
      if (
        data.kind === "selected" &&
        (!safeSelector.test(data.item?.selector) ||
          typeof data.item?.tag !== "string" ||
          typeof data.item?.label !== "string" ||
          typeof data.item?.style !== "object")
      ) {
        receive({ kind: "warning", text: "无法定位该元素，请重新点选。" });
        return;
      }
      if (data.kind === "selected" && mode === "edit" && sources && data.item.text !== undefined) {
        // A text node visible at mount may come from state or a mapped list.
        // Leave styles editable but hide the text control when the source is ambiguous.
        try {
          literalAt ??= indexJSX(sources);
          if (!literalAt(data.item)) data.item = { ...data.item, text: undefined, index: -1 };
        } catch {
          data.item = { ...data.item, text: undefined, index: -1 };
        }
      }
      receive(data);
    };
    port.onmessageerror = () => {
      close();
      lost();
    };
  }
  window.addEventListener("message", connect);
  frame.setAttribute("sandbox", "allow-scripts");
  frame.referrerPolicy = "no-referrer";
  const start =
    '<script data-bridge="' + id + '" data-mode="' + mode + '">' + bootstrap + "</script>";
  const capture =
    '<script>document.currentScript.remove();window.dispatchEvent(new Event("layer-static"))</script>';
  let doc = previewDocument(code).replace("<style>", () => start + "<style>");
  if (mode === "edit" && sources)
    doc = doc.replace(/<\/body><\/html>$/, () => capture + "</body></html>");
  else if (mode === "edit")
    doc = doc.replace(
      "<body>" + code.html + "<script>",
      () => "<body>" + code.html + capture + "<script>",
    );
  frame.srcdoc = doc;
  return {
    close,
    send: (data: object) => {
      if (!closed) port?.postMessage(data);
    },
  };
}

type ReplayOptions = {
  mount?: HTMLElement;
  onStep?: (index: number) => void;
  delay?: number;
  signal?: AbortSignal;
};
export async function replayRecipe(
  code: AppCode,
  recipe: Recipe,
  options: ReplayOptions = {},
): Promise<Check> {
  const start = Date.now();
  const { steps, assertion } = recipe;
  const result = (status: Check["status"], actual: string): Check => ({
    source: "browser",
    rule: "录制 · " + recipe.id,
    status,
    actual: actual.slice(0, 600),
    expected: assertion.expected,
    durationMs: Date.now() - start,
  });
  if (typeof document === "undefined" || !document.body)
    return result("unknown", "当前环境没有浏览器");
  if (options.signal?.aborted) return result("unknown", "回放已中止");
  if (
    !steps.length ||
    steps.length > 15 ||
    steps.some((s) => "value" in s && s.value.length > 500) ||
    !assertion.expected.trim() ||
    assertion.expected.length > 240 ||
    JSON.stringify(recipe).length > 6000
  )
    return result("fail", "用例不完整或超出限制");
  if (validateCode(code)[0].status !== "pass") return result("fail", "预览未通过结构检查");
  const frame = document.createElement("iframe");
  frame.title = "用例回放";
  frame.tabIndex = -1;
  frame.style.cssText = "width:100%;height:100%;border:0;pointer-events:none;background:white";
  if (!options.mount) {
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText +=
      ";position:fixed;left:0;top:0;width:1280px;height:800px;z-index:-1;opacity:0.01";
  }
  return new Promise((resolve) => {
    let index = -1;
    let finished = false;
    let timeout: number, next: number;
    let readAt = 0;
    let bridge: ReturnType<typeof connectCanvas> | undefined;
    const pause = Math.min(1500, Math.max(60, options.delay ?? 100));
    function finish(status: Check["status"], actual: string) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      window.clearTimeout(next);
      options.signal?.removeEventListener("abort", abort);
      bridge?.close();
      if (!options.mount || status === "unknown") frame.remove();
      else frame.style.pointerEvents = "auto";
      resolve(result(status, actual));
    }
    const abort = () => finish("unknown", "回放已中止");
    const lost = () => finish("unknown", "与预览失去连接，请重新加载后回放。");
    function advance() {
      index++;
      options.onStep?.(index);
      if (finished) return;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(lost, pause + 3300);
      next = window.setTimeout(() => {
        if (index < steps.length) bridge?.send({ kind: "step", step: steps[index] });
        else {
          readAt = Date.now();
          bridge?.send({ kind: "read", selector: assertion.target.selector });
        }
      }, pause);
    }
    function receive(msg: Notice) {
      if (finished) return;
      if (
        (msg.kind === "ready" && index === -1) ||
        (msg.kind === "done" && index >= 0 && index < steps.length)
      )
        return advance();
      if (index === steps.length && (msg.kind === "observed" || msg.kind === "error")) {
        if (msg.kind === "observed" && msg.text === assertion.expected)
          return finish("pass", msg.text);
        if (Date.now() - readAt < 1100) {
          next = window.setTimeout(
            () => bridge?.send({ kind: "read", selector: assertion.target.selector }),
            140,
          );
          return;
        }
        return finish(
          "fail",
          msg.kind === "observed" ? msg.text : "结果「" + assertion.target.label + "」" + msg.text,
        );
      }
      if (msg.kind === "error")
        return finish(
          "fail",
          "第 " + (index + 1) + " 步「" + steps[index]?.target.label + "」" + msg.text,
        );
      lost();
    }
    options.signal?.addEventListener("abort", abort);
    timeout = window.setTimeout(lost, 5000);
    try {
      bridge = connectCanvas(frame, code, "replay", receive, lost);
      if (options.mount) options.mount.replaceChildren(frame);
      else document.body.appendChild(frame);
    } catch {
      lost();
    }
  });
}
