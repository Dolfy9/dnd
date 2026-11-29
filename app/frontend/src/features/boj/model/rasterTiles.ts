import type {RasterView} from "../components/MapCamera";

export type RasterTile={x:number;y:number;width:number;height:number;density:number};

export function rasterTiles(width:number,height:number,viewport:RasterView,quality=1):RasterTile[]{
  if(!(width>0&&height>0&&viewport.view.k>0))return [];
  const displayW=viewport.columns*viewport.px*viewport.view.k,displayH=viewport.rows*viewport.px*viewport.view.k;
  const density=displayW/width*Math.min(2,Math.max(1,viewport.dpr))*quality;
  const left=Math.max(0,(-viewport.view.x-128)/displayW*width),top=Math.max(0,(-viewport.view.y-128)/displayH*height);
  const right=Math.min(width,(-viewport.view.x+viewport.width+128)/displayW*width),bottom=Math.min(height,(-viewport.view.y+viewport.height+128)/displayH*height);
  const result:RasterTile[]=[],step=4096/density;
  for(let y=top;y<bottom;y+=step)for(let x=left;x<right;x+=step)result.push({x,y,width:Math.min(step,right-x),height:Math.min(step,bottom-y),density});
  return result;
}

export function tileSvg(source:string,tile:RasterTile){
  return source.replace(/<svg\b[^>]*>/,root=>root.replace(/\s(?:width|height|viewBox)="[^"]*"/g,"").replace(/>$/,` width="${tile.width}" height="${tile.height}" viewBox="${tile.x} ${tile.y} ${tile.width} ${tile.height}">`));
}
