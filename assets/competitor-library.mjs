// Public renderer only. The catalog never goes into the site bundle or local storage.
export function libraryDocument(data) {
  const items = data?.profiles;
  if (!Array.isArray(items) || !items.length || !Array.isArray(data.advice)) {
    throw Error("资料不完整");
  }
  const ids = new Set(items.map((x) => x.id));
  if (
    items.length !== ids.size || !items.every((d) =>
      /^D\d+$/.test(d.id) &&
      typeof d.tags === "string" && typeof d.group === "string" &&
      d.related.every(([id]) => ids.has(id)) &&
      d.sources.every((s) => /^https?:\/\//i.test(s.url))
    )
  ) throw Error("资料校验失败");
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return template + "<script>(" + renderLibrary.toString() + ")(" + json +
    ")</script></html>";
}

export async function mountCompetitors(page, client, signal) {
  const { data, error } = await client.functions.invoke("competitor-library", {
    body: {},
    signal,
  });
  if (signal.aborted) return;
  if (error) {
    throw Object.assign(Error("暂时无法加载"), {
      status: error.context?.status,
    });
  }
  const frame = document.createElement("iframe");
  frame.title = "全球门业竞品库";
  frame.setAttribute(
    "sandbox",
    "allow-scripts allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox",
  );
  frame.style.cssText =
    "display:block;width:100%;height:calc(100dvh - 115px);min-height:360px;border:1px solid #ddd;border-radius:16px;background:white";
  frame.srcdoc = libraryDocument(data);
  page.replaceChildren(frame);
  signal.addEventListener("abort", () => frame.remove(), { once: true });
}

const template = String
  .raw`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>全球门业竞品库</title>
<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><style>
*{box-sizing:border-box}body{margin:0;background:#f3f3f1;color:#151515;font:15px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",Arial,sans-serif}main{max-width:1410px;margin:auto;padding:30px 4% 110px}header,.row,.bar,nav{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}header{padding-bottom:14px;border-bottom:2px solid}small,.kicker,footer{font:600 12px/1.5 ui-monospace,Menlo,monospace;letter-spacing:1px}.kicker{display:flex;align-items:center;gap:12px}.logo{width:28px;height:30px;border:3px solid #171717;border-bottom:0;display:inline-block;position:relative}.logo:before{position:absolute;content:"";left:2px;top:2px;width:15px;height:25px;background:#181818;clip-path:polygon(0 0,100% 15%,100% 100%,0 90%)}h1,h2,h3,p{margin:0}h1{font-size:clamp(29px,4vw,53px);letter-spacing:-2px;line-height:1.3;margin:22px 0 9px}p{color:#444}button,input,select{appearance:none;background:white;color:#191919;border:1px solid #bbb;border-radius:7px;padding:10px 14px;font:inherit;font-size:14px;line-height:1.4;max-width:100%}button,select{cursor:pointer}button:hover,select:hover{border-color:#181818;background:#eaeaea}button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible{outline:3px double #111;outline-offset:3px}button:disabled{opacity:.44;cursor:default}button.on,.solid,.solid:hover{background:#151515;color:white;border-color:#151515}select{background:white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='black' stroke-width='1.5' fill='none'/%3E%3C/svg%3E") no-repeat right 12px center;padding-right:34px}.stats{margin:24px 0 20px;display:grid;grid-template-columns:repeat(4,1fr);background:#181818;color:white;border-radius:12px;overflow:hidden;padding:21px 0}.stats div{padding:0 23px;border-right:1px solid #454545}.stats strong{font:500 34px/1.2 Arial;letter-spacing:-1px;margin-right:11px}.stats span{color:#ddd;font-size:13px;display:inline-block}
.filters{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0 14px}.filters input{flex:1;min-width:225px}.filters select{flex:auto;max-width:190px}nav{padding:12px 0 19px}.tabs{display:flex;flex-wrap:wrap;gap:6px}.tabs button{padding:7px 13px;border-radius:30px}.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.card{border:1px solid #ddd;background:white;padding:22px;border-radius:12px;display:flex;flex-direction:column;gap:12px;min-width:0}.card h2{font-size:22px;line-height:1.35;overflow-wrap:anywhere}.sub{font-size:13px;color:#606060;line-height:1.5;overflow-wrap:anywhere}.tags{display:flex;gap:5px;flex-wrap:wrap}.tags span{background:#f0f0ef;color:#333;padding:3px 9px;border-radius:4px;font-size:12px}.card p{font-size:14px;line-height:1.7}.card .bar{border-top:1px solid #ddd;padding-top:14px;margin-top:auto}.card button{padding:7px 13px}.muted{color:#666;font-size:13px}.card:hover{border-color:#999}.card.selected{border:2px solid #151515;padding:21px}
footer{margin:30px 0;line-height:1.9;color:#666}a{color:#111;text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
dialog{max-height:92dvh;border:none;border-radius:13px;padding:0;width:min(810px,96vw);background:#fff;color:#111}dialog::backdrop{background:#10101088}dialog .bar{background:#fff;position:sticky;top:0;border-bottom:1px solid #ddd;padding:12px 20px;z-index:2}dialog .paper{padding:26px 34px}dialog.wide{width:min(1200px,96vw)}.paper h2{font-size:32px;line-height:1.2;margin:12px 0;overflow-wrap:anywhere}.paper h3{font-size:15px;margin:18px 0 3px}.paper p{color:#292929}.paper .tags{margin:14px 0}.axis{border-left:4px solid;background:#f4f4f2;padding:12px 15px;margin:17px 0}.axis b{display:block;font-size:18px}.axis small{color:#555}.refs{border-top:1px solid #ddd;margin-top:18px;padding-top:13px;font-size:12px}.refs a{display:block;line-height:1.5;padding:4px 0;text-decoration:none}.refs a:hover{text-decoration:underline}.refs span{color:#666}.rel button{padding:6px 10px;margin:5px 5px 0 0;font-size:13px}.dock{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);padding:11px 17px;border-radius:12px;background:#161616;color:white;width:max-content;max-width:94%;box-shadow:0 5px 18px #0003;z-index:3}.dock button{padding:7px 11px}.dock[hidden]{display:none}.matrix{display:grid;gap:1px;background:#ccc}.matrix>div{background:white;padding:16px 20px;overflow-wrap:anywhere}.matrix h3{margin-bottom:7px}.matrix small{color:#676767}.printonly{display:none}.empty{grid-column:1/-1;padding:50px;text-align:center;background:white;border-radius:8px}
@media(max-width:980px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.stats strong{display:block}}
@media(max-width:620px){main{padding:14px 14px 150px}.cards{grid-template-columns:1fr}.stats{grid-template-columns:1fr 1fr;row-gap:20px}.stats div{padding-left:17px}.stats strong{font-size:30px}.filters select{width:calc(50% - 6px);max-width:none;font-size:13px}.filters input{flex-basis:100%;width:100%;font-size:16px}.tabs button{font-size:13px;padding:7px 11px}.dock{font-size:12px;gap:6px}.dock span{width:100%}.paper h2{font-size:24px}dialog .paper{padding:19px}.matrix{font-size:13px}.matrix>div{padding:10px}.kicker{font-size:10px}header .row button{font-size:12px}.logo{height:28px}}
@page{size:A4;margin:0}
@media print{body{background:white;color:black}main,dialog,.dock,dialog[open]{display:none!important}.printonly{display:block}.sheet{break-after:page;position:relative;width:210mm;height:296mm;padding:17mm 17mm 15mm;overflow:hidden}.sheet:last-child{break-after:auto}.sheet .paper{padding:20px 0 0}.sheet .paper h2{font-size:29px;letter-spacing:-.6px}.sheet .paper h3{font-size:16px;margin:12px 0 4px}.sheet .paper p{font-size:14px;line-height:1.55}.sheet .refs a{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sheet .axis{background:#f1f1f1}.sheet .bottom{position:absolute;bottom:12mm;left:17mm;right:17mm;font-size:11px;border-top:1px solid;padding-top:8px;display:flex;justify-content:space-between}.sheet h1{font-size:41px}.sheet .stats div{padding:0 15px}.sheet .stats strong{display:block}.sheet .stats{margin:30px 0}.sheet .advice h3{margin:22px 0 4px}.indexline{border-bottom:1px solid #ddd;display:grid;grid-template-columns:42px 215px 109px 1fr 32px;gap:6px;padding:6px 0;font-size:12px;line-height:1.4;text-decoration:none}.indexline>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sheet .indexline:last-of-type{margin-bottom:8px}.sheet *{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
@media screen{
main{padding:20px clamp(14px,2vw,32px) 170px}
h1{font-size:clamp(26px,3.3vw,39px);letter-spacing:-1px;margin:14px 0 5px}
.stats{padding:15px 0;margin:18px 0}.stats div{padding:0 14px}.stats strong{font-size:29px}
.filters input{min-width:min(200px,100%)}
.card{padding:17px}.card.selected{padding:16px}
.solid:hover{background:#383838}.dock{bottom:18px}
.row button{white-space:nowrap}
}
@media(max-width:620px){.row{gap:6px}header .row button{padding:9px 8px}dialog .bar{padding:10px}
.matrix{min-width:0!important;grid-template-columns:repeat(var(--cols),minmax(0,1fr))!important}
.matrix>div{padding:8px 5px}.matrix button{padding:5px;font-size:12px;overflow-wrap:anywhere}
.stats span{font-size:12px}.dock span{overflow-wrap:anywhere}.dock{bottom:55px}
}
@media screen{
 html,body{height:100%}
 body{display:flex;flex-direction:column;overflow:hidden}
 main{min-height:0;flex:1 1 auto;overflow:auto;width:100%;padding-bottom:64px;scroll-padding:16px}
 .dock{position:static;transform:none;flex:0 0 auto;margin:6px auto 12px;max-width:96%;padding:9px 14px}
 .dock span{overflow-wrap:anywhere}
 .dock button:disabled{opacity:1;background:#333;color:#ddd;border-color:#555}
}
@media(max-width:620px){
 .tabs{display:grid;grid-template-columns:repeat(3,1fr);width:100%}
 .dock{margin-bottom:10px;font-size:12px;width:95%}
 .dock button{font-size:13px;padding:7px 9px}
}
</style>
<main><header><div class="kicker"><i class="logo"></i>市场研究　/　DOORS & ACCESS</div><div class="row"><button id="how">研究口径</button><button id="export">导出筛选结果</button><button id="print" class="solid">打印 / PDF</button></div></header>
<h1>全球门业竞品库</h1><p>从门扇、门框到锁具和安装，按同一项目条件比较。选择 2 至 3 家可并排查看。</p>
<div class="stats" id="stats"></div><p id="last-review" class="muted"></p><div class="filters"><input type=search id="q" placeholder="搜索企业、品牌、国家、产品或标准" aria-label="关键词"><select id="region" aria-label="区域"></select><select id="market" aria-label="市场"></select><select id="tags" aria-label="产品"></select><select id="group" aria-label="集团或业务组"></select><button id="clear">重置</button></div>
<nav><div id="tabs" class="tabs"></div><div id="count" aria-live="polite" class="muted"></div></nav><div class="cards" id="cards"></div>
<footer><span id="coverage"></span>归组依据可查的品牌或控制关系，保留各业务单元的产品档案。<br>企业介绍和公开目录仅支持所列范围。报价、供货能力、认证有效性须按具体项目复核。</footer>
</main><div class="dock row" hidden id="dock"></div><dialog id="popup" aria-label="研究详情"><div class="bar"><b id="dtitle"></b><div class="row"><button id="single">打印本页</button><button id="close" class="solid">关闭 ×</button></div></div><div id="detail"></div></dialog><div id="book" class="printonly"></div>`;
function renderLibrary({ profiles: db, advice: notes, refreshInfo = {} }) {
  const reportFields = [
    ["identity","主体与集团关系"],["channel","渠道与市场"],["technology","产品与准入"],
    ["signals","项目与近期动向"],["scale","规模与交付"],["gaps","风险与待核验项"]
  ];
  const change = d => refreshInfo.added?.includes(d.id) ? "本期新增" :
    refreshInfo.updated?.includes(d.id) ? "本期更新" : "";
  const reviewed = refreshInfo.date || db.map(d=>d.checked).filter(Boolean).sort().at(-1) || "日期未标明";
  const first = db.filter(d=>d.batch==="首批").length;
  const columns =
    "id batch name short region market group tags type focus profile proof axis caution action checked"
      .split(" ");
  const g = (id) => document.getElementById(id),
    esc = (v) =>
      String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(
        ">",
        "&gt;",
      ).replaceAll('"', "&quot;"),
    unique = (a) => [...new Set(a)],
    get = (id) => db.find((d) => d.id === id),
    btn = (a, b, c = "") =>
      '<button data-task="' + esc(a) + '" class="' + c + '">' + esc(b) +
      "</button>";
  const fields = ["region", "market", "tags", "group"],
    by = ["全球区域", "全部市场", "全部产品", "全部归组"],
    pop = g("popup");
  let tab = "全部", list = db, chosen = [], opened;
  const tags = (d) =>
    '<div class="tags">' + d.tags.split("/").map((t) =>
      "<span>" + esc(t) + "</span>"
    ).join("") + "</div>";
  const stats = "<div><strong>" + db.length +
    "</strong><span>企业与品牌档案</span></div><div><strong>" +
    unique(db.map((d) => d.market)).length +
    "</strong><span>国家和地区</span></div><div><strong>" +
    unique(db.map((d) => d.group)).length +
    "</strong><span>归组后单元</span></div><div><strong>" +
    unique(db.flatMap((d) => d.sources.map((s) => s.url))).length +
    "</strong><span>去重来源链接</span></div>";
  g("stats").innerHTML = stats;
  g("last-review").textContent = refreshInfo.date ?
    "最近同步　"+reviewed+"　·　新增 "+db.filter(d=>change(d)==="本期新增").length+
    " 份　·　更新 "+db.filter(d=>change(d)==="本期更新").length+" 份" : "最近查阅　"+reviewed;
  g("coverage").textContent = "首批 "+first+" 份，扩展 "+(db.length-first)+" 份。各档案核验日期见详情。";
  const advice = '<div class="advice">' +
    notes.map(([title, body]) =>
      "<h3>" + esc(title) + "</h3><p>" + esc(body) + "</p>"
    ).join("") + "</div>";
  const method =
    "<h3>范围与核验边界</h3><p>以首批 " + first + " 个对象为起点，沿产品、供应链、区域市场和关联品牌扩展 " + (db.length-first) + " 个对象。" + unique(db.map(d=>d.group)).length + " 个归组包括独立品牌、集团和待核实归属的单元，不等于独立法人数量。收录范围并非全球完整名录。</p><p>截至 " + esc(reviewed) + "，依据企业网站、产品规格、公告和公开登记检索。未标明事件日期的资料按查阅日记录。企业自述尚未独立审计。未逐家核验海关、诉讼、偿付能力、现行采购意向或成交价。</p><p>“直接”指成套产品重合，“专项”指特定性能或应用场景，“渠道”侧重品牌、五金或交付方式。相关对象按共同产品、同市场和同区域匹配，排除同组。它们只供选样，不代表销售排名。</p>";
  function refresh() {
    const query = g("q").value.trim().toLowerCase().split(/\s+/);
    list = db.filter((d) =>
      (tab === "全部" || [d.batch, d.focus, change(d)].includes(tab)) &&
      fields.every((f) =>
        !g(f).value || d[f].split("/").includes(g(f).value)
      ) && query.every((t) =>
        [...columns.map(key=>d[key]),...reportFields.map(([key])=>d.research?.[key])].join(" ").toLowerCase().includes(t)
      )
    );
    g("tabs").innerHTML = ["全部", ...(refreshInfo.date ? ["本期新增","本期更新"] : []), "首批", "扩展", "直接", "专项", "渠道"].map(
      (t) => btn("t" + t, t, tab === t ? "on" : ""),
    ).join("");
    g("count").textContent = "当前 " + list.length + " 份 · " +
      unique(list.map((d) => d.group)).length + " 个归组";
    g("tabs").querySelectorAll("button").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.classList.contains("on")))
    );
    g("print").disabled = g("export").disabled = !list.length;
    g("cards").innerHTML =
      list.map((d) =>
        '<article class="card ' + (chosen.includes(d.id) ? "selected" : "") +
        '"><div class="row"><small>' + esc(d.id) + " · " + (change(d)||esc(d.batch)) +
        " / " + esc(d.focus) + '</small><span class="muted">' + esc(d.market) +
        "</span></div><div><h2>" + esc(d.short) + '</h2><div class="sub">' +
        esc(d.name) + "</div></div>" + tags(d) + "<p>" + esc(d.axis) +
        '</p><div class="bar">' +
        btn("c" + d.id, chosen.includes(d.id) ? "移出对比" : "＋ 对比") +
        btn("d" + d.id, "查看背调 ↗", "solid") + "</div></article>"
      ).join("") ||
      '<div class="empty">没有符合条件的档案。请调整筛选条件或重置。</div>';
    g("dock").hidden = !chosen.length;
    g("dock").innerHTML = "<span>" +
      chosen.map((id) => esc(get(id).short)).join("　/　") + "</span>" + btn(
        "compare",
        chosen.length === 1
          ? "再选 1 家即可对比"
          : "对比 " + chosen.length + " 家",
      ) + btn("reset", "清空");
    g("dock").querySelector("button").disabled = chosen.length < 2;
    if (chosen.length === 3) {
      document.querySelectorAll('.card:not(.selected) button[data-task^="c"]')
        .forEach((b) => {
          b.disabled = true;
          b.textContent = "已选满 3 家";
        });
    }
  }
  function fill(i) {
    let f = fields[i];
    g(f).innerHTML = '<option value="">' + by[i] + "</option>" +
      unique(
        db.filter((d) =>
          i !== 1 || !g("region").value || d.region === g("region").value
        ).flatMap((d) => d[f].split("/")),
      ).sort((a, b) => a.localeCompare(b, "zh-CN")).map((t) =>
        "<option>" + esc(t) + "</option>"
      ).join("");
  }
  fields.forEach((f, i) => {
    fill(i);
    g(f).onchange = () => {
      if (i === 0) fill(1);
      refresh();
    };
  });
  g("q").oninput = refresh;
  g("clear").onclick = () => {
    tab = "全部";
    g("q").value = "";
    fields.forEach((_, i) => fill(i));
    refresh();
  };
  function research(d) {
    return reportFields.filter(([key])=>d.research?.[key]).map(([key,label])=>
      "<h3>"+label+"</h3><p>"+esc(d.research[key])+"</p>"
    ).join("");
  }
  function profile(d, print = false) {
    const peers = db.filter((x) => x.group === d.group && x.id !== d.id);
    return '<div class="paper"><small>' +
      [d.id, d.batch, d.region, d.market, d.type].map(esc).join("　/　") +
      "</small><h2>" + esc(d.short) + '</h2><div class="sub">' + esc(d.name) +
      "　·　归组 " + esc(d.group) + "</div>" + tags(d) +
      '<div class="axis"><small>' + esc(d.focus) + "对标</small><b>" +
      esc(d.axis) + "</b></div>" +
      [["企业画像", d.profile], ["产品与公开证据", d.proof], [
        "比较时注意",
        d.caution,
      ], ["建议核对", d.action]].map(([h, v]) =>
        "<h3>" + h + "</h3><p>" + esc(v) + "</p>"
      ).join("") +
      (!print && d.research ? research(d) : "") +
      (print && d.research ? '<a href="#research-'+esc(d.id)+'">查看附录中的深度背调</a>' : "") +
      (peers.length
        ? '<h3>同一归组</h3><div class="rel">' + peers.map((y) =>
          print ? esc(y.id + " " + y.short) : btn("d" + y.id, y.short)
        ).join("　") + "</div>"
        : "") +
      '<h3>跨组对标</h3><div class="rel">' +
      d.related.map(([id, why]) =>
        print
          ? printed.has(id)
            ? '<a href="#' + id + '">' + esc(id + " " + get(id).short) + "</a>"
            : esc(id + " " + get(id).short)
          : btn("d" + id, get(id).short + " · " + why)
      ).join(print ? "　" : "") + "</div>" +
      '<div class="refs"><small>来源　/　查阅于 ' + esc(d.checked) +
      "</small>" +
      d.sources.map((x, i) =>
        '<a target="_blank" rel="noopener noreferrer" href="' + esc(x.url) +
        '"><span>0' + (i + 1) + " " + esc(x.kind) + "　</span>" + esc(x.host) +
        " ↗　" + esc(x.title) + "</a>"
      ).join("") + "</div></div>";
  }
  function modal(title, html, wide = false) {
    pop.className = wide ? "wide" : "";
    g("dtitle").textContent = title;
    g("detail").innerHTML = html;
    g("single").hidden = !opened;
    if (!pop.open) pop.showModal();
    pop.scrollTop = 0;
    g("close").focus({ preventScroll: true });
  }
  function compare() {
    opened = null;
    const blocks = [
      ["short", "对标对象"],
      ["market", "市场"],
      ["group", "归组"],
      ["tags", "产品"],
      ["axis", "关键差异"],
      ["profile", "企业画像"],
      ["proof", "产品与证据"],
      ["caution", "边界"],
      ["action", "取证建议"],
    ];
    modal(
      "并排比较",
      '<div style="overflow:auto"><div class="matrix" style="--cols:' +
        chosen.length + ";min-width:" + chosen.length * 250 +
        "px;grid-template-columns:repeat(" + chosen.length + ',1fr)">' +
        blocks.map(([f, label]) =>
          chosen.map((id) =>
            "<div><small>" + label + "</small><p>" +
            (f === "short" ? btn("d" + id, get(id)[f]) : esc(get(id)[f])) +
            "</p></div>"
          ).join("")
        ).join("") + "</div></div>",
      true,
    );
  }
  document.addEventListener("click", (e) => {
    let a = e.target.dataset.task;
    if (!a) return;
    let id = a.slice(1);
    if (a === "compare") return compare();
    if (a === "reset") chosen = [];
    else if (a[0] === "d") {
      opened = get(id);
      return modal(opened.id + " · 企业背调", profile(opened));
    } else if (a[0] === "t") tab = id;
    else if (a[0] === "c") {
      chosen = chosen.includes(id)
        ? chosen.filter((z) => z !== id)
        : [...chosen, id];
    }
    refresh();
    document.querySelector('[data-task="' + a + '"]')?.focus({
      preventScroll: true,
    });
  });
  g("close").onclick = () => pop.close();
  g("how").onclick = () => {
    opened = null;
    modal("竞品研究口径", '<div class="paper">' + method + advice + "</div>");
  };
  g("export").onclick = () => {
    let rows = [
      [
        "编号",
        "批次",
        "名称",
        "简称",
        "区域",
        "市场",
        "归组",
        "产品",
        "类型",
        "对标方式",
        "画像",
        "证据",
        "对标项",
        "边界",
        "建议",
        "日期",
        "链接", "变更", ...reportFields.map(([,label])=>label),
      ],
      ...list.map((d) => [
        ...columns.map((key) => d[key]),
        d.sources.map((s) => s.url).join(" | "), change(d), ...reportFields.map(([key])=>d.research?.[key]||""),
      ]),
    ];
    let t = rows.map((r) =>
      r.map((s) =>
        '"' + String(s).replace(/^[\s]*[=+@-]/, (m) =>
          "'" + m).replaceAll('"', '""') +
        '"'
      ).join(",")
    ).join("\r\n");
    let a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\ufeff", t], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "门业竞品筛选-" + list.length + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  let printed = new Set();
  function buildBook(rows) {
    printed = new Set(rows.map((d) => d.id));
    let sheets = [], intro = rows.length > 1, dir = Math.ceil(rows.length / 24);
    if (intro) {
      sheets.push([
        "",
        "<h1>全球门业竞品背调</h1><p>全球库概览　/　本册收录 " + rows.length +
        ' 份档案</p><div class="stats">' + stats + "</div>" + advice +
        '<div class="refs">本册列出公开证据和选品建议，点击档案来源可查看原始页面。独立品牌、集团及部分归属待核实的对象按业务关系归组。企业自述未经独立审计。完整口径见末页。</div>',
      ]);
      for (let a = 0; a < rows.length; a += 24) {
        sheets.push([
          "",
          '<h2 style="margin:18px 0">档案索引　' +
          String(1 + a / 24).padStart(2, "0") + "</h2>" +
          rows.slice(a, a + 24).map((d, i) =>
            '<a href="#' + esc(d.id) + '" class="indexline"><b>' + esc(d.id) +
            "</b><b>" + esc(d.short) + "</b><span>" + esc(d.market) +
            "</span><span>" + esc(d.tags) + "</span><span>" +
            String(a + i + dir + 2).padStart(2, "0") + "</span></a>"
          ).join(""),
        ]);
      }
    }
    for (const d of rows) sheets.push([d.id, profile(d, true)]);
    // Append full research after the directory targets to keep page numbers stable.
    for (const d of rows) {
      if (!d.research) continue;
      sheets.push(["research-"+d.id, '<div class="paper"><small>深度背调　'+esc(d.id)+"　/　"+esc(d.checked)+
        "</small><h2>"+esc(d.short)+"</h2>"+research(d)+
        '<p class="refs">证据编号对应 <a href="#'+esc(d.id)+'">本企业档案</a> 末尾的来源。</p></div>']);
    }
    if (intro) {
      sheets.push([
        "",
        '<h1>如何使用本册</h1><div class="paper">' + method +
        "<h3>证据分层</h3><p>政务或披露资料用于核对登记、公告与公开事项。企业网站可证实公开展示的产品和服务。外部资料供交叉检索，消歧参考用于区分同名企业或同集团不同主体。没有统一价格、市场份额或客户订单的可比数据，因此不做规模排名。</p><h3>建议补证顺序</h3><p>先查本地法人及制造厂，再取得同尺寸、同开向、同安装条件的门表和有效检测报告。最后按出厂、运输、税费、安装、维保五项拆价，写明币种、日期与报价有效期。</p><h3>更新范围</h3><p>行业样本分布不均。请按目标市场进一步核对当地经销商及项目案例。查阅日期不等同于新闻发布日期。未注明年份的公司介绍按官网自述处理。</p></div>",
      ]);
    }
    g("book").innerHTML = sheets.map(([id, content], i) =>
      '<section class="sheet" id="' + id +
      '"><header><div class="kicker"><i class="logo"></i>门业与出入口系统　/　竞品研究</div><small>资料版本　' + esc(reviewed) + '</small></header>' +
      content +
      '<div class="bottom"><span>市场研究　　内部使用　 /　 公开资料整理</span><span>' +
      String(i + 1).padStart(2, "0") + "　/　" + sheets.length +
      "</span></div></section>"
    ).join("");
  }
  g("print").onclick = () => {
    buildBook(list);
    window.print();
  };
  g("single").onclick = () => {
    buildBook([opened]);
    window.print();
  };
  window.onbeforeprint = () => {
    if (!g("book").children.length) buildBook(list);
  };
  window.onafterprint = () => g("book").replaceChildren();
  refresh();
}
