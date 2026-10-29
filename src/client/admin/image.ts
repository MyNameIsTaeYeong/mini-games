// 상품 이미지: 올리기 전에 브라우저에서 줄입니다(긴 변 1280px, JPEG 85%).
// 투명한 부분이 있는 그림은 검게 바뀌지 않도록 WebP(지원하지 않는 브라우저는 PNG)로 보냅니다.

const MAX_SIDE = 1280;
const MAX_BYTES = 3.8 * 1024 * 1024; // 서버 한도 4MB보다 조금 작게

interface Decoded {
  image: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { image: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close() };
    } catch {
      // 아래 <img> 방식으로 다시 시도
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('이 이미지는 열 수 없어요. JPG나 PNG로 바꿔서 올려 주세요.');
  }
  return { image: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

function bytesOf(dataUrl: string): number {
  return Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 16) if (data[i] < 250) return true;
  return false;
}

/** 파일 → 줄인 이미지 data URL */
export async function prepareImage(file: File): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('이미지 파일만 올릴 수 있어요.');
  const src = await decode(file);
  try {
    if (!src.width || !src.height) throw new Error('이미지 크기를 읽지 못했어요.');
    const scale = Math.min(1, MAX_SIDE / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이미지를 처리하지 못했어요.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.image, 0, 0, w, h);

    if (file.type !== 'image/jpeg' && hasTransparency(ctx, w, h)) {
      const keep = canvas.toDataURL('image/webp', 0.85);
      if (/^data:image\/(webp|png);base64,/.test(keep) && bytesOf(keep) <= MAX_BYTES) return keep;
      // 너무 크면 흰 바탕을 깔고 JPEG로
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    for (const quality of [0.85, 0.75, 0.6]) {
      const jpeg = canvas.toDataURL('image/jpeg', quality);
      if (bytesOf(jpeg) <= MAX_BYTES) return jpeg;
    }
    throw new Error('이미지가 너무 커요.');
  } finally {
    src.release();
  }
}
