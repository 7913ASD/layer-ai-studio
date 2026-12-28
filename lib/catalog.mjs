// Only trusted, pinned packages. One definition drives imports in the prompt,
// static checks, the offline preview bundles and the exported Vite manifest.
/** @type {Record<string, {version: string, exports: string[], hint: string}>} */
export const catalog = {
  dayjs: { version: "1.11.13", exports: ["default"], hint: "日期格式、日历和时间差" },
  clsx: { version: "2.1.1", exports: ["default", "clsx"], hint: "动态样式类名" },
  "decimal.js": { version: "10.5.0", exports: ["default", "Decimal"], hint: "金额与精确小数计算" },
  papaparse: { version: "5.7.2", exports: ["default"], hint: "本地 CSV 字符串解析和序列化" },
  "lodash-es": {
    version: "4.18.1",
    exports:
      "groupBy orderBy sortBy sumBy sum mean meanBy countBy minBy maxBy round range clamp uniq uniqBy chunk debounce throttle shuffle partition keyBy flatten flattenDeep zip camelCase capitalize".split(
        " ",
      ),
    hint: "集合分组、排序与统计",
  },
  "d3-scale": {
    version: "4.0.2",
    exports:
      "scaleLinear scaleBand scalePoint scaleTime scaleOrdinal scaleSqrt scaleLog scaleQuantize".split(
        " ",
      ),
    hint: "图表坐标轴和数据比例尺",
  },
  "d3-shape": {
    version: "3.2.0",
    exports:
      "line area pie arc stack curveLinear curveBasis curveMonotoneX curveStep curveCatmullRom symbol symbolCircle".split(
        " ",
      ),
    hint: "SVG 折线、面积图和扇形图",
  },
  "lucide-react": {
    version: "1.31.0",
    exports: (
      "Plus Minus X Check Search Filter Trash2 Pencil Copy Download Upload FileText Calendar CalendarDays " +
      "Clock Clock3 Timer ChevronLeft ChevronRight ChevronDown ChevronUp ArrowLeft ArrowRight ArrowUp ArrowDown " +
      "ArrowUpRight ArrowDownRight TrendingUp TrendingDown ChartColumn ChartBar ChartPie ChartLine Activity " +
      "Sparkles Star Heart Sun Moon Menu Settings User Users Home House MapPin Tag ShoppingCart Coffee Wallet " +
      "DollarSign Calculator RefreshCw RotateCcw Play Pause CircleCheck CircleAlert Info Bell List ListChecks " +
      "Eye EyeOff Save Share2 PlusCircle CirclePlus Palette Image LoaderCircle Target CheckCircle2 Bookmark " +
      "Package LayoutGrid LayoutDashboard Mail Circle CheckSquare Square SquareCheck Folder FolderOpen"
    ).split(" "),
    hint: "线性 SVG 图标",
  },
};

export function catalogPrompt() {
  return Object.entries(catalog)
    .map(([name, item]) => name + "（" + item.hint + "）: " + item.exports.join(","))
    .join("\n");
}
