import React from 'react';
import {createRoot} from 'react-dom/client';
import {RadarOdoPanel, type RadarOdoPanelProps} from './components/RadarOdoPanel';
import './radar-unified.css';
import './radar-odo-svg.css';
import './radar-hud-live-metrics.css';
const root=createRoot(document.getElementById('root')!);
const initial:RadarOdoPanelProps={gpsFresh:false,motionFresh:false,verifiedDriving:false,stationaryFix:false,geoSpeed:null,geoUpdatedAt:null,displayHeading:null,verifiedCourse:null,currentRoad:'Đang xác định đường',administrativeArea:''};
let current=initial;
function render(){root.render(<div id="odo-fit" className="main-content radar-global-odo"><section className="radar-v4 radar-home-odo"><RadarOdoPanel {...current}/></section></div>)}
(window as any).tigOdo=(p:any)=>{current={...initial,...p,geoUpdatedAt:p.geoUpdatedAt?new Date(p.geoUpdatedAt):null};render()};
render();

// Fit only the outer host, preserving every internal Driver CSS rule and animation.
let observed:Element|null=null;
function fit(){const el=document.getElementById('odo-fit');if(!el)return;const w=el.offsetWidth,h=el.offsetHeight;if(w<1||h<1)return;const factor=Math.min(1,(window.innerWidth-2)/w,(window.innerHeight-2)/h);el.style.transform='scale('+Math.max(.1,factor)+')';el.style.transformOrigin='center center';if(observed!==el){observed=el;ro.observe(el)}}
const ro=new ResizeObserver(fit);ro.observe(document.getElementById('root')!);window.addEventListener('resize',fit);new MutationObserver(fit).observe(document.getElementById('root')!,{childList:true,subtree:true});requestAnimationFrame(fit);
