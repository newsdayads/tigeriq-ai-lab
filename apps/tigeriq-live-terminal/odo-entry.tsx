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

