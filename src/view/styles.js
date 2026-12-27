export const styles = `
:root{--ink:#191a31;--muted:#686b80;--line:#e3e4ec;--purple:#503acf;--violet:#4634b4;--mint:#82f2c7;--green:#08765b;--mono:ui-monospace,"SFMono-Regular",Consolas,"Liberation Mono",monospace}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:#f4f5f9;color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
h1,h2,h3,p{margin:0}
h1{font-size:32px;line-height:1.17;letter-spacing:-1.2px;font-weight:700}
h2{font-weight:650;font-size:18px;letter-spacing:-.45px}
h3{font-size:14px}
p,small{font-size:13px;color:var(--muted)}
small{display:block;font-size:11.5px}
button,select{cursor:pointer;font:inherit;font-weight:580;background:#fff;color:var(--ink);border:1px solid #dcdeea;padding:9px 14px;display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;border-radius:9px;min-width:0}
select{font-size:13px;padding:7px 26px 7px 10px;max-width:52%;text-overflow:ellipsis}
button:hover,select:hover{background:#f5f3ff;border-color:#b7b2ec}
button:disabled{cursor:default;opacity:.5}
:focus-visible{outline:3px solid #a998ff;outline-offset:2px}
.primary{color:#fff;background:var(--purple);border-color:var(--purple)}
.primary:hover{background:#39279e}
.flex,.logo,.offline,footer{display:flex;align-items:center;gap:12px;min-width:0}
.spacer{flex:1}
.spread{justify-content:space-between}
.container{max-width:1490px;margin:auto;padding:0 clamp(20px,4.5vw,74px)}
header{border-bottom:1px solid var(--line);background:white}
header .container{height:68px}
.logo{font-size:24px;font-weight:730;letter-spacing:-1.35px;gap:8px}
.head-divider{border-left:1px solid #d8d9e4;color:var(--muted);font-size:14px;font-style:normal;padding-left:20px;margin-left:10px}
.offline{gap:8px;color:#5a6171;font-size:13px;margin-right:12px}
.offline:before{content:'';height:8px;width:8px;background:#10aa79;border-radius:50%;box-shadow:0 0 0 3px #dff5ec}
.intro{margin:27px 0 20px}
#basis{font:12px var(--mono);color:#6c6d83;background:#e8e9f2;padding:5px 9px;border-radius:5px}
.tabs{display:inline-flex;background:#e8e9f1;border-radius:10px;padding:4px;gap:1px}
.tabs button{border-radius:7px;font-size:13px;padding:6px 14px;background:none;color:#60637b;border:0}
.tabs button:hover{color:var(--purple)}
.tabs button[aria-pressed=true]{color:var(--violet);background:white;box-shadow:0 1px 5px #2520581c}
#kpis{display:grid;grid-template-columns:minmax(0,1.65fr) repeat(3,minmax(0,1fr));gap:15px}
article,.panel,.share,dialog{background:white;border:1px solid var(--line);box-shadow:0 2px 4px #32306604;border-radius:15px;min-width:0}
article{padding:20px;min-height:162px;display:flex;flex-direction:column;justify-content:space-between;gap:8px}
article h2{font-size:14px;letter-spacing:0;color:#53556d;font-weight:590;display:flex;align-items:center;gap:8px}
article h2 svg{color:#6553cf}
article:nth-child(3) svg{color:#bd6a0c}
article:nth-child(4) svg{color:var(--green)}
.count{display:flex;align-items:baseline;gap:9px;font-size:37px;line-height:1.18;letter-spacing:-1.45px;font-weight:700}
.metric-label{font-size:16px;letter-spacing:-.3px;font-weight:560;color:#55596e}
article p{font-size:12.5px;line-height:1.42}
.hero{background:linear-gradient(118deg,#39259c,#5842d2);border-color:transparent;color:white;padding:18px 23px}
.hero h2{color:#e8e3ff}
.hero .count{font-size:35px;gap:12px}
.original{color:#ddd7ff;font-weight:540}
.arrow{color:#b1a6fe;font-size:29px;font-weight:400}
#delta{font-size:14px;font-weight:690;letter-spacing:-.2px;padding:3px 9px;background:var(--mint);border-radius:8px;color:#193f3b}
.rail,.bar{background:#ffffff38;height:8px;border-radius:10px;overflow:hidden;min-width:0}
#portion{height:100%;border-radius:10px;background:var(--mint)}
#savings{font-size:13px;color:#f1efff}
#layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(370px,34%);gap:20px;margin:20px 0}
.pad{padding:21px 23px}
.tools{overflow:hidden;display:flex;flex-direction:column}
#review.summary{font-size:13px;padding:15px 22px;display:flex;gap:8px 18px;flex-wrap:wrap;color:var(--muted)}
#review.summary strong{color:var(--ink)}
.tools .pad,.filters,#builder .spread{flex-wrap:wrap}
#scope,#catalog{max-width:min(100%,180px)}
.filters{gap:8px}
.tools .pad p{margin-top:4px}
.tools label select{max-width:145px}
.rank{display:grid;grid-template-columns:minmax(0,1.4fr) 105px minmax(0,1fr) 58px;align-items:center;gap:17px;padding:0 22px}
.tablehead{color:#686c83;background:#fafaff;font-size:12px;font-weight:590;padding-top:10px;padding-bottom:10px;border-block:1px solid var(--line)}
.tablehead span:last-child,.amount{text-align:right}
#rows,#events,#evidence>div{overflow:auto;scrollbar-width:thin;scrollbar-color:#d9d9e6 transparent}
#rows{height:490px;flex-grow:1}
.tool{min-height:60px;border-bottom:1px solid #eff0f5;cursor:pointer}
.tool:hover{background:#faf9ff}
.tool-name{display:flex;gap:13px;align-items:center;font:600 13px/1.3 var(--mono);min-width:0;overflow-wrap:anywhere}
.tool-name small{font:12px/1.25 Arial,sans-serif;margin-top:4px}
input[type=checkbox]{flex:none;accent-color:var(--purple);width:17px;height:17px;margin:0;cursor:pointer}
.badge{display:inline-flex;align-items:center;width:max-content;font-weight:585;font-size:11.5px;line-height:1.6;border-radius:6px;padding:2px 8px;background:#eff0f6;color:#595d76}
.read,.allow{background:#dff7ee;color:#086d54}
.risk,.deny,.error{background:#ffebe6;color:#b34228}
.hint,.redact{background:#f0edff;color:#5739af}
.change,.truncate{background:#fff2d8;color:#97610c}
.bar{background:#f0eff7;height:10px;border-radius:4px}
.bar span{display:block;height:100%;background:repeating-linear-gradient(-53deg,#c0bbdf,#c0bbdf 4px,#d6d2eb 4px,#d6d2eb 7px);border-radius:4px}
.chosen .bar span{background:#6953d9}
.amount{font:600 14px var(--mono)}
#caption{border-top:1px solid var(--line);padding:13px 22px;color:var(--muted);font-size:12px}
aside{display:flex;flex-direction:column;gap:18px;min-width:0}
#policy-note{margin:9px 0 18px;font-size:13px;color:#656982}
.compact{padding:3px;background:#f0f0f6}
.compact button{font-size:12px;padding:6px 11px}
.ghost{color:var(--purple);font-size:13px;border:0;gap:5px;padding:7px 0 7px 6px}
#code,code{font:13px/1.55 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;background:#222039;border-radius:9px;padding:14px;color:#c7fbe1}
#code{max-height:155px;overflow:auto;margin:12px 0 9px}
#copy-note,#log-info{font-size:12px}
.actions{flex:1}
#events{max-height:237px;min-height:160px;margin:12px 0}
.record{display:grid;grid-template-columns:81px minmax(0,1fr) auto;gap:9px;min-height:57px;align-items:center;border-top:1px solid #eff0f4}
.event-name{font-size:13px;font-weight:590;overflow-wrap:anywhere}
.event-name small{font-weight:400}
.time{color:var(--muted);font:11px var(--mono)}
.empty{padding:35px 21px;text-align:center}
.empty p{max-width:440px;margin:10px auto}
.empty code{display:inline-block;margin-top:8px}
#evidence{display:grid;grid-template-columns:1fr 1fr 1fr;gap:22px;margin-top:13px}
#evidence>div{max-height:170px;overflow-wrap:anywhere}
#evidence>div+div{border-left:1px solid var(--line);padding-left:22px}
#evidence p{margin-top:5px}
footer{font-size:12px;color:#676a80;padding:18px 0 30px}
footer svg{flex-shrink:0}
.share,dialog{padding:24px}
dialog{max-width:min(900px,95vw);width:100%;border:0}
dialog::backdrop{background:rgba(19,15,49,.58)}
.share{margin:3vw auto;width:min(1250px,98vw)}
#art{margin:16px 0}
#art svg{display:block;width:100%;height:auto}
@media(max-width:1210px){
.container{padding:0 24px}
#kpis{gap:10px}
article,.pad{padding:16px}
.count,.hero .count{font-size:30px}
#layout{gap:14px;grid-template-columns:minmax(0,1fr) 345px}
.rank{grid-template-columns:minmax(0,1.5fr) 84px minmax(0,.8fr) 50px;gap:10px;padding-inline:15px}
.tool-name{font-size:12px;gap:9px}
}
@media(max-width:985px){
#kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
article{min-height:152px}
#layout{grid-template-columns:minmax(0,1fr)}
#rows{height:405px;flex-grow:0}
aside{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
#events{max-height:186px;min-height:100px}
#evidence{gap:15px}
#evidence>div+div{padding-left:15px}
}
@media(max-width:740px){
aside{display:flex}
.head-divider,#basis,.offline{display:none}
.intro{margin:20px 0 15px;flex-wrap:wrap}
.container{padding:0 15px}
h1{font-size:26px}
h2{font-size:16px}
#switch button{padding:6px 10px}
#evidence{grid-template-columns:1fr}
#evidence>div+div{padding:12px 0 0;border-left:0;border-top:1px solid var(--line)}
.save{flex-wrap:wrap}
}
@media(max-width:620px){
#kpis{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.hero{grid-column:1/-1;min-height:143px;padding:15px}
article{min-height:118px;padding:12px;border-radius:12px;justify-content:flex-start;gap:6px}
article h2{font-size:12px}
article h2 svg,.metric-label{display:none}#guard .metric-label{display:inline;font-size:11px}#guard{gap:4px}
article p{font-size:11px}
.count{font-size:27px}
.rank{grid-template-columns:minmax(0,1fr) auto 46px;gap:8px}
.tablehead>span:nth-child(3){display:none}
.tool{padding-block:10px}
.tool .bar{display:block;width:100%;grid-row:2;grid-column:1/-1;height:5px}
.tool-name{font-size:12px}
.tool-name small{font-size:11px}
#layout{margin:12px 0}
#rows{height:350px}
header .container{height:58px}
.logo{font-size:20px;gap:5px}
.logo svg{width:30px}
.primary,button{font-size:13px;padding:8px 11px}
.tabs{max-width:100%}
.intro{display:grid;gap:12px}
.intro .spacer{display:none}
#switch{width:max-content}
.share,dialog{padding:14px}
#caption{padding:12px 15px}
.tools .pad{flex-wrap:wrap}
#events{max-height:227px}
footer{align-items:start}
}
@media(max-width:399px){
.container{padding:0 10px}
article{padding:9px}
article h2{font-size:11px}
article p{font-size:10.5px}
.pad{padding:13px}
.tool-name{font-size:11px}
.rank{padding-inline:10px;gap:6px}
.badge{font-size:10.5px;padding:2px 6px}
.intro .tabs button{font-size:12px}
.flex{gap:7px}
.compact button{padding:5px 7px;font-size:11px}
#builder select,.actions select{font-size:12px;padding:7px}
.logo{font-size:19px}
#share{font-size:12px;gap:4px;padding:8px}
}
`
