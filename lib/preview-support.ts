// The sandbox intentionally lacks allow-forms. Chrome suppresses even the
// submit event before React can handle it. Dispatch *only* the cancelable
// event after the button handlers, without permitting a real form navigation.
const formEvents = `
(() => {
  function submit(form, button) {
    if (!form.noValidate && !button?.formNoValidate && !form.reportValidity()) return;
    form.dispatchEvent(new SubmitEvent("submit", {
      bubbles: true, cancelable: true, submitter: button
    }));
  }
  window.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0) return;
    const el = event.target.closest?.("button,input");
    if (!el?.form || el.matches(":disabled") || !["submit","image"].includes(el.type)) return;
    event.preventDefault();
    submit(el.form, el);
  });
  // Enter with a submit button already generates its implicit click.
  window.addEventListener("keydown", event => {
    const el = event.target;
    const text = input => input instanceof HTMLInputElement &&
      /^(text|search|url|tel|email|password|date|month|week|time|datetime-local|number)$/.test(input.type);
    if (event.key !== "Enter" || event.isComposing || event.defaultPrevented || !text(el) || !el.form) return;
    const fields = Array.from(el.form.elements);
    if (fields.some(field => field.type === "submit" || field.type === "image") ||
        fields.filter(text).length !== 1) return;
    event.preventDefault();
    submit(el.form, null);
  });
})();
`;

const maxSize = 65536;
type Entry = [string, string];
type Settings = { channel: string; origin: string; values: Entry[] };

function decode(raw: unknown): Entry[] | null {
  if (typeof raw !== "string" || raw.length > maxSize) return null;
  try {
    const entries = JSON.parse(raw);
    if (
      Array.isArray(entries) &&
      entries.every(
        (pair) =>
          Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === "string"),
      )
    )
      return entries;
  } catch {
    /* Invalid data is never injected. */
  }
  return null;
}

const storageKey = (id: string) => "layer:preview:v1:" + id;

export function forgetPreview(id: string) {
  try {
    window.localStorage.removeItem(storageKey(id));
  } catch {
    /* Disabled by the browser. */
  }
}

// Only the active owner preview is given a channel. The frame never chooses
// the project id or a host key. Public copies, checks and replays start empty.
export function attachStorage(frame: HTMLIFrameElement, id: string, unavailable: () => void) {
  const key = storageKey(id);
  const channel = crypto.randomUUID();
  let values: Entry[] = [];
  try {
    values = decode(window.localStorage.getItem(key)) ?? [];
  } catch {
    unavailable();
  }
  function receive(event: MessageEvent) {
    if (
      !frame.contentWindow ||
      event.source !== frame.contentWindow ||
      event.origin !== "null" ||
      event.data?.channel !== channel
    )
      return;
    if (event.data.overflow === true) return unavailable();
    if (!decode(event.data.payload)) return;
    try {
      window.localStorage.setItem(key, event.data.payload);
    } catch {
      unavailable();
    }
  }
  window.addEventListener("message", receive);
  return {
    settings: { channel, values, origin: window.location.origin },
    close: () => window.removeEventListener("message", receive),
  };
}

// This storage facade lives in the opaque frame. Never grant same-origin,
// native persistence or a path to read arbitrary host values.
export function sandboxSupport(persistent: boolean, settings?: Settings) {
  if (!persistent) return formEvents;
  const seed = JSON.stringify(settings?.values ?? []).replace(/</g, "\\u003c");
  const send = (body: string) =>
    settings
      ? "parent.postMessage({channel:" +
        JSON.stringify(settings.channel) +
        "," +
        body +
        "}," +
        JSON.stringify(settings.origin) +
        ");"
      : "";
  return (
    formEvents +
    `
(() => {
  let data = new Map(${seed});
  function commit(next) {
    const payload = JSON.stringify([...next]);
    if (payload.length > ${maxSize}) {
      ${send("overflow:true")}
      throw new DOMException("项目预览存储已满","QuotaExceededError");
    }
    if (payload === JSON.stringify([...data])) return;
    data = next;
    ${send("payload")}
  }
  Object.defineProperty(window, "localStorage", { value: Object.freeze({
    get length() { return data.size; },
    key(index) { return [...data.keys()][index] ?? null; },
    getItem(key) { return data.get(String(key)) ?? null; },
    setItem(key, value) { commit(new Map(data).set(String(key), String(value))); },
    removeItem(key) { const next = new Map(data); next.delete(String(key)); commit(next); },
    clear() { commit(new Map()); }
  }) });
})();
`
  );
}

export type PreviewStorage = Settings;
