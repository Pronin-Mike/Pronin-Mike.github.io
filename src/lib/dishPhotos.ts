import { supabase } from './supabase';

export const DISH_PHOTO_BUCKET = 'recipe-photos';
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const types = ['image/jpeg', 'image/png', 'image/webp'];

export function validateDishPhoto(file: File): void {
  if (!types.includes(file.type))
    throw new Error('Выберите фотографию JPG, PNG или WebP.');
  if (!file.size || file.size > MAX_PHOTO_BYTES)
    throw new Error('Фотография должна быть не больше 15 МБ.');
}

/** Decode before upload; canvas normalizes orientation and strips photo metadata. */
export async function prepareDishPhoto(file: File): Promise<Blob> {
  validateDishPhoto(file);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(
      1,
      1600 / Math.max(image.naturalWidth, image.naturalHeight)
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    if (!blob || blob.size > 5 * 1024 * 1024) throw new Error();
    return blob;
  } catch {
    throw new Error(
      'Не удалось прочитать фотографию. Выберите другой файл JPG, PNG или WebP.'
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadDishPhoto(
  dishId: string,
  blob: Blob
): Promise<string> {
  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();
  if (authError || !user)
    throw new Error('Войдите в аккаунт, чтобы добавить фотографию.');
  const path = `${user.id}/${dishId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage
    .from(DISH_PHOTO_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error)
    throw new Error(
      'Не удалось загрузить фотографию. Проверьте соединение и повторите сохранение.'
    );
  const { data, error: saveError } = await supabase
    .from('dishes')
    .update({ image_path: path })
    .eq('id', dishId)
    .select('id')
    .maybeSingle();
  // Do not remove the uploaded object on an ambiguous response: the reference may already be committed.
  if (saveError || !data)
    throw new Error(
      'Фото загружено, но не удалось подтвердить сохранение. Повторите попытку.'
    );
  return path;
}

const cache = new Map<string, { url: string; expires: number }>();
type PendingPhoto = {
  resolve: (url: string) => void;
  reject: (error: Error) => void;
};
const pendingPhotos = new Map<string, PendingPhoto>();
const inFlightPhotos = new Map<string, Promise<string>>();
let photoBatchScheduled = false;

/** Coalesce card effects into one Storage request; keep signed URLs private and cached. */
async function flushPhotoBatch(): Promise<void> {
  const batch = [...pendingPhotos.entries()];
  pendingPhotos.clear();
  photoBatchScheduled = false;
  try {
    const storage = supabase.storage.from(DISH_PHOTO_BUCKET);
    const urls = new Map<string, string>();
    if (batch.length === 1) {
      const { data, error } = await storage.createSignedUrl(batch[0][0], 3600);
      if (error) throw error;
      if (data?.signedUrl) urls.set(batch[0][0], data.signedUrl);
    } else {
      const { data, error } = await storage.createSignedUrls(
        batch.map(([path]) => path),
        3600
      );
      if (error) throw error;
      for (const result of data ?? [])
        if (result.path && result.signedUrl && !result.error)
          urls.set(result.path, result.signedUrl);
    }
    for (const [path, request] of batch) {
      const url = urls.get(path);
      if (url) {
        cache.set(path, { url, expires: Date.now() + 45 * 60 * 1000 });
        request.resolve(url);
      } else request.reject(new Error('Не удалось загрузить фотографию.'));
    }
  } catch {
    for (const [, request] of batch)
      request.reject(new Error('Не удалось загрузить фотографию.'));
  } finally {
    for (const [path] of batch) inFlightPhotos.delete(path);
  }
}

export function getDishPhotoUrl(path: string): Promise<string> {
  const cached = cache.get(path);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.url);
  const existing = inFlightPhotos.get(path);
  if (existing) return existing;
  const request = new Promise<string>((resolve, reject) =>
    pendingPhotos.set(path, { resolve, reject })
  );
  inFlightPhotos.set(path, request);
  if (!photoBatchScheduled) {
    photoBatchScheduled = true;
    queueMicrotask(() => {
      void flushPhotoBatch();
    });
  }
  return request;
}
