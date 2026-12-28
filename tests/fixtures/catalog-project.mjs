// A trusted integration fixture exercising every supported package.
// Intentionally use separate directories, aliases, JSX, sibling CSS and hooks.
export const catalogProject = {
  html: "",
  js: "",
  css: "",
  files: {
    "src/styles.css": ".amount {color:rgb(10, 20, 30)}",
    "src/App.jsx": `import React,{useState} from "react";
import {Receipt} from "./ui/reports/Receipt.jsx";
import {total} from "./lib/amount.js";
export default function App() {
  const [n,setN]=useState(0);
  return <Receipt amount={total("price\\n0.1\\n0.2")+n} add={()=>setN(n+1)} />;
}`,
    "src/ui/reports/Receipt.jsx": `import React from "react";
import dayjs from "dayjs";
import cx from "clsx";
import { Plus } from "lucide-react";
import { scaleLinear } from "d3-scale";
import { line as draw } from "d3-shape";
import "./receipt.css";
export function Receipt({amount,add}) {
  const x=scaleLinear().domain([0,2]).range([0,20]);
  return <section>
    <h1>{dayjs("2026-01-02").format("YYYY/MM/DD")}</h1>
    <button data-testid="add" onClick={add}><Plus />加一</button>
    <output className={cx("amount",amount>1 && "high")} data-testid="amount">{amount.toFixed(2)}</output>
    <svg><path data-testid="chart" d={draw()([[0,0],[x(amount),10]])}/></svg>
  </section>;
}`,
    "src/ui/reports/receipt.css": ".amount {color:rgb(80, 40, 20)}",
    "src/lib/amount.js": `import Papa from "papaparse";
import Decimal from "decimal.js";
import {sumBy} from "lodash-es";
export function total(csv) {
  const rows=Papa.parse(csv,{header:true}).data;
  return sumBy(rows,row=>new Decimal(row.price).times(100).toNumber())/100;
}`,
  },
};
