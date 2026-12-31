import {buildRangesB,sectorIndex,buildRangeSkirtsB} from './mountains-b.mjs';
const ranges=buildRangesB();
ranges.sectored=sectorIndex(ranges.index,ranges.positions);
const skirt=buildRangeSkirtsB(ranges);
skirt.sectored=sectorIndex(skirt.index,skirt.positions);
ranges.skirt=skirt;
const buffers=new Set();
function gather(obj){if(ArrayBuffer.isView(obj)) buffers.add(obj.buffer);else if(obj&&typeof obj==='object')for(const v of Object.values(obj))gather(v);}
gather(ranges);postMessage(ranges,[...buffers]);
