import {countryView} from './country-view.mjs?v=20261130-2';
import {resolveInquiryRegion} from './sales-territory.mjs?v=20261201-1';
export const marketRegions=['中东','中亚','东南亚','美洲','欧洲','非洲','南亚','东亚','大洋洲','区域待核对'];
const chartAliases=new Map();
const normalize=value=>String(value||'').trim().toLowerCase();
for(const [region,codes] of Object.entries({'东亚':'CN HK MO TW MN JP KP KR','大洋洲':'AU NZ PG FJ SB VU WS TO TV NR KI FM MH PW CK NU GU MP NC PF TK WF AS PN NF'}))for(const code of codes.split(' ')){chartAliases.set(normalize(code),region);for(const locale of ['zh-CN','en'])chartAliases.set(normalize(new Intl.DisplayNames([locale],{type:'region'}).of(code)),region)}
for(const name of ['中国香港','香港','中国澳门','澳门','中国台湾','台湾','蒙古'])chartAliases.set(normalize(name),'东亚');
// Same configured business regions as assignment; supplements affect charts only, never routing.
export function marketRegion(country){
 const c=countryView(country),raw=c.raw;
 if(c.key==='__missing')return '区域待核对';
 if(/[/／]/.test(raw)&&c.key.startsWith('__'))return '区域待核对';
 const supplemental={'科索沃':'欧洲','Kosovo':'欧洲','XK':'欧洲','白俄罗斯':'欧洲','Belarus':'欧洲','乌克兰':'欧洲','Ukraine':'欧洲'};
 if(supplemental[c.label]||supplemental[raw])return supplemental[c.label]||supplemental[raw];
 if(['俄罗斯','Russia','土耳其','Turkey','Türkiye'].includes(c.label)||['Russia','Turkey','Türkiye'].includes(raw))return '区域待核对';
 const extra=chartAliases.get(normalize(raw))||chartAliases.get(normalize(c.label));if(extra)return extra;
 const region=resolveInquiryRegion(c.key.startsWith('__')?raw:c.label);
 if(region&&marketRegions.includes(region))return region;
 return '区域待核对';
}
export function regionalShares(items){
 const origins=['官方询盘','个人商机','未转化潜客','来源待核对'];
 return origins.map(origin=>{const records=[...new Map(items.filter(i=>i.origin===origin).map(i=>[i.kind+':'+i.id,i])).values()];const groups=marketRegions.map(label=>({label,items:records.filter(i=>marketRegion(i.country)===label)}));return {origin,total:records.length,groups:groups.map(g=>({...g,count:g.items.length,percent:records.length?g.items.length/records.length*100:null}))}});
}
