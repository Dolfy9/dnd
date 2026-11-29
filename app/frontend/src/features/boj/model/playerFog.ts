export function fogMemoryBitmap(art: HTMLImageElement, mask?: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = art.naturalWidth; canvas.height = art.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Fog canvas unavailable");
  ctx.filter = "grayscale(.95) brightness(.4)";
  ctx.drawImage(art, 0, 0);
  ctx.filter = "none";
  ctx.imageSmoothingEnabled = true;
  if(mask){ctx.globalCompositeOperation = "destination-in";ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);}
  return canvas;
}

export function paintPlayerFog(ctx: CanvasRenderingContext2D, width: number, height: number,
  view: {x:number;y:number;k:number}, boardWidth: number, boardHeight: number,
  visible: HTMLImageElement, memory?: HTMLCanvasElement) {
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#11151d";
  ctx.fillRect(0, 0, width, height);
  const args = [view.x, view.y, boardWidth * view.k, boardHeight * view.k] as const;
  ctx.imageSmoothingEnabled = true;
  if (memory) ctx.drawImage(memory, ...args);
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(visible, ...args);
  ctx.globalCompositeOperation = "source-over";
}
